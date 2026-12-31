import {
  BoardTableSetup,
  BoardTableShell,
  CardTableLobby,
  createOfflineBanter,
  getCardGamesSettings,
  getCharacterById,
  recordSoloCardMatch,
  useCardRoom,
  useCardTableRuntime,
  useTablePreset,
  type BanterMessage,
  type CharacterId,
  type HowToPlayContent,
  type OpponentSlotSelection,
  type PassAndPlayPlayerConfig,
  type TableSetupConfig,
} from '@hearthside/board-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MANCALA_SCHEMA_VERSION, parseMancalaLaunchMode } from '../metadata';
import type {
  MancalaGameState,
  MancalaOptions,
  MancalaSaveState,
  MancalaSeat,
  MancalaSeatSnapshot,
} from '../types';
import { createMancalaWasmClient, type MancalaWasmClient } from '../wasm/mancalaWasmClient';
import './mancala.css';

export interface MancalaGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClientFactory?: () => MancalaWasmClient;
}

type MancalaRules = {
  stonesPerPit: 3 | 4;
  captureRule: boolean;
};

const MC_DEFAULT_PRESET = {
  opponentCount: 1,
  difficulty: 'medium' as const,
  opponents: ['barnaby'] as const,
  rules: {
    stonesPerPit: 4 as 3 | 4,
    captureRule: true as boolean,
  } satisfies MancalaRules,
};

const MC_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: {
    stonesPerPit: 3 as 3 | 4,
    captureRule: true as boolean,
  } satisfies MancalaRules,
};

function buildSeats(
  hostName: string,
  hostAvatarId: string,
  hostAccent: string,
  setup: TableSetupConfig,
): MancalaSeat[] {
  const sel: OpponentSlotSelection = setup.opponents[0] ?? 'random';
  const pool: CharacterId[] = [
    'barnaby',
    'zorp',
    'pip',
    'aurelia',
    'nana_ruth',
    'leo',
    'captain_sal',
    'maya',
  ];
  const cid: CharacterId = sel !== 'random' ? sel : pool[Math.floor(Math.random() * pool.length)]!;
  const meta = getCharacterById(cid);
  return [
    {
      index: 0,
      kind: 'human',
      displayName: hostName,
      avatarId: hostAvatarId,
      accentColor: hostAccent,
    },
    {
      index: 1,
      kind: 'cpu',
      displayName: meta.name,
      characterId: cid,
      difficulty: setup.difficulty,
    },
  ];
}

/**
 * Deterministic PRNG layout seeded by (pitIndex, stoneIndex) so glass gems
 * cluster and overlap naturally inside each well with zero jitter on re-render.
 */
