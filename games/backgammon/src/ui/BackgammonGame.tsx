import {
  BoardTableSetup,
  BoardTableShell,
  CardTableLobby,
  DiceTray,
  createOfflineBanter,
  getCardGamesSettings,
  getCharacterById,
  recordSoloCardMatch,
  useCardRoom,
  useCardTableRuntime,
  useTablePreset,
  type BanterMessage,
  type CharacterId,
  type DieState,
  type HowToPlayContent,
  type OpponentSlotSelection,
  type PassAndPlayPlayerConfig,
  type TableSetupConfig,
} from '@hearthside/board-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BACKGAMMON_SCHEMA_VERSION, parseBackgammonLaunchMode } from '../metadata';
import type {
  BackgammonAction,
  BackgammonGameState,
  BackgammonOptions,
  BackgammonSaveState,
  BackgammonSeat,
  BackgammonSeatSnapshot,
} from '../types';
import {
  createBackgammonWasmClient,
  type BackgammonWasmClient,
} from '../wasm/backgammonWasmClient';
import './backgammon.css';

export interface BackgammonGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClientFactory?: () => BackgammonWasmClient;
}

type BackgammonRules = {
  matchTarget: 1 | 3 | 5;
  doublingCube: boolean;
  showPipCount: boolean;
};

const BG_DEFAULT_PRESET = {
  opponentCount: 1,
  difficulty: 'medium' as const,
  opponents: ['random'] as const,
  rules: {
    matchTarget: 1 as 1 | 3 | 5,
    doublingCube: false as boolean,
    showPipCount: true as boolean,
  } satisfies BackgammonRules,
};

const BG_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: {
    matchTarget: 1 as 1 | 3 | 5,
    doublingCube: false as boolean,
    showPipCount: true as boolean,
  } satisfies BackgammonRules,
};

const TOP_LEFT_POINTS = [12, 13, 14, 15, 16, 17] as const;
const TOP_RIGHT_POINTS = [18, 19, 20, 21, 22, 23] as const;
const BOT_LEFT_POINTS = [11, 10, 9, 8, 7, 6] as const;
const BOT_RIGHT_POINTS = [5, 4, 3, 2, 1, 0] as const;

