import {
  CardBack,
  CardTableLobby,
  CardTableShell,
  CribbagePegboard,
  HowToPlayDrawer,
  PlayerHand,
  PlayingCard,
  TableSetup,
  createOfflineBanter,
  formatCardCode,
  getCardGamesSettings,
  getCharacterById,
  parseCardCode,
  recordSoloCardMatch,
  resolveRandomOpponents,
  useCardRoom,
  useCardTableRuntime,
  useTablePreset,
  type BanterMessage,
  type Card,
  type CpuDifficulty,
  type HowToPlayContent,
  type SeatDisplayInfo,
  type TableSetupConfig,
} from '@hearthside/card-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CRIBBAGE_SCHEMA_VERSION, parseCribbageLaunchMode } from '../metadata';
import type {
  CribbageAction,
  CribbageGameState,
  CribbageOptions,
  CribbageSaveState,
  CribbageSeat,
  CribbageSeatSnapshot,
  CribbageTargetScore,
} from '../types';
import { createCribbageWasmClient, type CribbageWasmClient } from '../wasm/cribbageWasmClient';
import './cribbage.css';

export interface CribbageGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClientFactory?: () => CribbageWasmClient;
}

type CribbageRules = {
  targetScore: CribbageTargetScore;
  muggins: boolean;
};

const CRIBBAGE_DEFAULT_PRESET = {
  opponentCount: 1,
  difficulty: 'medium' as const,
  opponents: ['random', 'random', 'random'] as const,
  rules: {
    targetScore: 121 as CribbageTargetScore,
    muggins: false as boolean,
  } satisfies CribbageRules,
};

const CRIBBAGE_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: {
    targetScore: 61 as CribbageTargetScore,
    muggins: false as boolean,
  } satisfies CribbageRules,
};

function pipValue(card: Card): number {
  if (card.rank === 14) return 1;
  if (card.rank >= 10) return 10;
  return card.rank;
}

function buildSeats(
  hostName: string,
  hostAvatarId: string,
  hostAccent: string,
  setup: TableSetupConfig,
): CribbageSeat[] {
  const chosenIds = resolveRandomOpponents(setup.opponents, setup.opponentCount);
  const seats: CribbageSeat[] = [
    {
      index: 0,
      kind: 'human',
      displayName: hostName,
      avatarId: hostAvatarId,
      accentColor: hostAccent,
    },
  ];
  for (let i = 0; i < chosenIds.length; i++) {
    const cid = chosenIds[i]!;
    const meta = getCharacterById(cid);
    seats.push({
      index: i + 1,
      kind: 'cpu',
      displayName: meta.name,
      characterId: cid,
      difficulty: setup.difficulty,
    });
  }
  return seats;
}

