import {
  CardBack,
  CardTableLobby,
  CardTableShell,
  FannedDiscardPile,
  HowToPlayDrawer,
  PlayerHand,
  TableMeldsZone,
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
  type TableMeldDisplay,
  type TableSetupConfig,
} from '@hearthside/card-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RUMMY500_SCHEMA_VERSION, parseRummy500LaunchMode } from '../metadata';
import {
  canLayoffOnMeld,
  findPlayableDiscardPickup,
  formatShortCodeLabel,
  sortRummyHand,
  validateMeldSelection,
} from '../rules';
import type {
  Rummy500Action,
  Rummy500GameState,
  Rummy500Options,
  Rummy500SaveState,
  Rummy500Seat,
  Rummy500SeatSnapshot,
  Rummy500TargetScore,
} from '../types';
import { createRummy500WasmClient, type Rummy500WasmClient } from '../wasm/rummy500WasmClient';
import './rummy500.css';

export interface Rummy500GameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClientFactory?: () => Rummy500WasmClient;
}

type Rummy500Rules = {
  targetScore: Rummy500TargetScore;
  includeJokers: boolean;
  aceValue: 10 | 15;
  rummyBonus: boolean;
};

const RUMMY500_DEFAULT_PRESET = {
  opponentCount: 1,
  difficulty: 'medium' as const,
  opponents: ['random', 'random', 'random'] as const,
  rules: {
    targetScore: 500 as Rummy500TargetScore,
    includeJokers: false as boolean,
    aceValue: 15 as 10 | 15,
    rummyBonus: true as boolean,
  } satisfies Rummy500Rules,
};

const RUMMY500_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: {
    targetScore: 250 as Rummy500TargetScore,
    includeJokers: false as boolean,
    aceValue: 15 as 10 | 15,
    rummyBonus: true as boolean,
  } satisfies Rummy500Rules,
};