function buildSeats(
  hostName: string,
  hostAvatarId: string,
  hostAccent: string,
  setup: TableSetupConfig,
): BackgammonSeat[] {
  const sel: OpponentSlotSelection = setup.opponents[0] ?? 'random';
  const pool: CharacterId[] = [
    'leo',
    'maya',
    'zorp',
    'pip',
    'aurelia',
    'barnaby',
    'nana_ruth',
    'captain_sal',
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

function buildDiceStates(
  dice: readonly number[] | null | undefined,
  remaining: readonly number[] | null | undefined,
  phase: string,
): DieState[] {
  if (phase === 'rolling' || !dice || dice.length < 2) {
    return [];
  }
  const d0 = dice[0] ?? 1;
  const d1 = dice[1] ?? 1;
  const full = d0 === d1 ? [d0, d0, d0, d0] : [d0, d1];
  const remPool = [...(remaining ?? [])];
  return full.map((val) => {
    const idx = remPool.indexOf(val);
    if (idx >= 0) {
      remPool.splice(idx, 1);
      return { value: val, used: false };
    }
    return { value: val, used: true };
  });
}

export function BackgammonGame({ services, initialMode, wasmClientFactory }: BackgammonGameProps) {
  const launch = useMemo(() => parseBackgammonLaunchMode(initialMode), [initialMode]);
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
    'backgammon',
    BG_DEFAULT_PRESET,
    BG_CHILD_DEFAULTS,
  );
  const options: BackgammonOptions = preset.rules;

  const [mode, setMode] = useState<
    'setup' | 'solo' | 'pass_and_play' | 'online_entry' | 'online_lobby' | 'online_playing'
  >(() =>
    launch.roomCode && !isGuest
      ? 'online_lobby'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [gameState, setGameState] = useState<BackgammonGameState | null>(null);
  const [snapshot, setSnapshot] = useState<BackgammonSeatSnapshot | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [selectedFrom, setSelectedFrom] = useState<number | null>(null);
  const [rollingAnim, setRollingAnim] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState(launch.roomCode ?? '');
  const [onlineCode, setOnlineCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [busy, setBusy] = useState(false);

  const clientRef = useRef<BackgammonWasmClient | null>(null);
  const banterSeqRef = useRef(1);
  const lastEnqueuedBanterRef = useRef<string | null>(null);
  const recordedMatchRef = useRef<string | null>(null);
  const prevRollSeqRef = useRef<number>(0);
  const prevOnlineTurnRef = useRef<number | null>(null);
  const fastBots =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = wasmClientFactory ? wasmClientFactory() : createBackgammonWasmClient();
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
    async (st: BackgammonGameState) => {
      if (st.phase === 'finished') {
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const save: BackgammonSaveState = { state: st, options: st.options, elapsedMs: 0 };
      await services.storage
        .saveGame({
          schemaVersion: BACKGAMMON_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'backgammon',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `backgammon:${st.seed}`,
            completed: false,
            elapsedMs: 0,
            filledCells: st.moveCount,
            progressLabel: `Game ${st.gameNumber} · ${st.matchScores[0] ?? 0}–${st.matchScores[1] ?? 0}`,
          },
          payload: JSON.stringify(save),
        })
        .catch(() => {});
    },
    [services.activeProfile.id, services.storage],
  );

  const emitBanterEvents = useCallback(
    (st: BackgammonGameState, events: readonly string[]) => {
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

  const triggerRollAnim = useCallback(() => {
    if (fastBots) return;
    setRollingAnim(true);
    audio.playDiceRoll();
    window.setTimeout(() => setRollingAnim(false), 420);
  }, [audio, fastBots]);

  const syncSnapshot = useCallback(
    async (st: BackgammonGameState, persist = true, pnp = false) => {
      const snap = await getClient().snapshotForSeat(st, pnp ? st.turn : 0);
      setGameState(st);
      setSnapshot(snap);
      setSelectedFrom(null);
      if (st.rollSeq > prevRollSeqRef.current && prevRollSeqRef.current > 0) {
        triggerRollAnim();
      }
      prevRollSeqRef.current = st.rollSeq;

      if (st.phase === 'finished' && recordedMatchRef.current !== `bg-${st.seed}`) {
        recordedMatchRef.current = `bg-${st.seed}`;
        audio.playChime();
        if (!pnp) {
          recordSoloCardMatch(services, {
            matchId: `backgammon-solo-${st.seed}`,
            gameId: 'backgammon',
            won: st.winnerSeat === 0,
            highlights: {
              gammons: st.gammons[0] ?? 0,
              backgammons: st.backgammons[0] ?? 0,
              barHits: st.barHits[0] ?? 0,
            },
          });
        }
      }
      if (persist && !pnp) {
        await persistSolo(st);
      }
    },
    [audio, getClient, persistSolo, services, triggerRollAnim],
  );

  useEffect(() => {
    if (launch.mode === 'online' || launch.mode === 'pass_and_play' || launch.roomCode) return;
    let active = true;
    void services.storage
      .loadSave<string>('solo')
      .then(async (env) => {
        if (!active || !env || typeof env.payload !== 'string') return;
        const parsed = JSON.parse(env.payload) as BackgammonSaveState | null;
        if (!parsed?.state || parsed.state.phase === 'finished') return;
        prevRollSeqRef.current = parsed.state.rollSeq;
        await syncSnapshot(parsed.state, false);
        if (active) setMode('solo');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [launch.mode, launch.roomCode, services.storage, syncSnapshot]);

  const startSolo = useCallback(
    async (cfg: TableSetupConfig) => {
      if (busy) return;
      setBusy(true);
      setErrorMsg(null);
      recordedMatchRef.current = null;
      prevRollSeqRef.current = 0;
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
        prevRollSeqRef.current = res.state.rollSeq;
        triggerRollAnim();
        emitBanterEvents(res.state, res.events);
        await syncSnapshot(res.state);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Backgammon.');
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
      triggerRollAnim,
    ],
  );

  const startPassAndPlay = useCallback(
    async (players: readonly PassAndPlayPlayerConfig[]) => {
      if (busy) return;
      setBusy(true);
      setErrorMsg(null);
      recordedMatchRef.current = null;
      prevRollSeqRef.current = 0;
      await audio.unlock();
      const firstIdx = players[1]?.pawnId === 'white' ? 1 : 0;
      const secondIdx = firstIdx === 0 ? 1 : 0;
      const seats: BackgammonSeat[] = [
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
        prevRollSeqRef.current = res.state.rollSeq;
        triggerRollAnim();
        await syncSnapshot(res.state, false, true);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Pass & Play.');
      } finally {
        setBusy(false);
      }
    },
    [audio, busy, getClient, options, services.activeProfile, syncSnapshot, triggerRollAnim],
  );

  const applySoloAction = useCallback(
    async (action: BackgammonAction) => {
      if (!gameState) return;
      const pnp = mode === 'pass_and_play';
      const actor = pnp ? gameState.turn : 0;
      setErrorMsg(null);
      try {
        const res = await getClient().applyAction(gameState, actor, action);
        if (action.type === 'move') audio.playCheckerSlide();
        if (!pnp) emitBanterEvents(res.state, res.events);
        await syncSnapshot(res.state, !pnp, pnp);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Invalid move.');
      }
    },
    [audio, emitBanterEvents, gameState, getClient, mode, syncSnapshot],
  );

  const bgCpuRef = useRef({
    gameState,
    getClient,
    audio,
    emitBanterEvents,
    syncSnapshot,
    waitBeforeCpuTurn,
    getCpuTurnDelayMs,
  });
  bgCpuRef.current = {
    gameState,
    getClient,
    audio,
    emitBanterEvents,
    syncSnapshot,
    waitBeforeCpuTurn,
    getCpuTurnDelayMs,
  };

  useEffect(() => {
    const st = bgCpuRef.current.gameState;
    if (mode !== 'solo' || !st || st.phase === 'finished' || st.phase === 'game_over') {
      return;
    }
    const active = st.seats[st.turn];
    if (!active || active.kind !== 'cpu') return;
    let cancelled = false;
    const delay = fastBots
      ? 40
      : Math.min(500, Math.max(350, bgCpuRef.current.getCpuTurnDelayMs()));
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          if (!fastBots) {
            await Promise.race([
              bgCpuRef.current.waitBeforeCpuTurn(),
              new Promise<void>((resolve) => window.setTimeout(resolve, 1800)),
            ]);
          }
          if (cancelled) return;
          const rt = bgCpuRef.current;
          const live = rt.gameState;
          if (!live || live.phase === 'finished' || live.phase === 'game_over') return;
          const liveSeat = live.seats[live.turn];
          if (!liveSeat || liveSeat.kind !== 'cpu') return;
          const act = await rt
            .getClient()
            .computeBotAction(
              live,
              liveSeat.index,
              liveSeat.characterId ?? 'leo',
              liveSeat.difficulty ?? 'medium',
            );
          if (cancelled) return;
          const res = await rt.getClient().applyAction(live, liveSeat.index, act);
          if (cancelled) return;
          if (act.type === 'move') rt.audio.playCheckerSlide();
          rt.emitBanterEvents(res.state, res.events);
          await rt.syncSnapshot(res.state);
        } catch (err) {
          if (!cancelled) {
            console.error('[Backgammon CPU] failed to act:', err);
          }
        }
      })();
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    fastBots,
    gameState?.moveCount,
    gameState?.phase,
    gameState?.rollSeq,
    gameState?.seed,
    gameState?.turn,
    mode,
  ]);

  const cardRoom = useCardRoom<BackgammonSeatSnapshot>({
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
    if (activeSnap.rollSeq > prevRollSeqRef.current) {
      prevRollSeqRef.current = activeSnap.rollSeq;
      triggerRollAnim();
    }
    const prevTurn = prevOnlineTurnRef.current;
    prevOnlineTurnRef.current = activeSnap.turn;
    if (
      prevTurn !== null &&
      prevTurn !== activeSnap.viewerSeat &&
      activeSnap.turn === activeSnap.viewerSeat &&
      (activeSnap.phase === 'rolling' || activeSnap.phase === 'moving')
    ) {
      audio.playTurnPing();
    }
  }, [activeSnap, audio, isOnline, triggerRollAnim]);

  const sendAction = useCallback(
    async (action: BackgammonAction) => {
      if (isOnline) {
        cardRoom.sendAction(action);
      } else {
        await applySoloAction(action);
      }
    },
    [applySoloAction, cardRoom, isOnline],
  );

  const activeBanter = isOnline ? cardRoom.activeBanter : soloBanter;
  useEffect(() => {
    if (activeBanter && activeBanter.id !== lastEnqueuedBanterRef.current) {
      lastEnqueuedBanterRef.current = activeBanter.id;
      banterQueue.enqueue(activeBanter);
    }
  }, [activeBanter, banterQueue]);

  const howToPlay: HowToPlayContent = useMemo(
    () => ({
      title: 'Backgammon',
      summary: 'Move all 15 checkers into your home board and bear them off first.',
      activeHouseRules: [
        options.matchTarget === 1 ? 'Single Game' : `First to ${options.matchTarget} pts`,
        options.doublingCube ? 'Doubling Cube: On' : 'Doubling Cube: Off',
        options.showPipCount ? 'Pip Count: Shown' : 'Pip Count: Hidden',
      ],
      sections: [
        {
          heading: 'Movement & Hits',
          bullets: [
            'Doubles grant 4 moves of that die value.',
            'Landing on a single opponent checker sends it to the Bar. Checkers on the Bar must re-enter before any other move.',
            'If only one die can be played, you must play the higher die if possible.',
          ],
        },
        {
          heading: 'Bearing Off & Scoring',
          bullets: [
            'Bear off once all 15 checkers are in your home quadrant.',
            'Standard win = 1 pt · Gammon (opponent bears off 0) = 2 pts · Backgammon = 3 pts.',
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
          gameId: 'backgammon',
          seatCount: 2,
          options: {
            ...options,
            cpuSpeed: cardSettings.cpuSpeed,
            tieSpeedToBanter: cardSettings.tieSpeedToBanter,
            adultBanter: effectiveAdultBanter,
          },
        }),
      });
      if (!res.ok) throw new Error('Could not create online Backgammon room.');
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
      <div className="hs-bg-setup-screen">
        <BoardTableSetup
          testId="backgammon-setup"
          title="Backgammon"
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
              { id: 'white', label: 'Ivory (1st)' },
              { id: 'brown', label: 'Walnut (2nd)' },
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
              <span className="hs-ct-setup-label">Match Target</span>
              <div className="hs-ct-setup-pills">
                {([1, 3, 5] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={options.matchTarget === t}
                    onClick={() => updateRules({ matchTarget: t })}
                  >
                    {t === 1 ? 'Single Game' : `${t} pts`}
                  </button>
                ))}
              </div>
              <div className="hs-ct-setup-pills">
                <button
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={options.doublingCube}
                  onClick={() => updateRules({ doublingCube: !options.doublingCube })}
                >
                  Doubling Cube: {options.doublingCube ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={options.showPipCount}
                  onClick={() => updateRules({ showPipCount: !options.showPipCount })}
                >
                  Pip Count: {options.showPipCount ? 'On' : 'Off'}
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
      <div className="hs-bt-setup-screen" data-testid="backgammon-online-entry">
        <div className="hs-bt-setup-topbar">
          <button type="button" className="hs-bt-btn" onClick={() => setMode('setup')}>
            ← Play
          </button>
          <h2 className="hs-bt-setup-title">Backgammon Online</h2>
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
            {([1, 3, 5] as const).map((t) => (
              <button
                key={t}
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={options.matchTarget === t}
                onClick={() => updateRules({ matchTarget: t })}
              >
                {t === 1 ? 'Single' : `${t} pts`}
              </button>
            ))}
            <button
              type="button"
              className="hs-ct-pill-btn"
              aria-pressed={options.doublingCube}
              onClick={() => updateRules({ doublingCube: !options.doublingCube })}
            >
              Cube: {options.doublingCube ? 'On' : 'Off'}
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
          title="Backgammon"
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
          Setting up Backgammon board…
        </p>
      </div>
    );
  }

  const isPassAndPlay = mode === 'pass_and_play';
  const viewerSeat = activeSnap.viewerSeat;
  const oppSeatIdx = 1 - viewerSeat;
  const oppSeat = activeSnap.seats[oppSeatIdx] ?? activeSnap.seats[1]!;
  const isMyTurn = isPassAndPlay ? true : activeSnap.turn === viewerSeat;
  const legalSteps = isMyTurn && activeSnap.phase === 'moving' ? (activeSnap.legalSteps ?? []) : [];

  const legalSources = new Set(legalSteps.map((s) => s.from));
  const selectedSteps =
    selectedFrom !== null ? legalSteps.filter((s) => s.from === selectedFrom) : [];
  const destSet = new Set(selectedSteps.map((s) => s.to));
  const diceStates = buildDiceStates(activeSnap.dice, activeSnap.remainingDice, activeSnap.phase);

  const handlePointClick = (pointIdx: number) => {
    if (!isMyTurn || activeSnap.phase !== 'moving') return;
    if (selectedFrom !== null && destSet.has(pointIdx)) {
      const step = selectedSteps.find((s) => s.to === pointIdx);
      if (step) {
        void sendAction({ type: 'move', from: step.from, to: step.to, die: step.die });
        return;
      }
    }
    if (legalSources.has(pointIdx)) {
      const fromSteps = legalSteps.filter((s) => s.from === pointIdx);
      const uniqueDests = new Set(fromSteps.map((s) => s.to));
      // One-tap move when only one unambiguous destination exists for this checker.
      if (uniqueDests.size === 1 && fromSteps[0]) {
        void sendAction({
          type: 'move',
          from: fromSteps[0].from,
          to: fromSteps[0].to,
          die: fromSteps[0].die,
        });
        return;
      }
      setSelectedFrom((prev) => (prev === pointIdx ? null : pointIdx));
    } else {
      setSelectedFrom(null);
    }
  };

  const renderPoint = (idx: number, isTop: boolean, visualIndex: number) => {
    const pts = activeSnap.points ?? [];
    const val = pts[idx] ?? 0;
    const owner = val > 0 ? 0 : val < 0 ? 1 : -1;
    const count = Math.abs(val);
    const shown = Math.min(count, 5);
    const isSource = legalSources.has(idx);
    const isSelected = selectedFrom === idx;
    const isDest = destSet.has(idx);
    const interactive = isSource || isDest;

    return (
      <button
        key={idx}
        type="button"
        className={`hs-bg-point ${isTop ? 'hs-bg-point-top' : 'hs-bg-point-bot'}${isSelected ? ' hs-bg-point-selected' : ''}${isDest ? ' hs-bg-point-dest' : ''}${isSource && !isSelected ? ' hs-bg-point-source' : ''}`}
        disabled={!interactive}
        data-point={idx}
        data-legal-source={isSource ? 'true' : undefined}
        data-legal-dest={isDest ? 'true' : undefined}
        aria-label={`Point ${idx + 1}${count > 0 ? `, ${count} ${owner === 0 ? 'Ivory' : 'Terracotta'} checker${count === 1 ? '' : 's'}` : ', empty'}${isDest ? ', move here' : isSource ? ', movable' : ''}`}
        onClick={() => handlePointClick(idx)}
      >
        <span
          className={`hs-bg-tri ${visualIndex % 2 === 0 ? 'hs-bg-tri-a' : 'hs-bg-tri-b'}`}
          aria-hidden="true"
        />
        <span className="hs-bg-stack">
          {Array.from({ length: shown }, (_, i) => (
            <span
              key={i}
              className={`hs-bg-checker ${owner === 0 ? 'hs-bg-checker-0' : 'hs-bg-checker-1'}`}
            >
              {i === shown - 1 && count > 5 ? count : ''}
            </span>
          ))}
        </span>
      </button>
    );
  };

  const activeName = activeSnap.seats[activeSnap.turn]?.displayName ?? 'Player';
  const winnerName =
    activeSnap.winnerSeat >= 0
      ? (activeSnap.seats[activeSnap.winnerSeat]?.displayName ?? 'Player')
      : 'Player';
  const turnLabel =
    activeSnap.phase === 'finished'
      ? isPassAndPlay
        ? `${winnerName} Wins!`
        : activeSnap.winnerSeat === viewerSeat
          ? 'You Win!'
          : `${oppSeat.displayName} Wins`
      : activeSnap.phase === 'game_over'
        ? `Game ${activeSnap.gameNumber} Over`
        : activeSnap.phase === 'cube_response'
          ? isPassAndPlay
            ? `${activeName}: Double?`
            : isMyTurn
              ? 'Double Offered!'
              : 'Awaiting Double…'
          : isPassAndPlay
            ? activeSnap.phase === 'rolling'
              ? `${activeName} — Roll Dice`
              : `${activeName}'s Move`
            : isMyTurn
              ? 'Your Move'
              : `${oppSeat.displayName}'s Turn`;

  return (
    <BoardTableShell
      ariaLabel="Backgammon table"
      title="Backgammon"
      turnLabel={turnLabel}
      opponent={{
        seatIndex: oppSeat.index,
        kind: oppSeat.kind,
        displayName: oppSeat.displayName,
        characterId: oppSeat.characterId,
        difficulty: oppSeat.difficulty,
        isActiveTurn:
          (activeSnap.phase === 'rolling' || activeSnap.phase === 'moving') &&
          activeSnap.turn === oppSeat.index,
        scoreLabel: `${(activeSnap.matchScores ?? [0, 0])[oppSeatIdx] ?? 0}/${activeSnap.options.matchTarget}${activeSnap.options.showPipCount ? ` · ${(activeSnap.pipCounts ?? [0, 0])[oppSeatIdx] ?? 0}p` : ''}`,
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
      canUndo={activeSnap.canUndoStep}
      onUndo={() => void sendAction({ type: 'undo_step' })}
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
          <span className="hs-bt-pill">
            {(activeSnap.matchScores ?? [0, 0])[viewerSeat] ?? 0}/{activeSnap.options.matchTarget}
          </span>
          {activeSnap.options.showPipCount ? (
            <span className="hs-bt-pill">
              {(activeSnap.pipCounts ?? [0, 0])[viewerSeat] ?? 0} pips
            </span>
          ) : null}
        </>
      }
    >
      <div className="hs-bg-wrap">
        <div className="hs-bg-controls">
          <DiceTray dice={diceStates} rolling={rollingAnim} rollSeq={activeSnap.rollSeq}>
            {isMyTurn && activeSnap.phase === 'rolling' ? (
              <button
                type="button"
                className="hs-bt-btn hs-bt-btn-primary"
                onClick={() => void sendAction({ type: 'roll' })}
              >
                Roll Dice
              </button>
            ) : null}
            {activeSnap.canOfferDouble ? (
              <button
                type="button"
                className="hs-bt-btn"
                onClick={() => void sendAction({ type: 'offer_double' })}
              >
                Double ({activeSnap.cubeValue * 2}×)
              </button>
            ) : null}
            {isMyTurn && activeSnap.phase === 'cube_response' ? (
              <>
                <button
                  type="button"
                  className="hs-bt-btn hs-bt-btn-primary"
                  onClick={() => void sendAction({ type: 'accept_double' })}
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="hs-bt-btn"
                  onClick={() => void sendAction({ type: 'drop_double' })}
                >
                  Drop
                </button>
              </>
            ) : null}
            {activeSnap.canConfirmTurn ? (
              <button
                type="button"
                className="hs-bt-btn hs-bt-btn-primary"
                onClick={() => void sendAction({ type: 'confirm_turn' })}
              >
                Confirm Move
              </button>
            ) : null}
            {activeSnap.phase === 'game_over' ? (
              <button
                type="button"
                className="hs-bt-btn hs-bt-btn-primary"
                onClick={() => void sendAction({ type: 'next_game' })}
              >
                Next Game
              </button>
            ) : null}
          </DiceTray>
        </div>

        <div className="hs-bg-board-row">
          <div
            className="hs-bg-case"
            role="group"
            aria-label="Backgammon 24-point board"
            data-testid="backgammon-board"
          >
            {/* Left Half: 12..17 (top), 11..6 (bottom) */}
            <div className="hs-bg-half">
              <div className="hs-bg-quad">
                {TOP_LEFT_POINTS.map((p, i) => renderPoint(p, true, i))}
              </div>
              <div className="hs-bg-quad">
                {BOT_LEFT_POINTS.map((p, i) => renderPoint(p, false, i))}
              </div>
            </div>

            {/* Center Bar + Brass Hinges + Doubling Cube */}
            <div className="hs-bg-bar" aria-label="Bar">
              <span className="hs-bg-hinge hs-bg-hinge-top" aria-hidden="true" />
              <span className="hs-bg-hinge hs-bg-hinge-bot" aria-hidden="true" />
              <div className="hs-bg-bar-slot">
                {((activeSnap.bar ?? [0, 0])[oppSeatIdx] ?? 0) > 0 ? (
                  <span
                    className={`hs-bg-checker ${oppSeatIdx === 0 ? 'hs-bg-checker-0' : 'hs-bg-checker-1'}`}
                  >
                    {(activeSnap.bar ?? [0, 0])[oppSeatIdx]}
                  </span>
                ) : null}
              </div>

              {activeSnap.options.doublingCube ? (
                <span className="hs-bg-cube-badge" title="Doubling Cube">
                  {activeSnap.cubeValue}
                </span>
              ) : (
                <span aria-hidden="true" />
              )}

              <button
                type="button"
                className={`hs-bg-bar-slot${selectedFrom === -1 ? ' hs-bg-bar-slot-active' : ''}`}
                disabled={!legalSources.has(-1)}
                aria-label={`Your bar, ${(activeSnap.bar ?? [0, 0])[viewerSeat] ?? 0} checker${(activeSnap.bar ?? [0, 0])[viewerSeat] === 1 ? '' : 's'}`}
                onClick={() => handlePointClick(-1)}
              >
                {((activeSnap.bar ?? [0, 0])[viewerSeat] ?? 0) > 0 ? (
                  <span
                    className={`hs-bg-checker ${viewerSeat === 0 ? 'hs-bg-checker-0' : 'hs-bg-checker-1'}`}
                  >
                    {(activeSnap.bar ?? [0, 0])[viewerSeat]}
                  </span>
                ) : null}
              </button>
            </div>

            {/* Right Half: 18..23 (top), 5..0 (bottom) */}
            <div className="hs-bg-half">
              <div className="hs-bg-quad">
                {TOP_RIGHT_POINTS.map((p, i) => renderPoint(p, true, i))}
              </div>
              <div className="hs-bg-quad">
                {BOT_RIGHT_POINTS.map((p, i) => renderPoint(p, false, i))}
              </div>
            </div>

            {/* Integrated bear-off rail inside walnut case */}
            <div className="hs-bg-bearoff">
              <div
                className="hs-bg-tray"
                aria-label={`Opponent off: ${(activeSnap.borneOff ?? [0, 0])[oppSeatIdx] ?? 0}`}
              >
                <span>Off</span>
                <span>{(activeSnap.borneOff ?? [0, 0])[oppSeatIdx] ?? 0}</span>
              </div>
              <button
                type="button"
                className={`hs-bg-tray${destSet.has(24) ? ' hs-bg-tray-dest' : ''}`}
                disabled={!destSet.has(24)}
                onClick={() => handlePointClick(24)}
              >
                <span>Off</span> <span>{(activeSnap.borneOff ?? [0, 0])[viewerSeat] ?? 0}</span>
                <span className="hs-dt-sr-only">
                  {destSet.has(24) ? ' bear off tray, click to bear off' : ' bear off tray'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </BoardTableShell>
  );
}