export function CribbageGame({ services, initialMode, wasmClientFactory }: CribbageGameProps) {
  const launch = useMemo(() => parseCribbageLaunchMode(initialMode), [initialMode]);
  const isGuest = Boolean(services.activeProfile.isGuest);
  const cardSettings = useMemo(() => getCardGamesSettings(services.settings), [services.settings]);
  const {
    audio,
    choreography,
    audioControls,
    banterQueue,
    captionsEnabled,
    effectiveAdultBanter,
    getCpuTurnDelayMs,
    waitBeforeCpuTurn,
  } = useCardTableRuntime(services, cardSettings);

  const { preset, resetKey, savePreset, updateRules, resetToDefaults } = useTablePreset(
    services,
    'cribbage',
    CRIBBAGE_DEFAULT_PRESET,
    CRIBBAGE_CHILD_DEFAULTS,
  );
  const options: CribbageOptions = preset.rules;

  const [mode, setMode] = useState<
    'setup' | 'solo' | 'online_entry' | 'online_lobby' | 'online_playing'
  >(() =>
    launch.roomCode && !isGuest
      ? 'online_lobby'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [setupConfig, setSetupConfig] = useState<TableSetupConfig>({
    opponentCount: preset.opponentCount,
    difficulty: preset.difficulty,
    opponents: preset.opponents,
  });
  const [gameState, setGameState] = useState<CribbageGameState | null>(null);
  const [snapshot, setSnapshot] = useState<CribbageSeatSnapshot | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [activeBreakdownIdx, setActiveBreakdownIdx] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [howToOpen, setHowToOpen] = useState(false);
  const [claimInput, setClaimInput] = useState('0');
  const [joinCode, setJoinCode] = useState(launch.roomCode ?? '');
  const [onlineSeatCount, setOnlineSeatCount] = useState<number>(preset.opponentCount + 1);
  const [onlineCode, setOnlineCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [busy, setBusy] = useState(false);

  const clientRef = useRef<CribbageWasmClient | null>(null);
  const banterSeqRef = useRef(1);
  const lastEnqueuedBanterRef = useRef<string | null>(null);
  const recordedMatchRef = useRef<string | null>(null);
  const prevScoresRef = useRef<readonly number[]>([]);
  const prevHandKeyRef = useRef<string>('');
  const prevOnlineTurnRef = useRef<number | null>(null);
  const fastBots =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = wasmClientFactory ? wasmClientFactory() : createCribbageWasmClient();
    }
    return clientRef.current;
  }, [wasmClientFactory]);

  useEffect(() => {
    return () => {
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  const persistSolo = useCallback(
    async (st: CribbageGameState) => {
      if (st.phase === 'finished') {
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const save: CribbageSaveState = { state: st, options: st.options, elapsedMs: 0 };
      await services.storage
        .saveGame({
          schemaVersion: CRIBBAGE_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'cribbage',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `cribbage:${st.seed}`,
            completed: false,
            elapsedMs: 0,
            filledCells: st.handNumber,
            progressLabel: `Hand ${st.handNumber} · ${st.scores.join('–')}`,
          },
          payload: JSON.stringify(save),
        })
        .catch(() => {});
    },
    [services.activeProfile.id, services.storage],
  );

  const emitBanterEvents = useCallback(
    (st: CribbageGameState, events: readonly string[]) => {
      if (events.length === 0 || !cardSettings.cpuBanterEnabled) return;
      const cpuSeat = st.seats.find((s) => s.kind === 'cpu' && s.characterId);
      if (!cpuSeat || !cpuSeat.characterId) return;
      const msg = createOfflineBanter(
        cpuSeat.index,
        cpuSeat.characterId,
        events[events.length - 1]!,
        banterSeqRef.current++,
        effectiveAdultBanter,
        'card',
      );
      setSoloBanter({ ...msg, speakerName: cpuSeat.displayName });
    },
    [cardSettings.cpuBanterEnabled, effectiveAdultBanter],
  );

  const syncSnapshot = useCallback(
    async (st: CribbageGameState, persist = true) => {
      const snap = await getClient().snapshotForSeat(st, 0);
      setGameState(st);
      setSnapshot(snap);
      const handKey = `${(snap.myHand ?? []).join(',')}|${(snap.myPegHand ?? []).join(',')}|${snap.phase}`;
      if (handKey !== prevHandKeyRef.current) {
        prevHandKeyRef.current = handKey;
        setSelectedIndices(new Set());
      }
      setActiveBreakdownIdx(null);
      if (snap.currentShow) {
        setClaimInput(String(snap.currentShow.score.total));
      }
      const prev = prevScoresRef.current;
      if (prev.length === snap.scores.length && snap.scores.some((sc, i) => sc > (prev[i] ?? 0))) {
        audio.playPegTap();
      }
      prevScoresRef.current = snap.scores;

      if (st.phase === 'finished' && recordedMatchRef.current !== `cr-${st.seed}`) {
        recordedMatchRef.current = `cr-${st.seed}`;
        audio.playChime();
        recordSoloCardMatch(services, {
          matchId: `cribbage-solo-${st.seed}`,
          gameId: 'cribbage',
          won: st.winnerLane === 0,
          highlights: {
            ...(st.winnerLane === 0 && st.skunk ? { skunks: 1 } : {}),
            ...(st.winnerLane === 0 && st.doubleSkunk ? { doubleSkunks: 1 } : {}),
          },
        });
      }
      if (persist) {
        await persistSolo(st);
      }
    },
    [audio, getClient, persistSolo, services],
  );

  // Restore any in-progress Solo save from IndexedDB on mount.
  useEffect(() => {
    if (launch.mode === 'online' || launch.roomCode) {
      return;
    }
    let active = true;
    void services.storage
      .loadSave<string>('solo')
      .then(async (envelope) => {
        if (!active || !envelope || typeof envelope.payload !== 'string') {
          return;
        }
        const parsed = JSON.parse(envelope.payload) as CribbageSaveState | null;
        if (!parsed?.state || parsed.state.phase === 'finished') {
          return;
        }
        if (parsed.options) {
          updateRules({
            targetScore: parsed.options.targetScore === 61 ? 61 : 121,
            muggins: Boolean(parsed.options.muggins),
          });
        }
        await syncSnapshot(parsed.state, false);
        if (active) {
          setMode('solo');
        }
      })
      .catch(() => {
        // Ignore corrupt save cleanly.
      });
    return () => {
      active = false;
    };
  }, [launch.mode, launch.roomCode, services.storage, syncSnapshot, updateRules]);

  const startSolo = useCallback(
    async (cfg: TableSetupConfig = setupConfig) => {
      if (busy) return;
      setBusy(true);
      setSetupConfig(cfg);
      setErrorMsg(null);
      recordedMatchRef.current = null;
      prevScoresRef.current = [];
      prevHandKeyRef.current = '';
      savePreset({
        opponentCount: cfg.opponentCount,
        difficulty: cfg.difficulty,
        opponents: cfg.opponents,
        rules: options,
      });
      await audio.unlock();
      audio.playShuffle();
      const seats = buildSeats(
        services.activeProfile.name || 'You',
        services.activeProfile.avatarId,
        services.activeProfile.accentColor,
        cfg,
      );
      try {
        const seed = Math.floor(Math.random() * 1_000_000) + 1;
        const res = await getClient().newGame(seed, seats, options);
        setMode('solo');
        emitBanterEvents(res.state, res.events);
        await syncSnapshot(res.state);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Cribbage.');
      } finally {
        setBusy(false);
      }
    },
    [
      audio,
      busy,
      emitBanterEvents,
      getClient,
      options,
      savePreset,
      services.activeProfile,
      setupConfig,
      syncSnapshot,
    ],
  );

  const applySoloAction = useCallback(
    async (seatIndex: number, action: CribbageAction) => {
      if (!gameState) return;
      setErrorMsg(null);
      try {
        const res = await getClient().applyAction(gameState, seatIndex, action);
        if (action.type === 'play_card' || action.type === 'discard_crib') {
          audio.playCardSnap();
        }
        emitBanterEvents(res.state, res.events);
        await syncSnapshot(res.state);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Invalid move.');
      }
    },
    [audio, emitBanterEvents, gameState, getClient, syncSnapshot],
  );

  useEffect(() => {
    if (mode !== 'solo' || !gameState || gameState.phase === 'finished') return;
    let botSeatIndex = -1;
    if (gameState.phase === 'crib_discard') {
      botSeatIndex = gameState.seats.findIndex(
        (s) => s.kind === 'cpu' && !gameState.discardDone[s.index],
      );
    } else if (
      gameState.phase === 'hand_summary' ||
      gameState.phase === 'show_non_dealer' ||
      gameState.phase === 'show_dealer' ||
      gameState.phase === 'show_crib'
    ) {
      return;
    } else {
      const active = gameState.seats[gameState.turn];
      if (active?.kind === 'cpu') {
        botSeatIndex = active.index;
      }
    }
    if (botSeatIndex < 0) return;

    const botSeat = gameState.seats[botSeatIndex]!;
    const delay = fastBots ? 40 : getCpuTurnDelayMs();
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          if (!fastBots) {
            await waitBeforeCpuTurn();
          }
          if (cancelled) return;
          const act = await getClient().computeBotAction(
            gameState,
            botSeatIndex,
            botSeat.characterId ?? 'zorp',
            botSeat.difficulty ?? 'medium',
          );
          if (cancelled) return;
          const res = await getClient().applyAction(gameState, botSeatIndex, act);
          if (cancelled) return;
          if (act.type === 'play_card') audio.playCardSnap();
          emitBanterEvents(res.state, res.events);
          await syncSnapshot(res.state);
        } catch {
          // Ignore stale state errors on unmount.
        }
      })();
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    audio,
    emitBanterEvents,
    fastBots,
    gameState,
    getClient,
    getCpuTurnDelayMs,
    mode,
    syncSnapshot,
    waitBeforeCpuTurn,
  ]);

  const cardRoom = useCardRoom<CribbageSeatSnapshot>({
    roomCode: onlineCode,
    enabled: Boolean(
      onlineCode && (mode === 'online_lobby' || mode === 'online_playing') && !isGuest,
    ),
  });

  useEffect(() => {
    if (
      mode === 'online_lobby' &&
      (cardRoom.room?.status === 'playing' || cardRoom.room?.status === 'finished')
    ) {
      setMode('online_playing');
    }
  }, [cardRoom.room?.status, mode]);

  const activeBanter: BanterMessage | null =
    mode === 'online_playing' ? cardRoom.activeBanter : soloBanter;

  useEffect(() => {
    if (activeBanter && activeBanter.id !== lastEnqueuedBanterRef.current) {
      lastEnqueuedBanterRef.current = activeBanter.id;
      banterQueue.enqueue(activeBanter);
    }
  }, [activeBanter, banterQueue]);

  const activeSnap = mode === 'online_playing' ? (cardRoom.room?.driverState ?? null) : snapshot;
  const isOnline = mode === 'online_playing';

  useEffect(() => {
    if (!isOnline || !activeSnap) {
      prevOnlineTurnRef.current = null;
      return;
    }
    const prevTurn = prevOnlineTurnRef.current;
    prevOnlineTurnRef.current = activeSnap.turn;
    if (
      prevTurn !== null &&
      prevTurn !== activeSnap.viewerSeat &&
      activeSnap.turn === activeSnap.viewerSeat &&
      activeSnap.phase !== 'finished'
    ) {
      audio.playTurnPing();
    }
  }, [activeSnap, audio, isOnline]);

  const sendAction = useCallback(
    async (action: CribbageAction) => {
      if (isOnline) {
        cardRoom.sendAction(action);
      } else {
        await applySoloAction(0, action);
      }
    },
    [applySoloAction, cardRoom, isOnline],
  );

  const howToPlayContent: HowToPlayContent = useMemo(
    () => ({
      title: 'Cribbage',
      summary: 'Discard to the crib, peg to 31, and score fifteens, runs, and flushes.',
      activeHouseRules: [
        `Target Score: ${options.targetScore} pts`,
        `Skunk line: ${options.targetScore === 61 ? 46 : 91} pts`,
        options.muggins ? 'Muggins: On (manual claim)' : 'Scoring: Auto-Score',
      ],
      sections: [
        {
          heading: '1. Crib & Cut',
          bullets: [
            'Discard cards to the dealer’s crib.',
            'A Jack cut as the starter awards His Heels (+2 to the dealer).',
          ],
        },
        {
          heading: '2. Pegging to 31',
          bullets: [
            'Play cards alternately up to 31.',
            'Score +2 for 15 or 31, +2/+6/+12 for pairs, runs of 3+ in any played order, and +1 for Go / Last Card.',
          ],
        },
        {
          heading: '3. The Show',
          bullets: [
            'Non-dealer counts first, then dealer, then the crib.',
            'First lane to reach the target wins immediately!',
          ],
        },
      ],
    }),
    [options],
  );

  const handleHostOnline = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/card-rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          gameId: 'cribbage',
          seatCount: onlineSeatCount,
          options: {
            ...options,
            cpuSpeed: cardSettings.cpuSpeed,
            tieSpeedToBanter: cardSettings.tieSpeedToBanter,
            adultBanter: effectiveAdultBanter,
          },
        }),
      });
      if (!res.ok) {
        throw new Error('Could not create online Cribbage room.');
      }
      const data = (await res.json()) as { room: { code: string } };
      setOnlineCode(data.room.code);
      setMode('online_lobby');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to host room.');
    } finally {
      setBusy(false);
    }
  }, [
    busy,
    cardSettings.cpuSpeed,
    cardSettings.tieSpeedToBanter,
    effectiveAdultBanter,
    onlineSeatCount,
    options,
  ]);

  if (mode === 'setup') {
    return (
      <div className="hs-cr-screen" data-testid="cribbage-setup">
        <div className="hs-cr-topbar">
          <button type="button" className="hs-cr-btn" onClick={services.onExitToLibrary}>
            ← Play
          </button>
          <h2 className="hs-cr-title">Cribbage Setup</h2>
          <button
            type="button"
            className="hs-cr-btn"
            aria-label="How to play"
            onClick={() => setHowToOpen(true)}
          >
            ?
          </button>
        </div>

        {errorMsg ? (
          <p className="hs-cr-banner" role="alert">
            {errorMsg}
          </p>
        ) : null}

        <TableSetup
          title="Cribbage"
          minOpponents={1}
          maxOpponents={3}
          defaultOpponentCount={preset.opponentCount}
          defaultDifficulty={preset.difficulty}
          initialOpponents={preset.opponents}
          resetKey={resetKey}
          onResetDefaults={resetToDefaults}
          savedMatch={
            gameState && gameState.phase !== 'finished'
              ? {
                  modeLabel: 'Solo vs. CPU',
                  progressLabel: `Hand ${gameState.handNumber ?? 1}`,
                  onResume: () => setMode('solo'),
                  onDiscard: () => {
                    setGameState(null);
                    void services.storage.deleteSave('solo').catch(() => {});
                  },
                }
              : null
          }
          rulesSlot={
            <div className="hs-ct-rules-row">
              <div className="hs-ct-setup-group">
                <span className="hs-ct-setup-label">Match Length</span>
                <div className="hs-ct-setup-pills">
                  {([61, 121] as CribbageTargetScore[]).map((pts) => (
                    <button
                      key={pts}
                      type="button"
                      className="hs-ct-pill-btn"
                      aria-pressed={options.targetScore === pts}
                      onClick={() => updateRules({ targetScore: pts })}
                    >
                      {pts} pts{pts === 61 ? ' (Short)' : ''}
                    </button>
                  ))}
                </div>
              </div>
              <div className="hs-ct-setup-group">
                <span className="hs-ct-setup-label">Muggins</span>
                <div className="hs-ct-setup-pills">
                  <button
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={options.muggins}
                    onClick={() => updateRules({ muggins: !options.muggins })}
                  >
                    {options.muggins ? 'On (Manual)' : 'Off (Auto)'}
                  </button>
                </div>
              </div>
            </div>
          }
          confirmLabel={busy ? 'Dealing…' : 'Deal Cards'}
          onStart={(cfg) => void startSolo(cfg)}
        />

        {!isGuest ? (
          <div className="hs-cr-option-bar">
            <span className="hs-cr-label">Play Online with Family</span>
            <button
              type="button"
              className="hs-cr-btn hs-cr-btn-primary"
              onClick={() => {
                setErrorMsg(null);
                setOnlineSeatCount(setupConfig.opponentCount + 1);
                setMode('online_entry');
              }}
            >
              Host / Join Table
            </button>
          </div>
        ) : null}

        <HowToPlayDrawer
          open={howToOpen}
          content={howToPlayContent}
          onClose={() => setHowToOpen(false)}
        />
      </div>
    );
  }

  if (mode === 'online_entry' && !isGuest) {
    return (
      <div className="hs-cr-screen" data-testid="cribbage-online-entry">
        <div className="hs-cr-topbar">
          <button
            type="button"
            className="hs-cr-btn"
            onClick={() => {
              setErrorMsg(null);
              setMode('setup');
            }}
          >
            ← Play
          </button>
          <h2 className="hs-cr-title">Cribbage Online</h2>
          <span />
        </div>

        {errorMsg ? (
          <p className="hs-cr-banner" role="alert">
            {errorMsg}
          </p>
        ) : null}

        <div
          className="hs-cr-option-bar"
          style={{ flexDirection: 'column', alignItems: 'stretch' }}
        >
          <strong className="hs-cr-title">Host a Table</strong>
          <div className="hs-ct-setup-group">
            <span className="hs-ct-setup-label">Players</span>
            <div className="hs-ct-setup-pills">
              {([2, 3, 4] as const).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={onlineSeatCount === cnt}
                  onClick={() => setOnlineSeatCount(cnt)}
                >
                  {cnt} Players{cnt === 4 ? ' (2v2)' : ''}
                </button>
              ))}
            </div>
            <span className="hs-ct-setup-label">Match Length</span>
            <div className="hs-ct-setup-pills">
              {([61, 121] as CribbageTargetScore[]).map((pts) => (
                <button
                  key={pts}
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={options.targetScore === pts}
                  onClick={() => updateRules({ targetScore: pts })}
                >
                  {pts} pts{pts === 61 ? ' (Short)' : ''}
                </button>
              ))}
            </div>
            <span className="hs-ct-setup-label">Muggins</span>
            <div className="hs-ct-setup-pills">
              <button
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={options.muggins}
                onClick={() => updateRules({ muggins: !options.muggins })}
              >
                {options.muggins ? 'On (Manual)' : 'Off (Auto)'}
              </button>
            </div>
          </div>
          <button
            type="button"
            className="hs-cr-btn hs-cr-btn-primary"
            disabled={busy}
            onClick={() => void handleHostOnline()}
          >
            {busy ? 'Creating…' : 'Host Table'}
          </button>
        </div>

        <div
          className="hs-cr-option-bar"
          style={{ flexDirection: 'column', alignItems: 'stretch' }}
        >
          <strong className="hs-cr-title">Join with Code</strong>
          <div className="hs-cr-hand-action-row" style={{ justifyContent: 'flex-start' }}>
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="K7M4P2"
              aria-label="Room code"
              maxLength={8}
              className="hs-cr-btn"
              style={{ maxWidth: '160px' }}
            />
            <button
              type="button"
              className="hs-cr-btn hs-cr-btn-primary"
              disabled={joinCode.replace(/[^A-Za-z0-9]/g, '').length !== 6}
              onClick={() => {
                const cleaned = joinCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
                if (cleaned.length !== 6) {
                  setErrorMsg('Enter a 6-character room code.');
                  return;
                }
                setErrorMsg(null);
                setOnlineCode(cleaned);
                setMode('online_lobby');
              }}
            >
              Join Table
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'online_lobby') {
    return (
      <div className="hs-cr-screen">
        <CardTableLobby
          title="Cribbage"
          room={cardRoom.room}
          connectionStatus={cardRoom.connectionStatus}
          isGuest={isGuest}
          onConfigureCpu={cardRoom.configureCpu}
          onSwapSeat={(target) => cardRoom.swapSeat(target)}
          onStart={cardRoom.startGame}
          onLeave={() => {
            cardRoom.leave();
            setOnlineCode(null);
            setMode('setup');
          }}
          onPlaySolo={() => setMode('setup')}
        />
      </div>
    );
  }

  if (!activeSnap) {
    return (
      <div className="hs-cr-screen">
        <p className="hs-cr-banner" role="status">
          Shuffling Cribbage deck…
        </p>
      </div>
    );
  }

  const viewerSeat = activeSnap.viewerSeat;
  const handCodes =
    (activeSnap.phase === 'pegging' ? activeSnap.myPegHand : activeSnap.myHand) ?? [];
  const handCards = handCodes
    .map((code) => parseCardCode(code))
    .filter((c): c is Card => c !== null);

  const playableSet = new Set<number>();
  if (activeSnap.phase === 'crib_discard' && !activeSnap.myDiscardDone) {
    handCards.forEach((_, i) => playableSet.add(i));
  } else if (activeSnap.phase === 'pegging' && activeSnap.turn === viewerSeat) {
    handCards.forEach((c, i) => {
      if (activeSnap.pegCount + pipValue(c) <= 31) playableSet.add(i);
    });
  }

  const viewerIsHost = isOnline ? Boolean(cardRoom.room?.seats[viewerSeat]?.isHost) : true;
  const opponents: SeatDisplayInfo[] = activeSnap.seats
    .filter((s) => s.index !== viewerSeat)
    .map((s) => {
      const roomSeat = isOnline ? cardRoom.room?.seats[s.index] : undefined;
      return {
        seatIndex: s.index,
        kind: s.kind,
        displayName: s.displayName,
        cardCount: activeSnap.opponentCounts[s.index] ?? 0,
        isActiveTurn: activeSnap.turn === s.index && activeSnap.phase !== 'finished',
        characterId: s.characterId,
        difficulty: s.difficulty as CpuDifficulty | undefined,
        avatarId: (s.avatarId as SeatDisplayInfo['avatarId']) ?? 'fox',
        accentColor: (s.accentColor as SeatDisplayInfo['accentColor']) ?? 'terracotta',
        connected: roomSeat?.connected,
        canHostTakeover: Boolean(
          isOnline &&
          viewerIsHost &&
          activeSnap.phase !== 'finished' &&
          s.kind === 'human' &&
          roomSeat &&
          !roomSeat.connected,
        ),
        statusLabel: s.index === activeSnap.dealer ? 'Dealer' : undefined,
        expression:
          banterQueue.activeBanter?.seatIndex === s.index
            ? banterQueue.activeBanter.expression
            : 'idle',
      };
    });

  const pegLanes = Array.from({ length: activeSnap.laneCount }).map((_, laneIdx) => {
    const label =
      activeSnap.seats.length === 4
        ? laneIdx === 0
          ? 'Us (0&2)'
          : 'Them (1&3)'
        : (activeSnap.seats[laneIdx]?.displayName ?? `Lane ${laneIdx + 1}`);
    return {
      id: `lane-${laneIdx}`,
      label,
      score: activeSnap.scores[laneIdx] ?? 0,
      prevScore: activeSnap.prevScores[laneIdx] ?? 0,
    };
  });

  const activeShow = activeSnap.currentShow;
  const highlightedCodes = new Set(
    activeShow && activeBreakdownIdx !== null
      ? (activeShow.score.breakdown[activeBreakdownIdx]?.cards ?? [])
      : [],
  );

  return (
    <CardTableShell
      ariaLabel="Cribbage table"
      header={
        <div className="hs-cr-topbar">
          <button
            type="button"
            className="hs-cr-btn"
            onClick={() => {
              if (isOnline) {
                cardRoom.leave();
                setOnlineCode(null);
              }
              services.onExitToLibrary();
            }}
          >
            Exit
          </button>
          <h1 className="hs-cr-title">Cribbage</h1>
          <span className="hs-cr-pill">Hand {activeSnap.handNumber}</span>
        </div>
      }
      opponents={opponents}
      activeBanter={banterQueue.activeBanter}
      speakingSeatIndex={banterQueue.speakingSeatIndex}
      isVoicePlaying={banterQueue.isVoicePlaying}
      captionsEnabled={captionsEnabled}
      cpuBanterEnabled={cardSettings.cpuBanterEnabled}
      cardBack={cardSettings.cardBack}
      tableTheme={cardSettings.tableTheme}
      faceStyle={cardSettings.cardFaceStyle}
      howToPlay={howToPlayContent}
      choreography={choreography}
      audioControls={audioControls}
      systemNotice={isOnline ? cardRoom.systemNotice : null}
      onDismissBanter={(id) => {
        banterQueue.dismiss(id);
        if (isOnline) {
          cardRoom.dismissBanter(id);
        } else {
          setSoloBanter((curr) => (curr?.id === id ? null : curr));
        }
      }}
      onHostTakeoverSeat={
        isOnline
          ? (seatIndex) => {
              void cardRoom.takeoverSeatWithCpu(seatIndex).catch((err) => {
                setErrorMsg(err instanceof Error ? err.message : 'CPU takeover failed.');
              });
            }
          : undefined
      }
      centerContent={
        <div className="hs-cr-felt-zone">
          <CribbagePegboard lanes={pegLanes} targetScore={activeSnap.targetScore} />

          <div className="hs-cr-center-row">
            <span className="hs-cr-pill hs-cr-pill-accent" data-testid="cribbage-peg-count">
              Count: {activeSnap.pegCount} / 31
            </span>
            <span className="hs-cr-pill">Crib: {activeSnap.cribCount}</span>
          </div>

          <div className="hs-cr-center-row">
            <div className="hs-cr-starter-box">
              {activeSnap.starter ? (
                <PlayingCard
                  card={parseCardCode(activeSnap.starter) ?? { rank: 2, suit: 'C' }}
                  size="sm"
                  faceStyle={cardSettings.cardFaceStyle}
                />
              ) : (
                <CardBack size="sm" pattern={cardSettings.cardBack} />
              )}
              <span className="hs-cr-starter-lbl">{activeSnap.starter ? 'Starter' : 'Deck'}</span>
            </div>

            {activeSnap.pegSeq.length > 0 && !activeShow ? (
              <div className="hs-cr-peg-strip" aria-label="Pegging sequence">
                {activeSnap.pegSeq.map((code, idx) => {
                  const card = parseCardCode(code);
                  return card ? (
                    <div key={`${code}-${idx}`} className="hs-cr-peg-card">
                      <PlayingCard card={card} size="sm" faceStyle={cardSettings.cardFaceStyle} />
                    </div>
                  ) : null;
                })}
              </div>
            ) : null}
          </div>

          {activeShow ? (
            <div className="hs-cr-show-card" data-testid="cribbage-show-card">
              <strong className="hs-cr-label">
                {activeSnap.options.muggins && activeShow.claimedPoints === undefined
                  ? `${activeShow.label} — Count & Claim`
                  : `${activeShow.label} — ${activeShow.score.total} pts`}
              </strong>
              <div className="hs-cr-show-cards">
                {activeShow.hand.map((code, idx) => {
                  const card = parseCardCode(code);
                  return card ? (
                    <PlayingCard
                      key={`${code}-${idx}`}
                      card={card}
                      size="sm"
                      faceStyle={cardSettings.cardFaceStyle}
                      selected={highlightedCodes.has(code)}
                    />
                  ) : null;
                })}
              </div>
              {activeSnap.options.muggins && activeShow.claimedPoints === undefined ? (
                <span className="hs-cr-starter-lbl">
                  Count your fifteens, pairs, runs, flush &amp; nobs!
                </span>
              ) : activeShow.score.breakdown.length > 0 ? (
                <div className="hs-cr-breakdown">
                  {activeShow.score.breakdown.map((item, idx) => (
                    <button
                      key={`${item.category}-${idx}`}
                      type="button"
                      className="hs-cr-breakdown-chip"
                      aria-pressed={activeBreakdownIdx === idx}
                      onClick={() => setActiveBreakdownIdx(activeBreakdownIdx === idx ? null : idx)}
                    >
                      {item.label} (+{item.points})
                    </button>
                  ))}
                </div>
              ) : (
                <span className="hs-cr-starter-lbl">No combinations — 0 points!</span>
              )}
              <div className="hs-cr-hand-action-row">
                {activeSnap.options.muggins &&
                activeShow.claimedPoints === undefined &&
                activeSnap.turn === viewerSeat ? (
                  <>
                    <input
                      type="number"
                      min={0}
                      max={29}
                      value={claimInput}
                      onChange={(e) => setClaimInput(e.target.value)}
                      aria-label="Claim score"
                      className="hs-cr-btn"
                      style={{ width: '72px' }}
                    />
                    <button
                      type="button"
                      className="hs-cr-btn hs-cr-btn-primary"
                      onClick={() =>
                        void sendAction({
                          type: 'claim_score',
                          claimPoints: Math.max(0, Number(claimInput) || 0),
                        })
                      }
                    >
                      Claim Points
                    </button>
                  </>
                ) : !isOnline ||
                  (activeSnap.turn === viewerSeat &&
                    !(activeSnap.options.muggins && activeShow.claimedPoints === undefined)) ? (
                  <button
                    type="button"
                    className="hs-cr-btn hs-cr-btn-primary"
                    onClick={() => void sendAction({ type: 'ack_show' })}
                  >
                    Continue
                  </button>
                ) : (
                  <span className="hs-cr-starter-lbl">Waiting for turn player…</span>
                )}
              </div>
            </div>
          ) : null}

          {activeSnap.phase === 'cut_starter' && activeSnap.turn === viewerSeat ? (
            <button
              type="button"
              className="hs-cr-btn hs-cr-btn-primary"
              onClick={() => void sendAction({ type: 'cut_starter' })}
            >
              Cut Starter Card
            </button>
          ) : null}

          {activeSnap.phase === 'hand_summary' && (!isOnline || activeSnap.turn === viewerSeat) ? (
            <button
              type="button"
              className="hs-cr-btn hs-cr-btn-primary"
              onClick={() => void sendAction({ type: 'next_hand' })}
            >
              Deal Next Hand
            </button>
          ) : null}

          {activeSnap.phase === 'finished' ? (
            <div className="hs-cr-show-card" role="dialog" aria-label="Cribbage Match Complete">
              <strong className="hs-cr-title">
                {activeSnap.winnerLane === activeSnap.viewerLane ? 'Victory!' : 'Game Over'}
                {activeSnap.doubleSkunk ? ' (Double Skunk!)' : activeSnap.skunk ? ' (Skunk!)' : ''}
              </strong>
              <p className="hs-cr-banner">Final Scores: {activeSnap.scores.join(' – ')}</p>
              <div className="hs-cr-hand-action-row">
                {!isOnline ? (
                  <button
                    type="button"
                    className="hs-cr-btn hs-cr-btn-primary"
                    onClick={() => void startSolo()}
                  >
                    Play Again
                  </button>
                ) : null}
                <button type="button" className="hs-cr-btn" onClick={services.onExitToLibrary}>
                  Back to Play
                </button>
              </div>
            </div>
          ) : (
            <p className="hs-cr-banner" role="status">
              {errorMsg ?? activeSnap.lastBanner}
            </p>
          )}
        </div>
      }
      hand={
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
          <div className="hs-cr-hand-action-row">
            {activeSnap.phase === 'crib_discard' && !activeSnap.myDiscardDone ? (
              <button
                type="button"
                className="hs-cr-btn hs-cr-btn-primary"
                disabled={selectedIndices.size !== activeSnap.discardCount}
                onClick={() => {
                  const chosen = Array.from(selectedIndices)
                    .map((i) => handCards[i])
                    .filter((c): c is Card => Boolean(c))
                    .map(formatCardCode);
                  void sendAction({ type: 'discard_crib', cards: chosen });
                }}
              >
                Send {selectedIndices.size}/{activeSnap.discardCount} to Crib
              </button>
            ) : null}
            {activeSnap.phase === 'pegging' &&
            activeSnap.turn === viewerSeat &&
            activeSnap.canSayGo ? (
              <button
                type="button"
                className="hs-cr-btn hs-cr-btn-primary"
                onClick={() => void sendAction({ type: 'go' })}
              >
                Go
              </button>
            ) : null}
          </div>
          <PlayerHand
            cards={handCards}
            playableIndices={playableSet}
            selectedIndices={activeSnap.phase === 'crib_discard' ? selectedIndices : undefined}
            faceStyle={cardSettings.cardFaceStyle}
            tapToConfirmMode={activeSnap.phase === 'pegging' ? cardSettings.tapToConfirm : 'off'}
            onCardActivate={(card, idx) => {
              if (activeSnap.phase === 'crib_discard' && !activeSnap.myDiscardDone) {
                setSelectedIndices((prev) => {
                  const next = new Set(prev);
                  if (next.has(idx)) {
                    next.delete(idx);
                  } else if (next.size < activeSnap.discardCount) {
                    next.add(idx);
                  }
                  return next;
                });
              } else if (activeSnap.phase === 'pegging' && activeSnap.turn === viewerSeat) {
                void sendAction({ type: 'play_card', card: formatCardCode(card) });
              }
            }}
          />
        </div>
      }
    />
  );
}