function buildSeats(
  hostName: string,
  hostAvatarId: string,
  hostAccent: string,
  setup: TableSetupConfig,
): Rummy500Seat[] {
  const chosenIds = resolveRandomOpponents(setup.opponents, setup.opponentCount);
  const seats: Rummy500Seat[] = [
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

export function Rummy500Game({ services, initialMode, wasmClientFactory }: Rummy500GameProps) {
  const launch = useMemo(() => parseRummy500LaunchMode(initialMode), [initialMode]);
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
    'rummy500',
    RUMMY500_DEFAULT_PRESET,
    RUMMY500_CHILD_DEFAULTS,
  );
  const options: Rummy500Options = preset.rules;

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
  const [gameState, setGameState] = useState<Rummy500GameState | null>(null);
  const [snapshot, setSnapshot] = useState<Rummy500SeatSnapshot | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [selectedCodesSet, setSelectedCodesSet] = useState<Set<string>>(new Set());
  const [sortMode, setSortMode] = useState<'rank' | 'suit'>('rank');
  const [pendingPickupIdx, setPendingPickupIdx] = useState<number | null>(null);
  const [viewingFinalResults, setViewingFinalResults] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [howToOpen, setHowToOpen] = useState(false);
  const [joinCode, setJoinCode] = useState(launch.roomCode ?? '');
  const [onlineSeatCount, setOnlineSeatCount] = useState<number>(preset.opponentCount + 1);
  const [onlineCode, setOnlineCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [busy, setBusy] = useState(false);

  const clientRef = useRef<Rummy500WasmClient | null>(null);
  const banterSeqRef = useRef(1);
  const lastEnqueuedBanterRef = useRef<string | null>(null);
  const recordedMatchRef = useRef<string | null>(null);
  const prevOnlineTurnRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const fastBots =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = wasmClientFactory ? wasmClientFactory() : createRummy500WasmClient();
    }
    return clientRef.current;
  }, [wasmClientFactory]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  const persistSolo = useCallback(
    async (st: Rummy500GameState) => {
      if (st.phase === 'finished') {
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const save: Rummy500SaveState = { state: st, options: st.options, elapsedMs: 0 };
      await services.storage
        .saveGame({
          schemaVersion: RUMMY500_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'rummy500',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `rummy500:${st.seed}`,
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
    (st: Rummy500GameState, events: readonly string[]) => {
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
    async (st: Rummy500GameState, persist = true) => {
      const snap = await getClient().snapshotForSeat(st, 0);
      setGameState(st);
      setSnapshot(snap);
      setSelectedCodesSet(new Set());
      setPendingPickupIdx(null);
      if (st.phase !== 'finished') {
        setViewingFinalResults(false);
      }

      if (st.phase === 'finished' && recordedMatchRef.current !== `r5-${st.seed}`) {
        recordedMatchRef.current = `r5-${st.seed}`;
        audio.playChime();
        recordSoloCardMatch(services, {
          matchId: `rummy500-solo-${st.seed}`,
          gameId: 'rummy500',
          won: !st.isTie && st.winnerSeat === 0,
          tied: Boolean(st.isTie && st.winnerSeats?.includes(0)),
          highlights: {
            rummyBonuses: st.rummyBonuses[0] ?? 0,
            bigMelds: st.bigMelds[0] ?? 0,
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
        const parsed = JSON.parse(envelope.payload) as Rummy500SaveState | null;
        if (!parsed?.state || parsed.state.phase === 'finished') {
          return;
        }
        if (parsed.options) {
          updateRules({
            targetScore: parsed.options.targetScore === 250 ? 250 : 500,
            includeJokers: Boolean(parsed.options.includeJokers),
            aceValue: parsed.options.aceValue === 10 ? 10 : 15,
            rummyBonus: Boolean(parsed.options.rummyBonus),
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
      setToastMsg(null);
      setPendingPickupIdx(null);
      setViewingFinalResults(false);
      recordedMatchRef.current = null;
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
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Rummy 500.');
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
    async (seatIndex: number, action: Rummy500Action) => {
      if (!gameState) return;
      setErrorMsg(null);
      try {
        const res = await getClient().applyAction(gameState, seatIndex, action);
        if (action.type === 'draw_stock' || action.type === 'draw_discard') {
          audio.playCardDraw();
        } else if (action.type === 'meld' || action.type === 'layoff') {
          audio.playChime();
        } else if (action.type === 'discard') {
          audio.playCardSnap();
        } else if (action.type === 'next_hand') {
          audio.playShuffle();
        }
        emitBanterEvents(res.state, res.events);
        await syncSnapshot(res.state);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid move.';
        setErrorMsg(msg);
        showToast(msg);
      }
    },
    [audio, emitBanterEvents, gameState, getClient, showToast, syncSnapshot],
  );

  useEffect(() => {
    if (
      mode !== 'solo' ||
      !gameState ||
      gameState.phase === 'finished' ||
      gameState.phase === 'hand_summary'
    ) {
      return;
    }
    const activeSeat = gameState.seats[gameState.turn];
    if (!activeSeat || activeSeat.kind !== 'cpu') return;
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
            activeSeat.index,
            activeSeat.characterId ?? 'maya',
            activeSeat.difficulty ?? 'medium',
          );
          if (cancelled) return;
          const res = await getClient().applyAction(gameState, activeSeat.index, act);
          if (cancelled) return;
          if (act.type === 'draw_stock' || act.type === 'draw_discard') audio.playCardDraw();
          else if (act.type === 'discard') audio.playCardSnap();
          emitBanterEvents(res.state, res.events);
          await syncSnapshot(res.state);
        } catch {
          // Ignore stale state on unmount.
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

  const cardRoom = useCardRoom<Rummy500SeatSnapshot>({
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
    async (action: Rummy500Action) => {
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
      title: 'Rummy 500',
      summary: 'Pick up fanned discards, meld sets and runs, and race to 500 points.',
      activeHouseRules: [
        `Target Score: ${options.targetScore} pts`,
        `Ace Value: ${options.aceValue} pts`,
        options.includeJokers ? 'Jokers: On (25 pts wild)' : 'Jokers: Off',
        options.rummyBonus ? 'Rummy Bonus: On (2× out in 1 turn)' : 'Rummy Bonus: Off',
      ],
      sections: [
        {
          heading: '1. Draw',
          bullets: [
            'Draw the top card of the stock, OR pick any buried card from the fanned discard pile along with all cards above it.',
            'You must meld or lay off the picked card on the same turn.',
          ],
        },
        {
          heading: '2. Meld & Lay Off',
          bullets: [
            'Sets: 3–4 of the same rank. Runs: 3+ consecutive same suit (Ace high or low, no wrap).',
            'Lay off single cards onto any player’s table melds.',
          ],
        },
        {
          heading: '3. Scoring',
          bullets: [
            '2–9 = 5 pts · 10/J/Q/K = 10 pts · Ace = 15 (or 10) · Joker = 25.',
            'Unmelded cards left in hand are subtracted when a hand ends.',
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
          gameId: 'rummy500',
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
        throw new Error('Could not create online Rummy 500 room.');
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
      <div className="hs-r5-screen" data-testid="rummy500-setup">
        <div className="hs-r5-topbar">
          <button type="button" className="hs-r5-btn" onClick={services.onExitToLibrary}>
            ← Play
          </button>
          <h2 className="hs-r5-title">Rummy 500 Setup</h2>
          <button
            type="button"
            className="hs-r5-btn"
            aria-label="How to play"
            onClick={() => setHowToOpen(true)}
          >
            ?
          </button>
        </div>

        {errorMsg ? (
          <p className="hs-r5-banner" role="alert">
            {errorMsg}
          </p>
        ) : null}

        <TableSetup
          title="Rummy 500"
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
            <div className="hs-r5-rules-grid">
              <div className="hs-r5-rule-item">
                <span className="hs-ct-setup-label">Target Score</span>
                <div className="hs-ct-setup-pills">
                  {([250, 500] as Rummy500TargetScore[]).map((pts) => (
                    <button
                      key={pts}
                      type="button"
                      className="hs-ct-pill-btn"
                      aria-pressed={options.targetScore === pts}
                      onClick={() => updateRules({ targetScore: pts })}
                    >
                      {pts} pts
                    </button>
                  ))}
                </div>
              </div>
              <div className="hs-r5-rule-item">
                <span className="hs-ct-setup-label">Include Jokers</span>
                <div className="hs-ct-setup-pills">
                  <button
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={options.includeJokers}
                    onClick={() => updateRules({ includeJokers: !options.includeJokers })}
                  >
                    {options.includeJokers ? 'On (25 pts)' : 'Off'}
                  </button>
                </div>
              </div>
              <div className="hs-r5-rule-item">
                <span className="hs-ct-setup-label">Ace Value</span>
                <div className="hs-ct-setup-pills">
                  {([15, 10] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      className="hs-ct-pill-btn"
                      aria-pressed={options.aceValue === val}
                      onClick={() => updateRules({ aceValue: val })}
                    >
                      {val} pts
                    </button>
                  ))}
                </div>
              </div>
              <div className="hs-r5-rule-item">
                <span className="hs-ct-setup-label">Rummy Bonus</span>
                <div className="hs-ct-setup-pills">
                  <button
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={options.rummyBonus}
                    onClick={() => updateRules({ rummyBonus: !options.rummyBonus })}
                  >
                    {options.rummyBonus ? 'On (2×)' : 'Off'}
                  </button>
                </div>
              </div>
            </div>
          }
          confirmLabel={busy ? 'Dealing…' : 'Deal Cards'}
          onStart={(cfg) => void startSolo(cfg)}
        />

        {!isGuest ? (
          <div className="hs-r5-option-bar">
            <span className="hs-r5-label">Play Online with Family</span>
            <button
              type="button"
              className="hs-r5-btn hs-r5-btn-primary"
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
      <div className="hs-r5-screen" data-testid="rummy500-online-entry">
        <div className="hs-r5-topbar">
          <button
            type="button"
            className="hs-r5-btn"
            onClick={() => {
              setErrorMsg(null);
              setMode('setup');
            }}
          >
            ← Play
          </button>
          <h2 className="hs-r5-title">Rummy 500 Online</h2>
          <span />
        </div>

        {errorMsg ? (
          <p className="hs-r5-banner" role="alert">
            {errorMsg}
          </p>
        ) : null}

        <div
          className="hs-r5-option-bar"
          style={{ flexDirection: 'column', alignItems: 'stretch' }}
        >
          <strong className="hs-r5-title">Host a Table</strong>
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
                  {cnt} Players
                </button>
              ))}
            </div>
            <span className="hs-ct-setup-label">Target Score</span>
            <div className="hs-ct-setup-pills">
              {([250, 500] as Rummy500TargetScore[]).map((pts) => (
                <button
                  key={pts}
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={options.targetScore === pts}
                  onClick={() => updateRules({ targetScore: pts })}
                >
                  {pts} pts
                </button>
              ))}
            </div>
            <span className="hs-ct-setup-label">Include Jokers</span>
            <div className="hs-ct-setup-pills">
              <button
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={options.includeJokers}
                onClick={() => updateRules({ includeJokers: !options.includeJokers })}
              >
                {options.includeJokers ? 'On (25 pts)' : 'Off'}
              </button>
            </div>
            <span className="hs-ct-setup-label">Ace Value</span>
            <div className="hs-ct-setup-pills">
              {([15, 10] as const).map((val) => (
                <button
                  key={val}
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={options.aceValue === val}
                  onClick={() => updateRules({ aceValue: val })}
                >
                  {val} pts
                </button>
              ))}
            </div>
            <span className="hs-ct-setup-label">Rummy Bonus</span>
            <div className="hs-ct-setup-pills">
              <button
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={options.rummyBonus}
                onClick={() => updateRules({ rummyBonus: !options.rummyBonus })}
              >
                {options.rummyBonus ? 'On (2×)' : 'Off'}
              </button>
            </div>
          </div>
          <button
            type="button"
            className="hs-r5-btn hs-r5-btn-primary"
            disabled={busy}
            onClick={() => void handleHostOnline()}
          >
            {busy ? 'Creating…' : 'Host Table'}
          </button>
        </div>

        <div
          className="hs-r5-option-bar"
          style={{ flexDirection: 'column', alignItems: 'stretch' }}
        >
          <strong className="hs-r5-title">Join with Code</strong>
          <div className="hs-r5-actions-row" style={{ justifyContent: 'flex-start' }}>
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="K7M4P2"
              aria-label="Room code"
              maxLength={8}
              className="hs-r5-btn"
              style={{ maxWidth: '160px' }}
            />
            <button
              type="button"
              className="hs-r5-btn hs-r5-btn-primary"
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
      <div className="hs-r5-screen">
        <CardTableLobby
          title="Rummy 500"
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
      <div className="hs-r5-screen">
        <p className="hs-r5-banner" role="status">
          Shuffling Rummy 500 deck…
        </p>
      </div>
    );
  }

  const viewerSeat = activeSnap.viewerSeat;
  const isMyTurn = activeSnap.turn === viewerSeat;
  const canDrawNow = isMyTurn && activeSnap.phase === 'draw';
  const canPlayNow = isMyTurn && activeSnap.phase === 'meld_and_layoff';
  const sortedHandCodes = sortRummyHand(activeSnap.myHand ?? [], sortMode);
  const handCards = sortedHandCodes
    .map((code) => parseCardCode(code))
    .filter((c): c is Card => c !== null);
  const discardCards = (activeSnap.discardPile ?? [])
    .map((code) => parseCardCode(code))
    .filter((c): c is Card => c !== null);
  const selectedIndices = new Set<number>();
  const selectedCodes: string[] = [];
  sortedHandCodes.forEach((code, idx) => {
    if (selectedCodesSet.has(code)) {
      selectedIndices.add(idx);
      selectedCodes.push(code);
    }
  });
  const selectedCards = selectedCodes
    .map((code) => parseCardCode(code))
    .filter((c): c is Card => c !== null);
  const meldCheck = validateMeldSelection(selectedCards, activeSnap.options.aceValue);
  const canDiscardSingle = canPlayNow && selectedCodes.length === 1 && !activeSnap.mustMeldCard;
  const parsedTableMelds = (activeSnap.tableMelds ?? []).map((m) => ({
    ...m,
    parsedCards: (m.cards ?? []).map((c) => parseCardCode(c)).filter((c): c is Card => c !== null),
  }));
  const legalLayoffMeldIds =
    canPlayNow && selectedCards.length === 1 && selectedCards[0]
      ? parsedTableMelds
          .filter((m) => canLayoffOnMeld(selectedCards[0]!, { kind: m.kind, cards: m.parsedCards }))
          .map((m) => m.id)
      : [];

  const handleDiscardPickupAttempt = (idx: number) => {
    if (!canDrawNow) return;
    const picked = discardCards[idx];
    if (!picked) return;
    const cardsAbove = discardCards.slice(idx + 1);
    const legal = findPlayableDiscardPickup(
      picked,
      cardsAbove,
      handCards,
      parsedTableMelds.map((m) => ({ kind: m.kind, cards: m.parsedCards })),
    );
    if (!legal) {
      showToast(
        `${formatShortCodeLabel(formatCardCode(picked))} can't be melded or laid off yet — draw from Stock instead.`,
      );
      return;
    }
    if (idx < discardCards.length - 1) {
      setPendingPickupIdx(idx);
      return;
    }
    setPendingPickupIdx(null);
    void sendAction({ type: 'draw_discard', discardIndex: idx });
  };

  const pendingPickupValid =
    canDrawNow &&
    pendingPickupIdx !== null &&
    pendingPickupIdx >= 0 &&
    pendingPickupIdx < discardCards.length;

  const activePlayerName = activeSnap.seats[activeSnap.turn]?.displayName ?? 'Opponent';
  const turnPrompt =
    activeSnap.phase === 'hand_summary'
      ? `Hand ${activeSnap.handNumber} complete`
      : activeSnap.phase === 'finished'
        ? 'Match complete'
        : canDrawNow
          ? 'Tap Stock or Discard to draw'
          : canPlayNow
            ? selectedCodes.length > 0
              ? `Selected (${selectedCodes.length}): ${selectedCodes.map(formatShortCodeLabel).join(' ')}`
              : activeSnap.mustMeldCard
                ? `Meld or lay off ${formatShortCodeLabel(activeSnap.mustMeldCard)} before discarding`
                : 'Meld, Lay Off, or pick 1 card to Discard'
            : `${activePlayerName} is playing…`;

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
        statusLabel: `${activeSnap.scores[s.index] ?? 0} pts`,
        expression:
          banterQueue.activeBanter?.seatIndex === s.index
            ? banterQueue.activeBanter.expression
            : 'idle',
      };
    });

  const tableMelds: TableMeldDisplay[] = parsedTableMelds.map((m) => ({
    id: m.id,
    ownerName: activeSnap.seats[m.ownerSeat]?.displayName ?? `Seat ${m.ownerSeat + 1}`,
    kind: m.kind,
    cards: m.parsedCards,
    canLayoffSelected: legalLayoffMeldIds.includes(m.id),
  }));

  const playableSet = new Set<number>();
  if (canPlayNow) {
    handCards.forEach((_, i) => playableSet.add(i));
  }

  const showHandSummaryModal =
    (activeSnap.phase === 'hand_summary' ||
      (activeSnap.phase === 'finished' && !viewingFinalResults)) &&
    Boolean(activeSnap.lastRound);
  const canDealNextHand =
    !isOnline ||
    activeSnap.turn === viewerSeat ||
    activeSnap.seats[activeSnap.turn]?.kind === 'cpu';
  const lastRound = activeSnap.lastRound;
  const handEndReason = lastRound
    ? lastRound.stockEmptied
      ? 'Stock ran out — remaining cards deducted.'
      : `${activeSnap.seats[lastRound.outSeat]?.displayName ?? 'A player'} went out!`
    : '';
  const hasRummyBonus = Boolean(lastRound?.rows.some((r) => r.rummyBonus));
  const selectedDiscardLabel = selectedCodes[0] ? formatShortCodeLabel(selectedCodes[0]) : '';
  const noticeText = toastMsg ?? errorMsg;

  return (
    <>
      <CardTableShell
        ariaLabel="Rummy 500 table"
        header={
          <div className="hs-r5-topbar">
            <button
              type="button"
              className="hs-r5-btn"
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
            <h1 className="hs-r5-title">Rummy 500</h1>
            <span className="hs-r5-pill" data-testid="rummy500-hand-badge">
              Hand {activeSnap.handNumber}
            </span>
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
          <div className="hs-r5-felt-zone">
            {noticeText ? (
              <div className="hs-r5-toast-slot" role="status" aria-live="polite">
                <span className="hs-r5-toast" data-testid="rummy500-toast">
                  {noticeText}
                </span>
              </div>
            ) : null}

            <div className="hs-r5-scores-row">
              <span className="hs-r5-pill hs-r5-pill-accent">
                You: {activeSnap.scores[viewerSeat] ?? 0}/{activeSnap.options.targetScore}
              </span>
              <span className="hs-r5-pill">Melded: {activeSnap.meldedPoints[viewerSeat] ?? 0}</span>
            </div>

            <div className="hs-r5-draw-row">
              <div className="hs-r5-stock-wrap">
                <span className="hs-r5-stock-badge">{activeSnap.stockCount}</span>
                <button
                  type="button"
                  className={`hs-r5-stock-btn${canDrawNow ? ' hs-r5-draw-target-active' : ''}`}
                  data-testid="rummy500-stock-btn"
                  disabled={!canDrawNow}
                  aria-label="Draw from stock pile"
                  onClick={() => {
                    setPendingPickupIdx(null);
                    void sendAction({ type: 'draw_stock' });
                  }}
                >
                  <CardBack size="sm" pattern={cardSettings.cardBack} />
                </button>
                <span className="hs-r5-label">Stock</span>
              </div>

              <div
                className={`hs-r5-discard-wrap${canDrawNow ? ' hs-r5-draw-target-active' : ''}${canDiscardSingle ? ' hs-r5-discard-drop-active' : ''}`}
                onClick={
                  canDiscardSingle && selectedCodes[0]
                    ? () => void sendAction({ type: 'discard', card: selectedCodes[0]! })
                    : undefined
                }
              >
                <FannedDiscardPile
                  cards={discardCards}
                  canPickup={canDrawNow}
                  faceStyle={cardSettings.cardFaceStyle}
                  onPickupFromIndex={handleDiscardPickupAttempt}
                />
              </div>
            </div>

            {pendingPickupValid && pendingPickupIdx !== null ? (
              <div
                className="hs-r5-pickup-confirm"
                role="group"
                aria-label="Confirm buried discard pickup"
                data-testid="rummy500-pickup-confirm"
              >
                <span>
                  Pick up {discardCards.length - pendingPickupIdx} cards &amp; meld{' '}
                  {formatShortCodeLabel(formatCardCode(discardCards[pendingPickupIdx]!))}?
                </span>
                <div className="hs-r5-actions-row">
                  <button
                    type="button"
                    className="hs-r5-btn hs-r5-btn-primary"
                    onClick={() => {
                      const idx = pendingPickupIdx;
                      setPendingPickupIdx(null);
                      void sendAction({ type: 'draw_discard', discardIndex: idx });
                    }}
                  >
                    Pick Up {discardCards.length - pendingPickupIdx}
                  </button>
                  <button
                    type="button"
                    className="hs-r5-btn"
                    onClick={() => setPendingPickupIdx(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}

            <TableMeldsZone
              melds={tableMelds}
              faceStyle={cardSettings.cardFaceStyle}
              onLayoffToMeld={(meldId) => {
                if (selectedCodes.length === 1 && selectedCodes[0]) {
                  void sendAction({ type: 'layoff', card: selectedCodes[0], meldId });
                }
              }}
            />

            {activeSnap.lastBanner ? (
              <p className="hs-r5-banner" role="status" data-testid="rummy500-banner">
                {activeSnap.lastBanner}
              </p>
            ) : null}
          </div>
        }
        hand={
          <div className="hs-r5-hand-zone">
            <p className="hs-r5-turn-prompt" data-testid="rummy500-turn-prompt" aria-live="polite">
              {turnPrompt}
            </p>
            <div className="hs-r5-actions-row hs-r5-hand-actions">
              <button
                type="button"
                className="hs-r5-btn"
                data-testid="rummy500-sort-btn"
                title={`Sort hand by ${sortMode === 'rank' ? 'suit' : 'rank'}`}
                onClick={() => setSortMode((curr) => (curr === 'rank' ? 'suit' : 'rank'))}
              >
                Sort: {sortMode === 'rank' ? 'Rank' : 'Suit'}
              </button>
              {canPlayNow ? (
                <>
                  <button
                    type="button"
                    className={`hs-r5-btn${meldCheck.valid ? ' hs-r5-btn-primary' : ''}`}
                    data-testid="rummy500-meld-btn"
                    disabled={!meldCheck.valid}
                    onClick={() => void sendAction({ type: 'meld', cards: selectedCodes })}
                  >
                    {meldCheck.valid ? `Meld (+${meldCheck.points} pts)` : 'Meld'}
                  </button>
                  <button
                    type="button"
                    className={`hs-r5-btn${legalLayoffMeldIds.length > 0 && !meldCheck.valid ? ' hs-r5-btn-primary' : ''}`}
                    data-testid="rummy500-layoff-btn"
                    disabled={selectedCodes.length !== 1 || legalLayoffMeldIds.length === 0}
                    onClick={() => {
                      const targetId = legalLayoffMeldIds[0];
                      if (selectedCodes[0] && targetId) {
                        void sendAction({
                          type: 'layoff',
                          card: selectedCodes[0],
                          meldId: targetId,
                        });
                      }
                    }}
                  >
                    Lay Off
                  </button>
                  <button
                    type="button"
                    className={`hs-r5-btn${canDiscardSingle && !meldCheck.valid && legalLayoffMeldIds.length === 0 ? ' hs-r5-btn-primary' : ''}`}
                    data-testid="rummy500-discard-btn"
                    disabled={!canDiscardSingle}
                    onClick={() =>
                      selectedCodes[0]
                        ? void sendAction({ type: 'discard', card: selectedCodes[0] })
                        : undefined
                    }
                  >
                    {canDiscardSingle ? `Discard ${selectedDiscardLabel}` : 'Discard'}
                  </button>
                  {selectedCodes.length > 0 ? (
                    <button
                      type="button"
                      className="hs-r5-btn"
                      data-testid="rummy500-clear-btn"
                      onClick={() => setSelectedCodesSet(new Set())}
                    >
                      Clear
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
            <PlayerHand
              cards={handCards}
              playableIndices={playableSet}
              selectedIndices={selectedIndices}
              selectionMode="multi"
              faceStyle={cardSettings.cardFaceStyle}
              tapToConfirmMode="off"
              onCardActivate={(_card, idx) => {
                if (!canPlayNow) return;
                const code = sortedHandCodes[idx];
                if (!code) return;
                setSelectedCodesSet((prev) => {
                  const next = new Set(prev);
                  if (next.has(code)) {
                    next.delete(code);
                  } else {
                    next.add(code);
                  }
                  return next;
                });
              }}
            />
          </div>
        }
      />

      {showHandSummaryModal && lastRound ? (
        <div className="hs-r5-modal-backdrop" data-testid="rummy500-hand-summary">
          <div
            className="hs-r5-modal-card"
            role="dialog"
            aria-modal="true"
            aria-label={`Hand ${lastRound.handNumber} Complete`}
          >
            <div className="hs-r5-modal-header">
              <h2 className="hs-r5-modal-title">Hand {lastRound.handNumber} Complete</h2>
              <p className="hs-r5-modal-subtitle">
                {handEndReason}
                {hasRummyBonus ? ' Rummy 2× Bonus!' : ''}
              </p>
            </div>
            <table className="hs-r5-score-table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Melds</th>
                  <th>Deadwood</th>
                  <th>Hand</th>
                  <th>Total / {activeSnap.options.targetScore}</th>
                </tr>
              </thead>
              <tbody>
                {lastRound.rows.map((row) => (
                  <tr key={row.seat}>
                    <td>{activeSnap.seats[row.seat]?.displayName ?? `Seat ${row.seat + 1}`}</td>
                    <td>
                      +{row.meldedPoints}
                      {row.rummyBonus ? ' (2×)' : ''}
                    </td>
                    <td>−{row.deadwood}</td>
                    <td>{row.roundDelta >= 0 ? `+${row.roundDelta}` : row.roundDelta}</td>
                    <td>{row.totalAfter}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="hs-r5-modal-actions">
              {activeSnap.phase === 'finished' ? (
                <button
                  type="button"
                  className="hs-r5-btn hs-r5-btn-primary hs-r5-modal-cta"
                  data-testid="rummy500-view-final-btn"
                  onClick={() => setViewingFinalResults(true)}
                >
                  View Final Results
                </button>
              ) : canDealNextHand ? (
                <button
                  type="button"
                  className="hs-r5-btn hs-r5-btn-primary hs-r5-modal-cta"
                  data-testid="rummy500-next-hand-btn"
                  onClick={() => void sendAction({ type: 'next_hand' })}
                >
                  Deal Hand {lastRound.handNumber + 1}
                </button>
              ) : (
                <span className="hs-r5-pill">Waiting for dealer…</span>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {activeSnap.phase === 'finished' && (!activeSnap.lastRound || viewingFinalResults) ? (
        <div className="hs-r5-modal-backdrop" data-testid="rummy500-match-complete">
          <div
            className="hs-r5-modal-card"
            role="dialog"
            aria-modal="true"
            aria-label="Rummy 500 Match Complete"
          >
            <div className="hs-r5-modal-header">
              <h2 className="hs-r5-modal-title">
                {activeSnap.isTie
                  ? 'Match Tied!'
                  : activeSnap.winnerSeat === viewerSeat
                    ? 'Victory!'
                    : 'Match Complete'}
              </h2>
              <p className="hs-r5-modal-subtitle">
                Target Score: {activeSnap.options.targetScore} pts
              </p>
            </div>
            <table className="hs-r5-score-table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Final Score</th>
                </tr>
              </thead>
              <tbody>
                {activeSnap.seats.map((seat) => (
                  <tr key={seat.index}>
                    <td>{seat.displayName}</td>
                    <td>{activeSnap.scores[seat.index] ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="hs-r5-modal-actions">
              {!isOnline ? (
                <button
                  type="button"
                  className="hs-r5-btn hs-r5-btn-primary hs-r5-modal-cta"
                  onClick={() => void startSolo()}
                >
                  Play Again
                </button>
              ) : null}
              <button type="button" className="hs-r5-btn" onClick={services.onExitToLibrary}>
                Back to Play
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