function gemHash(pitIndex: number, stoneIndex: number, salt: number): number {
  let h = (pitIndex + 1) * 374761393 + (stoneIndex + 1) * 668265263 + salt * 1442695041;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function renderGems(count: number, pitIndex: number, isStore = false, maxShown = 18) {
  const visible = Math.min(count, maxShown);
  return Array.from({ length: visible }, (_, i) => {
    const angle = gemHash(pitIndex, i, 1) * Math.PI * 2;
    const radius = Math.sqrt(gemHash(pitIndex, i, 2));
    const leftPct = isStore
      ? 50 + Math.cos(angle) * radius * 28
      : 50 + Math.cos(angle) * radius * 27;
    const topPct = isStore
      ? 50 + (gemHash(pitIndex, i, 3) * 2 - 1) * 34
      : 50 + Math.sin(angle) * radius * 25;
    const rotDeg = Math.round(gemHash(pitIndex, i, 4) * 360);
    const scale = (0.88 + gemHash(pitIndex, i, 5) * 0.24).toFixed(2);
    const colorIdx = (i * 3 + pitIndex) % 6;
    return (
      <span
        key={i}
        className={`hs-mc-gem hs-mc-gem-${colorIdx}`}
        style={{
          left: `${leftPct.toFixed(1)}%`,
          top: `${topPct.toFixed(1)}%`,
          transform: `translate(-50%, -50%) rotate(${rotDeg}deg) scale(${scale})`,
          zIndex: i + 1,
        }}
        aria-hidden="true"
      />
    );
  });
}

export function MancalaGame({ services, initialMode, wasmClientFactory }: MancalaGameProps) {
  const launch = useMemo(() => parseMancalaLaunchMode(initialMode), [initialMode]);
  const isGuest = Boolean(services.activeProfile.isGuest);
  const cardSettings = useMemo(() => getCardGamesSettings(services.settings), [services.settings]);
  const {
    audio,
    audioControls,
    banterQueue,
    captionsEnabled,
    effectiveAdultBanter,
    getCpuTurnDelayMs,
    waitBeforeCpuTurn,
  } = useCardTableRuntime(services, cardSettings);
  const { preset, resetKey, savePreset, updateRules, resetToDefaults } = useTablePreset(
    services,
    'mancala',
    MC_DEFAULT_PRESET,
    MC_CHILD_DEFAULTS,
  );
  const options: MancalaOptions = preset.rules;

  const [mode, setMode] = useState<
    'setup' | 'solo' | 'pass_and_play' | 'online_entry' | 'online_lobby' | 'online_playing'
  >(() =>
    launch.roomCode && !isGuest
      ? 'online_lobby'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [gameState, setGameState] = useState<MancalaGameState | null>(null);
  const [history, setHistory] = useState<readonly MancalaGameState[]>([]);
  const [snapshot, setSnapshot] = useState<MancalaSeatSnapshot | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [activeSowPit, setActiveSowPit] = useState<number | null>(null);
  const [alwaysShowCounts, setAlwaysShowCounts] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState(launch.roomCode ?? '');
  const [onlineCode, setOnlineCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [busy, setBusy] = useState(false);

  const clientRef = useRef<MancalaWasmClient | null>(null);
  const banterSeqRef = useRef(1);
  const lastEnqueuedBanterRef = useRef<string | null>(null);
  const recordedMatchRef = useRef<string | null>(null);
  const sowTimersRef = useRef<number[]>([]);
  const prevOnlineTurnRef = useRef<number | null>(null);
  const fastBots =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = wasmClientFactory ? wasmClientFactory() : createMancalaWasmClient();
    }
    return clientRef.current;
  }, [wasmClientFactory]);

  useEffect(() => {
    return () => {
      sowTimersRef.current.forEach((t) => window.clearTimeout(t));
      sowTimersRef.current = [];
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  const animateSowing = useCallback(
    (steps: readonly number[] | undefined) => {
      sowTimersRef.current.forEach((t) => window.clearTimeout(t));
      sowTimersRef.current = [];
      if (!steps || steps.length === 0 || fastBots) {
        setActiveSowPit(null);
        return;
      }
      const stepMs = 110;
      const limit = Math.min(steps.length, 10);
      for (let i = 0; i < limit; i++) {
        const pit = steps[i]!;
        const id = window.setTimeout(() => {
          setActiveSowPit(pit);
          audio.playStoneDrop();
        }, i * stepMs);
        sowTimersRef.current.push(id);
      }
      sowTimersRef.current.push(
        window.setTimeout(() => setActiveSowPit(null), limit * stepMs + 220),
      );
    },
    [audio, fastBots],
  );

  const persistSolo = useCallback(
    async (st: MancalaGameState, hist: readonly MancalaGameState[]) => {
      if (st.phase === 'finished') {
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const save: MancalaSaveState = {
        state: st,
        history: hist,
        options: st.options,
        elapsedMs: 0,
      };
      await services.storage
        .saveGame({
          schemaVersion: MANCALA_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'mancala',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `mancala:${st.seed}`,
            completed: false,
            elapsedMs: 0,
            filledCells: st.moveCount,
            progressLabel: `${st.pits[6] ?? 0} – ${st.pits[13] ?? 0}`,
          },
          payload: JSON.stringify(save),
        })
        .catch(() => {});
    },
    [services.activeProfile.id, services.storage],
  );

  const emitBanterEvents = useCallback(
    (st: MancalaGameState, events: readonly string[]) => {
      if (events.length === 0 || !cardSettings.cpuBanterEnabled) return;
      const cpuSeat = st.seats.find((s) => s.kind === 'cpu' && s.characterId);
      if (!cpuSeat || !cpuSeat.characterId) return;
      const msg = createOfflineBanter(
        cpuSeat.index,
        cpuSeat.characterId,
        events[events.length - 1]!,
        banterSeqRef.current++,
        effectiveAdultBanter,
        'board',
      );
      setSoloBanter({ ...msg, speakerName: cpuSeat.displayName });
    },
    [cardSettings.cpuBanterEnabled, effectiveAdultBanter],
  );

  const syncSnapshot = useCallback(
    async (
      st: MancalaGameState,
      hist: readonly MancalaGameState[],
      persist = true,
      pnp = false,
    ) => {
      const snap = await getClient().snapshotForSeat(st, pnp ? st.turn : 0);
      setGameState(st);
      setHistory(hist);
      setSnapshot(snap);
      if (st.phase === 'finished' && recordedMatchRef.current !== `mc-${st.seed}`) {
        recordedMatchRef.current = `mc-${st.seed}`;
        audio.playChime();
        if (!pnp) {
          recordSoloCardMatch(services, {
            matchId: `mancala-solo-${st.seed}`,
            gameId: 'mancala',
            won: !st.isTie && st.winnerSeat === 0,
            tied: Boolean(st.isTie),
            highlights: {
              extraTurns: st.extraTurns[0] ?? 0,
              captures: st.captures[0] ?? 0,
            },
          });
        }
      }
      if (persist && !pnp) {
        await persistSolo(st, hist);
      }
    },
    [audio, getClient, persistSolo, services],
  );

  useEffect(() => {
    if (launch.mode === 'online' || launch.mode === 'pass_and_play' || launch.roomCode) return;
    let active = true;
    void services.storage
      .loadSave<string>('solo')
      .then(async (env) => {
        if (!active || !env || typeof env.payload !== 'string') return;
        const parsed = JSON.parse(env.payload) as MancalaSaveState | null;
        if (!parsed?.state || parsed.state.phase === 'finished') return;
        if (parsed.options) {
          updateRules({
            stonesPerPit: parsed.options.stonesPerPit === 3 ? 3 : 4,
            captureRule: Boolean(parsed.options.captureRule),
          });
        }
        await syncSnapshot(parsed.state, parsed.history ?? [], false);
        if (active) setMode('solo');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [launch.mode, launch.roomCode, services.storage, syncSnapshot, updateRules]);

  const startSolo = useCallback(
    async (cfg: TableSetupConfig) => {
      if (busy) return;
      setBusy(true);
      setErrorMsg(null);
      recordedMatchRef.current = null;
      savePreset({
        opponentCount: 1,
        difficulty: cfg.difficulty,
        opponents: cfg.opponents,
        rules: options,
      });
      await audio.unlock();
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
        await syncSnapshot(res.state, []);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Mancala.');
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
      syncSnapshot,
    ],
  );

  const startPassAndPlay = useCallback(
    async (players: readonly PassAndPlayPlayerConfig[]) => {
      if (busy) return;
      setBusy(true);
      setErrorMsg(null);
      recordedMatchRef.current = null;
      await audio.unlock();
      const firstIdx = players[1]?.pawnId === 'south' ? 1 : 0;
      const secondIdx = firstIdx === 0 ? 1 : 0;
      const seats: MancalaSeat[] = [
        {
          index: 0,
          kind: 'human',
          displayName: players[firstIdx]?.name || 'Player 1',
          avatarId: services.activeProfile.avatarId,
          accentColor: services.activeProfile.accentColor,
        },
        {
          index: 1,
          kind: 'human',
          displayName: players[secondIdx]?.name || 'Player 2',
          avatarId: services.activeProfile.avatarId,
          accentColor: services.activeProfile.accentColor,
        },
      ];
      try {
        const seed = Math.floor(Math.random() * 1_000_000) + 1;
        const res = await getClient().newGame(seed, seats, options);
        setMode('pass_and_play');
        await syncSnapshot(res.state, [], false, true);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Pass & Play.');
      } finally {
        setBusy(false);
      }
    },
    [audio, busy, getClient, options, services.activeProfile, syncSnapshot],
  );

  const sowSolo = useCallback(
    async (pit: number) => {
      const pnp = mode === 'pass_and_play';
      if (!gameState || gameState.phase !== 'playing') return;
      if (!pnp && gameState.turn !== 0) return;
      const actor = pnp ? gameState.turn : 0;
      setErrorMsg(null);
      try {
        const res = await getClient().applyAction(gameState, actor, { type: 'sow', pit });
        animateSowing(res.state.lastSowingSteps);
        if (fastBots) audio.playStoneDrop();
        if (!pnp) emitBanterEvents(res.state, res.events);
        await syncSnapshot(res.state, [...history, gameState], !pnp, pnp);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Invalid pit.');
      }
    },
    [
      animateSowing,
      audio,
      emitBanterEvents,
      fastBots,
      gameState,
      getClient,
      history,
      mode,
      syncSnapshot,
    ],
  );

  const handleUndo = useCallback(async () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1]!;
    const pnp = mode === 'pass_and_play';
    await syncSnapshot(prev, history.slice(0, -1), !pnp, pnp);
  }, [history, mode, syncSnapshot]);

  const mcCpuRef = useRef({
    gameState,
    history,
    getClient,
    animateSowing,
    emitBanterEvents,
    syncSnapshot,
    waitBeforeCpuTurn,
    getCpuTurnDelayMs,
  });
  mcCpuRef.current = {
    gameState,
    history,
    getClient,
    animateSowing,
    emitBanterEvents,
    syncSnapshot,
    waitBeforeCpuTurn,
    getCpuTurnDelayMs,
  };

  useEffect(() => {
    const st = mcCpuRef.current.gameState;
    if (mode !== 'solo' || !st || st.phase !== 'playing') return;
    const active = st.seats[st.turn];
    if (!active || active.kind !== 'cpu') return;
    let cancelled = false;
    const delay = fastBots
      ? 40
      : Math.min(500, Math.max(350, mcCpuRef.current.getCpuTurnDelayMs()));
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          if (!fastBots) {
            await Promise.race([
              mcCpuRef.current.waitBeforeCpuTurn(),
              new Promise<void>((resolve) => window.setTimeout(resolve, 1800)),
            ]);
          }
          if (cancelled) return;
          const rt = mcCpuRef.current;
          const live = rt.gameState;
          if (!live || live.phase !== 'playing') return;
          const liveSeat = live.seats[live.turn];
          if (!liveSeat || liveSeat.kind !== 'cpu') return;
          const act = await rt
            .getClient()
            .computeBotAction(
              live,
              liveSeat.index,
              liveSeat.characterId ?? 'barnaby',
              liveSeat.difficulty ?? 'medium',
            );
          if (cancelled) return;
          const res = await rt.getClient().applyAction(live, liveSeat.index, act);
          if (cancelled) return;
          rt.animateSowing(res.state.lastSowingSteps);
          rt.emitBanterEvents(res.state, res.events);
          await rt.syncSnapshot(res.state, rt.history);
        } catch (err) {
          if (!cancelled) {
            console.error('[Mancala CPU] failed to move:', err);
          }
        }
      })();
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fastBots, gameState?.moveCount, gameState?.phase, gameState?.seed, gameState?.turn, mode]);

  const cardRoom = useCardRoom<MancalaSeatSnapshot>({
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
      activeSnap.phase === 'playing'
    ) {
      audio.playTurnPing();
    }
  }, [activeSnap, audio, isOnline]);

  const activeBanter = isOnline ? cardRoom.activeBanter : soloBanter;
  useEffect(() => {
    if (activeBanter && activeBanter.id !== lastEnqueuedBanterRef.current) {
      lastEnqueuedBanterRef.current = activeBanter.id;
      banterQueue.enqueue(activeBanter);
    }
  }, [activeBanter, banterQueue]);

  const howToPlay: HowToPlayContent = useMemo(
    () => ({
      title: 'Mancala (Kalah)',
      summary: 'Sow stones counter-clockwise and collect the most gems in your right store.',
      activeHouseRules: [
        `${options.stonesPerPit} stones per pit`,
        options.captureRule ? 'Capture Rule: On' : 'Capture Rule: Off',
      ],
      sections: [
        {
          heading: 'Sowing & Extra Turns',
          bullets: [
            'Pick any non-empty pit on your side. Stones drop one-by-one counter-clockwise, skipping your opponent’s store.',
            'If your last stone lands in your own store, you immediately earn an Extra Turn!',
          ],
        },
        {
          heading: 'Captures & Endgame',
          bullets: [
            'When Capture is On, landing your last stone in an empty pit on your side captures all stones in the opposite pit.',
            'When one side runs empty, remaining stones sweep into their owner’s store. Most stones wins!',
          ],
        },
      ],
    }),
    [options.stonesPerPit, options.captureRule],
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
          gameId: 'mancala',
          seatCount: 2,
          options: {
            ...options,
            cpuSpeed: cardSettings.cpuSpeed,
            tieSpeedToBanter: cardSettings.tieSpeedToBanter,
            adultBanter: effectiveAdultBanter,
          },
        }),
      });
      if (!res.ok) throw new Error('Could not create online Mancala room.');
      const data = (await res.json()) as { room: { code: string } };
      setOnlineCode(data.room.code);
      setMode('online_lobby');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to host room.');
    } finally {
      setBusy(false);
    }
  }, [busy, cardSettings.cpuSpeed, cardSettings.tieSpeedToBanter, effectiveAdultBanter, options]);

  if (mode === 'setup') {
    return (
      <div className="hs-mc-setup-screen">
        <BoardTableSetup
          testId="mancala-setup"
          title="Mancala"
          defaultDifficulty={preset.difficulty}
          initialOpponents={preset.opponents}
          initialMode={launch.mode === 'pass_and_play' ? 'pass_and_play' : 'solo'}
          savedMatch={
            gameState && snapshot && gameState.phase !== 'finished'
              ? {
                  modeLabel: gameState.seats.every((s) => s.kind === 'human')
                    ? 'Pass & Play'
                    : 'Solo vs. CPU',
                  progressLabel: `Move ${gameState.moveCount}`,
                  onResume: () =>
                    setMode(
                      gameState.seats.every((s) => s.kind === 'human') ? 'pass_and_play' : 'solo',
                    ),
                  onDiscard: () => {
                    setGameState(null);
                    setSnapshot(null);
                    setHistory([]);
                    void services.storage.deleteSave('solo').catch(() => {});
                  },
                }
              : null
          }
          passAndPlay={{
            minPlayers: 2,
            maxPlayers: 2,
            defaultPlayerCount: 2,
            defaultFirstPlayerName: services.activeProfile.name || 'Player 1',
            uniquePawns: true,
            pawnOptions: [
              { id: 'south', label: 'South (1st)' },
              { id: 'north', label: 'North (2nd)' },
            ],
            confirmLabel: 'Start Pass & Play',
            onStartPassAndPlay: (players) => void startPassAndPlay(players),
          }}
          resetKey={resetKey}
          onResetDefaults={resetToDefaults}
          howToPlay={howToPlay}
          errorMsg={errorMsg}
          busy={busy}
          isGuest={isGuest}
          onExit={services.onExitToLibrary}
          onStartSolo={(cfg) => void startSolo(cfg)}
          onOpenOnline={() => {
            setErrorMsg(null);
            setMode('online_entry');
          }}
          rulesSlot={
            <div className="hs-ct-setup-group">
              <span className="hs-ct-setup-label">Stones per Pit</span>
              <div className="hs-ct-setup-pills">
                {([4, 3] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={options.stonesPerPit === cnt}
                    onClick={() => updateRules({ stonesPerPit: cnt })}
                  >
                    {cnt} {cnt === 4 ? '(Standard)' : '(Quick)'}
                  </button>
                ))}
              </div>
              <span className="hs-ct-setup-label">Capture Rule</span>
              <div className="hs-ct-setup-pills">
                <button
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={options.captureRule}
                  onClick={() => updateRules({ captureRule: !options.captureRule })}
                >
                  {options.captureRule ? 'Capture: On' : 'Capture: Off'}
                </button>
              </div>
            </div>
          }
        />
      </div>
    );
  }

  if (mode === 'online_entry' && !isGuest) {
    return (
      <div className="hs-bt-setup-screen" data-testid="mancala-online-entry">
        <div className="hs-bt-setup-topbar">
          <button type="button" className="hs-bt-btn" onClick={() => setMode('setup')}>
            ← Play
          </button>
          <h2 className="hs-bt-setup-title">Mancala Online</h2>
          <span />
        </div>
        {errorMsg ? (
          <p className="hs-bt-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
        <div className="hs-bt-online-bar-col">
          <strong className="hs-bt-online-label">Host a 1v1 Table</strong>
          <div className="hs-ct-setup-pills">
            {([4, 3] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={options.stonesPerPit === cnt}
                onClick={() => updateRules({ stonesPerPit: cnt })}
              >
                {cnt} stones
              </button>
            ))}
            <button
              type="button"
              className="hs-ct-pill-btn"
              aria-pressed={options.captureRule}
              onClick={() => updateRules({ captureRule: !options.captureRule })}
            >
              {options.captureRule ? 'Capture: On' : 'Capture: Off'}
            </button>
          </div>
          <button
            type="button"
            className="hs-bt-btn hs-bt-btn-primary"
            disabled={busy}
            onClick={() => void handleHostOnline()}
          >
            {busy ? 'Creating…' : 'Host Table'}
          </button>
        </div>
        <div className="hs-bt-online-bar-col">
          <strong className="hs-bt-online-label">Join with Code</strong>
          <div className="hs-bt-header-left">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="K7M4P2"
              aria-label="Room code"
              maxLength={8}
              className="hs-bt-btn"
              style={{ maxWidth: '160px' }}
            />
            <button
              type="button"
              className="hs-bt-btn hs-bt-btn-primary"
              disabled={joinCode.replace(/[^A-Za-z0-9]/g, '').length !== 6}
              onClick={() => {
                setOnlineCode(joinCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase());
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
      <div className="hs-bt-setup-screen">
        <CardTableLobby
          title="Mancala"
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
      <div className="hs-bt-setup-screen">
        <p className="hs-bt-notice" role="status">
          Setting up Mancala board…
        </p>
      </div>
    );
  }

  const isPassAndPlay = mode === 'pass_and_play';
  const viewerSeat = isPassAndPlay ? 0 : activeSnap.viewerSeat;
  const oppSeatIdx = 1 - viewerSeat;
  const oppSeat = activeSnap.seats[oppSeatIdx] ?? activeSnap.seats[1]!;
  const isMyTurn = isPassAndPlay
    ? activeSnap.phase === 'playing'
    : activeSnap.phase === 'playing' && activeSnap.turn === viewerSeat;
  const legalSet = new Set(activeSnap.legalPits ?? []);

  // Always orient Seat 0 (or viewer) along the bottom (left->right) with their store on the right.
  const myStoreIdx = viewerSeat === 0 ? 6 : 13;
  const oppStoreIdx = viewerSeat === 0 ? 13 : 6;
  const myPitIndices = viewerSeat === 0 ? [0, 1, 2, 3, 4, 5] : [7, 8, 9, 10, 11, 12];
  const oppPitIndices = viewerSeat === 0 ? [12, 11, 10, 9, 8, 7] : [5, 4, 3, 2, 1, 0];

  const myStoreCount = activeSnap.pits[myStoreIdx] ?? 0;
  const oppStoreCount = activeSnap.pits[oppStoreIdx] ?? 0;
  const storePulseMine =
    (activeSnap.lastExtraTurn && activeSnap.turn === viewerSeat) ||
    (activeSnap.lastCapturedCount > 0 && activeSnap.lastCapturePit >= 0 && !isMyTurn);

  const activeName = activeSnap.seats[activeSnap.turn]?.displayName ?? 'Player';
  const winnerName =
    activeSnap.winnerSeat >= 0
      ? (activeSnap.seats[activeSnap.winnerSeat]?.displayName ?? 'Player')
      : 'Player';
  const turnLabel =
    activeSnap.phase === 'finished'
      ? activeSnap.isTie
        ? 'Tie!'
        : isPassAndPlay
          ? `${winnerName} Wins!`
          : activeSnap.winnerSeat === viewerSeat
            ? 'You Win!'
            : `${oppSeat.displayName} Wins`
      : isPassAndPlay
        ? `${activeName}${activeSnap.lastExtraTurn ? ' Extra Turn!' : "'s Turn"} (${activeSnap.turn === 0 ? 'South' : 'North'})`
        : isMyTurn
          ? activeSnap.lastExtraTurn
            ? 'Extra Turn!'
            : 'Your Turn'
          : `${oppSeat.displayName}…`;

  return (
    <BoardTableShell
      ariaLabel="Mancala table"
      title="Mancala"
      turnLabel={turnLabel}
      opponent={{
        seatIndex: oppSeat.index,
        kind: oppSeat.kind,
        displayName: oppSeat.displayName,
        characterId: oppSeat.characterId,
        difficulty: oppSeat.difficulty,
        isActiveTurn: activeSnap.phase === 'playing' && activeSnap.turn === oppSeat.index,
        scoreLabel: `${oppStoreCount} gems`,
      }}
      activeBanter={banterQueue.activeBanter}
      speakingSeatIndex={banterQueue.speakingSeatIndex}
      isVoicePlaying={banterQueue.isVoicePlaying}
      captionsEnabled={captionsEnabled}
      cpuBanterEnabled={cardSettings.cpuBanterEnabled}
      howToPlay={howToPlay}
      audioControls={audioControls}
      systemNotice={isOnline ? cardRoom.systemNotice : null}
      banner={errorMsg ?? activeSnap.lastBanner}
      canUndo={!isOnline && history.length > 0 && activeSnap.phase === 'playing'}
      onUndo={!isOnline ? () => void handleUndo() : undefined}
      onNewGame={() => {
        if (isOnline) {
          cardRoom.leave();
          setOnlineCode(null);
        }
        setMode('setup');
      }}
      onExit={() => {
        if (isOnline) {
          cardRoom.leave();
          setOnlineCode(null);
        }
        services.onExitToLibrary();
      }}
      onHostTakeoverSeat={
        isOnline
          ? (seatIndex) => {
              void cardRoom.takeoverSeatWithCpu(seatIndex).catch(() => {});
            }
          : undefined
      }
      playerStatus={
        <>
          <span>You</span>
          <span className="hs-bt-pill">{myStoreCount} gems</span>
          <button
            type="button"
            className="hs-bt-btn"
            aria-pressed={alwaysShowCounts}
            onClick={() => setAlwaysShowCounts((v) => !v)}
          >
            Counts: {alwaysShowCounts ? 'On' : 'Hover'}
          </button>
        </>
      }
    >
      <div className="hs-mc-wrap">
        <div
          className="hs-mc-board"
          role="group"
          aria-label="Mancala 6 by 2 board"
          data-testid="mancala-board"
        >
          {/* Opponent store (left) */}
          <div
            className={`hs-mc-store${activeSowPit === oppStoreIdx ? ' hs-mc-store-pulse' : ''}`}
            aria-label={`${oppSeat.displayName} store: ${oppStoreCount} stones`}
          >
            <span className="hs-mc-store-label">Opp</span>
            <div className="hs-mc-store-gems">
              {renderGems(oppStoreCount, oppStoreIdx, true, 24)}
            </div>
            <span className="hs-mc-store-count">{oppStoreCount}</span>
          </div>

          <div className="hs-mc-pits-grid">
            {/* Opponent top row */}
            <div className="hs-mc-row">
              {oppPitIndices.map((pitIdx) => {
                const count = activeSnap.pits[pitIdx] ?? 0;
                const canSowTop =
                  isPassAndPlay &&
                  activeSnap.phase === 'playing' &&
                  legalSet.has(pitIdx) &&
                  count > 0;
                return (
                  <button
                    key={pitIdx}
                    type="button"
                    className={`hs-mc-pit${canSowTop ? ' hs-mc-pit-legal' : ''}${activeSowPit === pitIdx ? ' hs-mc-pit-active-sow' : ''}`}
                    disabled={!canSowTop}
                    data-pit={pitIdx}
                    data-legal={canSowTop ? 'true' : undefined}
                    aria-label={`${isPassAndPlay ? oppSeat.displayName : 'Opponent'} pit, ${count} stones${canSowTop ? ', click to sow' : ''}`}
                    onClick={() => {
                      if (!canSowTop) return;
                      void sowSolo(pitIdx);
                    }}
                  >
                    <div className="hs-mc-gem-cluster">{renderGems(count, pitIdx)}</div>
                    <span
                      className={`hs-mc-pit-count${alwaysShowCounts ? '' : ' hs-mc-pit-count-hover'}`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Player bottom row */}
            <div className="hs-mc-row">
              {myPitIndices.map((pitIdx, pos) => {
                const count = activeSnap.pits[pitIdx] ?? 0;
                const canSow = isMyTurn && legalSet.has(pitIdx) && count > 0;
                return (
                  <button
                    key={pitIdx}
                    type="button"
                    className={`hs-mc-pit${canSow ? ' hs-mc-pit-legal' : ''}${activeSowPit === pitIdx ? ' hs-mc-pit-active-sow' : ''}`}
                    disabled={!canSow}
                    data-pit={pitIdx}
                    data-legal={canSow ? 'true' : undefined}
                    aria-label={`Your pit ${pos + 1}, ${count} stones${canSow ? ', click to sow' : ''}`}
                    onClick={() => {
                      if (!canSow) return;
                      if (isOnline) {
                        cardRoom.sendAction({ type: 'sow', pit: pitIdx });
                      } else {
                        void sowSolo(pitIdx);
                      }
                    }}
                  >
                    <div className="hs-mc-gem-cluster">{renderGems(count, pitIdx)}</div>
                    <span
                      className={`hs-mc-pit-count${alwaysShowCounts ? '' : ' hs-mc-pit-count-hover'}`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Player store (right) */}
          <div
            className={`hs-mc-store${storePulseMine || activeSowPit === myStoreIdx ? ' hs-mc-store-pulse' : ''}`}
            aria-label={`Your store: ${myStoreCount} stones`}
          >
            <span className="hs-mc-store-label">You</span>
            <div className="hs-mc-store-gems">{renderGems(myStoreCount, myStoreIdx, true, 24)}</div>
            <span className="hs-mc-store-count">{myStoreCount}</span>
          </div>
        </div>
      </div>
    </BoardTableShell>
  );
}
