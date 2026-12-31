import {
  BoardTableSetup,
  CardTableLobby,
  DiceTray,
  HowToPlayDrawer,
  createOfflineBanter,
  getCardGamesSettings,
  getCharacterById,
  recordSoloCardMatch,
  resolveRandomOpponents,
  useCardRoom,
  useCardTableRuntime,
  type BanterMessage,
  type CharacterId,
  type CpuDifficulty,
  type HowToPlayContent,
  type PassAndPlayPlayerConfig,
  type TableSetupConfig,
} from '@hearthside/board-table';
import { EXPRESSION_FRAME_INDEX, SeatAnchoredBanter } from '@hearthside/card-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { parseFarkleLaunchMode } from '../metadata';
import {
  DEFAULT_FARKLE_OPTIONS,
  type FarkleAction,
  type FarkleGameState,
  type FarkleOptions,
  type FarkleSaveState,
  type FarkleSeat,
  type FarkleSeatSnapshot,
} from '../types';
import { createFarkleWasmClient, type FarkleWasmClient } from '../wasm/farkleWasmClient';
import './farkle.css';

export interface FarkleGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
}

const MINI_PIPS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  1: [[12, 12]],
  2: [
    [7, 7],
    [17, 17],
  ],
  3: [
    [7, 7],
    [12, 12],
    [17, 17],
  ],
  4: [
    [7, 7],
    [17, 7],
    [7, 17],
    [17, 17],
  ],
  5: [
    [7, 7],
    [17, 7],
    [12, 12],
    [7, 17],
    [17, 17],
  ],
  6: [
    [7, 6],
    [17, 6],
    [7, 12],
    [17, 12],
    [7, 18],
    [17, 18],
  ],
};

function MiniDieIcon({ value }: { readonly value: number }) {
  const pips = MINI_PIPS[Math.max(1, Math.min(6, Math.round(value || 1)))] ?? MINI_PIPS[1]!;
  return (
    <svg viewBox="0 0 24 24" className="hs-fk-mini-die" aria-hidden="true">
      <rect x="1.5" y="1.5" width="21" height="21" rx="5" className="hs-fk-mini-die-face" />
      {pips.map(([cx, cy], idx) => (
        <circle key={idx} cx={cx} cy={cy} r="2.2" className="hs-fk-mini-die-pip" />
      ))}
    </svg>
  );
}

const FARKLE_COMBOS: readonly (readonly [string, string])[] = [
  ['Single 1 / 5', '100 / 50'],
  ['Three 1s', '1,000'],
  ['Three 2–6', 'Face × 100'],
  ['4 of a Kind', '1,000'],
  ['5 of a Kind', '2,000'],
  ['6 of a Kind', '3,000'],
  ['1–6 Straight', '1,500'],
  ['Three Pairs', '1,500'],
  ['Two Triplets', '2,500'],
];

function makeSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] ?? Date.now();
  }
  return Date.now() >>> 0;
}

function isFastBots(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__)
  );
}

function buildHowToPlay(options: FarkleOptions): HowToPlayContent {
  return {
    title: 'Farkle',
    summary: `Roll 6 dice, lock scoring combos, and be first past ${options.targetScore.toLocaleString()} points!`,
    activeHouseRules: [
      `Target Score: ${options.targetScore.toLocaleString()}`,
      options.openingThreshold > 0
        ? `Opening Threshold: ${options.openingThreshold} pts`
        : 'Opening Threshold: None',
      options.finalRound ? 'Final Round: On' : 'Final Round: Off',
    ],
    sections: [
      {
        heading: 'Scoring Combinations',
        bullets: [
          'Single 1 = 100 · Single 5 = 50 · Three 1s = 1,000',
          'Three 2–6s = face × 100 · 4-Kind = 1,000 · 5-Kind = 2,000 · 6-Kind = 3,000',
          'Straight 1–6 = 1,500 · Three Pairs = 1,500 · Two Triplets = 2,500',
        ],
      },
      {
        heading: 'Hot Dice & Farkle',
        bullets: [
          'Lock at least one scoring die before rolling again or banking.',
          'Score all 6 dice for HOT DICE — keep your turn bank and roll all 6 fresh!',
          'Roll zero scoring dice and you FARKLE, losing unbanked points for that turn.',
        ],
      },
    ],
  };
}

export function FarkleGame({ services, initialMode }: FarkleGameProps) {
  const launch = useMemo(() => parseFarkleLaunchMode(initialMode), [initialMode]);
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

  const [options, setOptions] = useState<FarkleOptions>(DEFAULT_FARKLE_OPTIONS);
  const [screen, setScreen] = useState<
    'setup' | 'online_entry' | 'online_lobby' | 'online_playing' | 'play'
  >(() =>
    launch.roomCode && !isGuest
      ? 'online_lobby'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [onlineCode, setOnlineCode] = useState<string | null>(() => launch.roomCode ?? null);
  const [onlineSeatCount, setOnlineSeatCount] = useState(2);
  const [joinCode, setJoinCode] = useState('');
  const [localMode, setLocalMode] = useState<'solo' | 'pass_and_play'>(() =>
    launch.mode === 'pass_and_play' ? 'pass_and_play' : 'solo',
  );
  const [gameState, setGameState] = useState<FarkleGameState | null>(null);
  const [snapshot, setSnapshot] = useState<FarkleSeatSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [rollSeq, setRollSeq] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'info' | 'hot' | 'bust'>('info');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [howToOpen, setHowToOpen] = useState(false);
  const [quickRefOpen, setQuickRefOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);

  const clientRef = useRef<FarkleWasmClient | null>(null);
  const gameStateRef = useRef<FarkleGameState | null>(null);
  const mountedRef = useRef(true);
  const cpuInFlightRef = useRef(false);
  const matchRunIdRef = useRef(0);
  const startTimeRef = useRef<number>(Date.now());
  const banterSeqRef = useRef<number>(1);
  const recordedRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const prevOnlineMovesRef = useRef<number>(0);
  const lastOnlineBanterRef = useRef<string | null>(null);
  const prevFinalRoundRef = useRef<boolean>(false);
  const seatRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [banterAnchorEl, setBanterAnchorEl] = useState<HTMLElement | null>(null);

  gameStateRef.current = gameState;

  const cardRoom = useCardRoom<FarkleSeatSnapshot>({
    roomCode: onlineCode,
    enabled: Boolean(
      onlineCode && (screen === 'online_lobby' || screen === 'online_playing') && !isGuest,
    ),
  });

  useEffect(() => {
    if (
      screen === 'online_lobby' &&
      (cardRoom.room?.status === 'playing' || cardRoom.room?.status === 'finished')
    ) {
      setScreen('online_playing');
    }
  }, [cardRoom.room?.status, screen]);

  const showToast = useCallback((msg: string, tone: 'info' | 'hot' | 'bust' = 'info') => {
    setToast(msg);
    setToastTone(tone);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      matchRunIdRef.current += 1;
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  const ensureClient = useCallback((): FarkleWasmClient => {
    if (!clientRef.current) clientRef.current = createFarkleWasmClient();
    return clientRef.current;
  }, []);

  const persistSave = useCallback(
    async (mode: 'solo' | 'pass_and_play', state: FarkleGameState) => {
      try {
        const payload: FarkleSaveState = {
          mode,
          state,
          elapsedMs: Math.max(0, Date.now() - startTimeRef.current),
          savedAt: new Date().toISOString(),
        };
        await services.storage.saveGame({
          schemaVersion: 1,
          profileId: services.activeProfile.id,
          gameId: 'farkle',
          slot: mode,
          updatedAt: payload.savedAt,
          summary: {
            puzzleId: `farkle:${state.seed}`,
            completed: state.phase === 'finished',
            elapsedMs: payload.elapsedMs,
            filledCells: state.moveCount,
          },
          payload: JSON.stringify(payload),
        });
      } catch {
        // Offline storage best-effort.
      }
    },
    [services.activeProfile.id, services.storage],
  );

  useEffect(() => {
    if (launch.mode === 'online') return;
    let cancelled = false;
    void (async () => {
      try {
        const slot = launch.mode === 'pass_and_play' ? 'pass_and_play' : 'solo';
        const saved = await services.storage.loadSave<string>(slot);
        if (cancelled || !saved || typeof saved.payload !== 'string') return;
        const parsed = JSON.parse(saved.payload) as FarkleSaveState | null;
        if (!parsed || parsed.state.phase === 'finished') return;
        const snap = await ensureClient().snapshotForSeat(parsed.state, 0);
        if (cancelled) return;
        prevFinalRoundRef.current = parsed.state.finalRoundActive;
        setLocalMode(parsed.mode);
        setOptions(parsed.state.options);
        setGameState(parsed.state);
        setSnapshot(snap);
        startTimeRef.current = Date.now() - (parsed.elapsedMs ?? 0);
        setScreen('play');
      } catch {
        // Ignore stale saves.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ensureClient, launch.mode, services.storage]);

  const emitBanter = useCallback(
    (state: FarkleGameState, actorSeat: number, events: readonly string[]) => {
      if (localMode !== 'solo' || !cardSettings.cpuBanterEnabled || events.length === 0) return;
      const cpu =
        state.seats.find((s, i) => s.kind === 'cpu' && i === actorSeat) ??
        state.seats.find((s) => s.kind === 'cpu');
      if (!cpu?.characterId) return;
      const priority = [
        'farkle_hot_dice',
        'farkle_bust',
        'farkle_final_round',
        'farkle_big_bank',
        'farkle_greedy_roll',
        'win_round',
        'game_start',
      ];
      const ev = priority.find((p) => events.includes(p)) ?? events[0] ?? 'big_play';
      const msg: BanterMessage = createOfflineBanter(
        cpu.index,
        cpu.characterId,
        ev,
        banterSeqRef.current++,
        effectiveAdultBanter,
        'dice',
      );
      banterQueue.enqueue(msg);
    },
    [banterQueue, cardSettings.cpuBanterEnabled, effectiveAdultBanter, localMode],
  );

  const applyLocalResult = useCallback(
    (
      next: FarkleGameState,
      snap: FarkleSeatSnapshot,
      actorSeat: number,
      events: readonly string[],
      actionType: string,
    ) => {
      const prevFinal = prevFinalRoundRef.current;
      prevFinalRoundRef.current = next.finalRoundActive;
      const derivedEvents = [...events];
      if (
        actionType === 'roll' &&
        !next.farkled &&
        !next.hotDice &&
        next.turnBank >= 350 &&
        next.activeDice.length > 0 &&
        next.activeDice.length <= 3 &&
        !derivedEvents.includes('farkle_greedy_roll')
      ) {
        derivedEvents.push('farkle_greedy_roll');
      }
      if (
        !prevFinal &&
        next.finalRoundActive &&
        next.phase === 'playing' &&
        !derivedEvents.includes('farkle_final_round')
      ) {
        derivedEvents.push('farkle_final_round');
      }

      setGameState(next);
      setSnapshot(snap);
      if (actionType === 'roll') {
        setRollSeq((s) => s + 1);
        if (!isFastBots()) {
          setRolling(true);
          window.setTimeout(() => setRolling(false), 360);
        }
        if (next.farkled) {
          audio.playFarkleBust();
          showToast(next.lastBanner || 'FARKLE!', 'bust');
        } else if (next.hotDice) {
          audio.playYachtFanfare();
          showToast('HOT DICE! All 6 dice live!', 'hot');
        } else if (next.lastBanner) {
          showToast(next.lastBanner, 'info');
        }
      } else if (actionType === 'bank') {
        audio.playScoreBank();
        if (next.lastBanner) showToast(next.lastBanner, 'info');
      }
      emitBanter(next, actorSeat, derivedEvents);
      void persistSave(localMode, next);

      if (
        next.phase === 'finished' &&
        localMode === 'solo' &&
        recordedRef.current !== String(next.seed)
      ) {
        recordedRef.current = String(next.seed);
        recordSoloCardMatch(services, {
          matchId: `farkle:${next.seed}`,
          gameId: 'farkle',
          won: !next.isTie && next.winnerSeat === 0,
          tied: next.isTie && (next.winnerSeats?.includes(0) ?? false),
          highlights: {
            bestTurnBank: next.bestTurnBank[0] ?? 0,
            hotDice: next.hotDiceCount[0] ?? 0,
          },
        });
      }
    },
    [audio, emitBanter, localMode, persistSave, services, showToast],
  );

  const handleStartSolo = useCallback(
    async (config: TableSetupConfig) => {
      setBusy(true);
      setErrorMsg(null);
      try {
        const seed = makeSeed();
        const picked = resolveRandomOpponents(config.opponents, config.opponentCount);
        const seats: FarkleSeat[] = [
          {
            index: 0,
            kind: 'human',
            userId: services.activeProfile.id,
            displayName: services.activeProfile.name || 'You',
          },
          ...picked.map((cid, idx) => ({
            index: idx + 1,
            kind: 'cpu' as const,
            displayName: getCharacterById(cid)?.name ?? `CPU ${idx + 1}`,
            characterId: cid,
            difficulty: config.difficulty,
          })),
        ];
        const res = await ensureClient().newGame(seed, seats, options);
        const snap = await ensureClient().snapshotForSeat(res.state, 0);
        recordedRef.current = null;
        matchRunIdRef.current += 1;
        cpuInFlightRef.current = false;
        prevFinalRoundRef.current = res.state.finalRoundActive;
        startTimeRef.current = Date.now();
        setLocalMode('solo');
        setGameState(res.state);
        setSnapshot(snap);
        setRollSeq(0);
        setToast(null);
        setScreen('play');
        void persistSave('solo', res.state);
        emitBanter(res.state, 1, res.events);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Farkle.');
      } finally {
        setBusy(false);
      }
    },
    [
      emitBanter,
      ensureClient,
      options,
      persistSave,
      services.activeProfile.id,
      services.activeProfile.name,
    ],
  );

  const handleStartPassAndPlay = useCallback(
    async (players: readonly PassAndPlayPlayerConfig[]) => {
      setBusy(true);
      setErrorMsg(null);
      try {
        const seed = makeSeed();
        const seats: FarkleSeat[] = players.map((p, idx) => ({
          index: idx,
          kind: 'human',
          displayName: p.name,
        }));
        const res = await ensureClient().newGame(seed, seats, options);
        const snap = await ensureClient().snapshotForSeat(res.state, 0);
        recordedRef.current = null;
        matchRunIdRef.current += 1;
        cpuInFlightRef.current = false;
        prevFinalRoundRef.current = res.state.finalRoundActive;
        startTimeRef.current = Date.now();
        setLocalMode('pass_and_play');
        setGameState(res.state);
        setSnapshot(snap);
        setRollSeq(0);
        setToast(`${seats[0]?.displayName ?? 'Player 1'} — Roll 6 Dice!`);
        setScreen('play');
        void persistSave('pass_and_play', res.state);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Pass & Play.');
      } finally {
        setBusy(false);
      }
    },
    [ensureClient, options, persistSave],
  );

  const sendLocalAction = useCallback(
    async (action: FarkleAction) => {
      const live = gameStateRef.current;
      if (!live || live.phase !== 'playing' || busy) return;
      const seat = live.seats[live.turn];
      if (!seat || seat.kind !== 'human') return;
      setBusy(true);
      setErrorMsg(null);
      if (action.type === 'roll') audio.playDiceRoll();
      if (action.type === 'toggle_select') audio.playDiceHold();
      try {
        const res = await ensureClient().applyAction(live, live.turn, action);
        const snap = await ensureClient().snapshotForSeat(res.state, live.turn);
        applyLocalResult(res.state, snap, live.turn, res.events, action.type);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
      } finally {
        setBusy(false);
      }
    },
    [applyLocalResult, audio, busy, ensureClient],
  );

  const fastBots = isFastBots();
  const cpuRef = useRef({
    gameState,
    ensureClient,
    getCpuTurnDelayMs,
    waitBeforeCpuTurn,
    applyLocalResult,
    audio,
  });
  cpuRef.current = {
    gameState,
    ensureClient,
    getCpuTurnDelayMs,
    waitBeforeCpuTurn,
    applyLocalResult,
    audio,
  };

  useEffect(() => {
    const st = cpuRef.current.gameState;
    if (screen !== 'play' || localMode !== 'solo' || !st || st.phase !== 'playing') return;
    if (cpuInFlightRef.current) return;
    const seat = st.seats[st.turn];
    if (!seat || seat.kind !== 'cpu') return;
    const delay = fastBots ? 45 : Math.min(620, Math.max(260, cpuRef.current.getCpuTurnDelayMs()));
    const tid = window.setTimeout(() => {
      void (async () => {
        if (!mountedRef.current || cpuInFlightRef.current) return;
        const runId = matchRunIdRef.current;
        cpuInFlightRef.current = true;
        setBusy(true);
        try {
          if (!fastBots) {
            await Promise.race([
              cpuRef.current.waitBeforeCpuTurn(),
              new Promise<void>((r) => window.setTimeout(r, 1200)),
            ]);
          }
          if (!mountedRef.current || matchRunIdRef.current !== runId) return;
          const live = gameStateRef.current;
          if (!live || live.phase !== 'playing') return;
          const s = live.seats[live.turn];
          if (!s || s.kind !== 'cpu') return;
          const rt = cpuRef.current;
          const act = await rt
            .ensureClient()
            .computeBotAction(
              live,
              live.turn,
              (s.characterId ?? 'captain_sal') as CharacterId,
              (s.difficulty ?? 'medium') as CpuDifficulty,
            );
          if (!mountedRef.current || matchRunIdRef.current !== runId) return;
          if (act.type === 'roll') rt.audio.playDiceRoll();
          const res = await rt.ensureClient().applyAction(live, live.turn, act);
          if (!mountedRef.current || matchRunIdRef.current !== runId) return;
          const snap = await rt.ensureClient().snapshotForSeat(res.state, 0);
          if (!mountedRef.current || matchRunIdRef.current !== runId) return;
          cpuInFlightRef.current = false;
          setBusy(false);
          rt.applyLocalResult(res.state, snap, live.turn, res.events, act.type);
        } catch (err) {
          if (mountedRef.current && matchRunIdRef.current === runId) {
            setErrorMsg(err instanceof Error ? err.message : 'CPU error.');
          }
        } finally {
          cpuInFlightRef.current = false;
          if (mountedRef.current) setBusy(false);
        }
      })();
    }, delay);
    return () => {
      window.clearTimeout(tid);
    };
  }, [
    fastBots,
    gameState?.moveCount,
    gameState?.selectedMask,
    gameState?.turnBank,
    gameState?.phase,
    gameState?.turn,
    localMode,
    screen,
  ]);

  useEffect(() => {
    if (screen !== 'online_playing') return;
    const ds = cardRoom.room?.driverState;
    if (ds && ds.moveCount !== prevOnlineMovesRef.current) {
      prevOnlineMovesRef.current = ds.moveCount;
      setRollSeq((s) => s + 1);
      if (ds.farkled) showToast(ds.lastBanner || 'FARKLE!', 'bust');
      else if (ds.hotDice) showToast('HOT DICE!', 'hot');
      else if (ds.lastBanner) showToast(ds.lastBanner, 'info');
    }
    if (cardRoom.activeBanter && cardRoom.activeBanter.id !== lastOnlineBanterRef.current) {
      lastOnlineBanterRef.current = cardRoom.activeBanter.id;
      banterQueue.enqueue(cardRoom.activeBanter);
    }
  }, [banterQueue, cardRoom.activeBanter, cardRoom.room?.driverState, screen, showToast]);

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
          gameId: 'farkle',
          seatCount: onlineSeatCount,
          options: {
            ...options,
            cpuSpeed: cardSettings.cpuSpeed,
            tieSpeedToBanter: cardSettings.tieSpeedToBanter,
            adultBanter: effectiveAdultBanter,
          },
        }),
      });
      if (!res.ok) throw new Error('Could not create online Farkle room.');
      const data = (await res.json()) as { room: { code: string } };
      setOnlineCode(data.room.code);
      setScreen('online_lobby');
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

  const currentBanter = banterQueue.activeBanter;
  const banterSeatIndex = currentBanter?.seatIndex ?? null;
  const banterId = currentBanter?.id ?? null;

  useLayoutEffect(() => {
    if (banterSeatIndex === null) {
      setBanterAnchorEl(null);
      return;
    }
    setBanterAnchorEl(seatRefs.current[banterSeatIndex] ?? null);
  }, [banterId, banterSeatIndex, screen, gameState?.seats.length]);

  const howToContent = useMemo(
    () => buildHowToPlay(snapshot?.options ?? options),
    [options, snapshot?.options],
  );

  const rulesSlot = (
    <div className="hs-fk-rules">
      <div className="hs-fk-pill-row">
        <button
          type="button"
          className={`hs-bt-btn${options.targetScore === 5000 ? ' hs-bt-btn-primary' : ''}`}
          aria-pressed={options.targetScore === 5000}
          onClick={() => setOptions((p) => ({ ...p, targetScore: 5000 }))}
        >
          5,000 (Quick)
        </button>
        <button
          type="button"
          className={`hs-bt-btn${options.targetScore === 10000 ? ' hs-bt-btn-primary' : ''}`}
          aria-pressed={options.targetScore === 10000}
          onClick={() => setOptions((p) => ({ ...p, targetScore: 10000 }))}
        >
          10,000 (Classic)
        </button>
      </div>
      <div className="hs-fk-pill-row">
        <button
          type="button"
          className={`hs-bt-btn${options.openingThreshold === 0 ? ' hs-bt-btn-primary' : ''}`}
          aria-pressed={options.openingThreshold === 0}
          onClick={() =>
            setOptions((p) => ({ ...p, openingThreshold: p.openingThreshold === 0 ? 500 : 0 }))
          }
        >
          Opening: {options.openingThreshold === 0 ? 'None' : '500 pts'}
        </button>
        <button
          type="button"
          className={`hs-bt-btn${options.finalRound ? ' hs-bt-btn-primary' : ''}`}
          aria-pressed={options.finalRound}
          onClick={() => setOptions((p) => ({ ...p, finalRound: !p.finalRound }))}
        >
          Final Round: {options.finalRound ? 'On' : 'Off'}
        </button>
      </div>
    </div>
  );

  if (screen === 'online_entry' && !isGuest) {
    return (
      <div className="hs-bt-setup-screen hs-bt-setup-screen-wide" data-testid="farkle-online-entry">
        <div className="hs-bt-setup-topbar">
          <button type="button" className="hs-bt-btn" onClick={() => setScreen('setup')}>
            ← Play
          </button>
          <h2 className="hs-bt-setup-title">Farkle Online</h2>
          <span />
        </div>
        {errorMsg ? (
          <p className="hs-bt-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
        <div className="hs-bt-online-bar-col">
          <strong className="hs-bt-online-label">Host a 2–4 Player Table</strong>
          <div className="hs-fk-pill-row">
            {[2, 3, 4].map((n) => (
              <button
                key={n}
                type="button"
                className={`hs-bt-btn${onlineSeatCount === n ? ' hs-bt-btn-primary' : ''}`}
                aria-pressed={onlineSeatCount === n}
                onClick={() => setOnlineSeatCount(n)}
              >
                {n} Players
              </button>
            ))}
          </div>
          {rulesSlot}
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
          <strong className="hs-bt-online-label">Join with Room Code</strong>
          <div className="hs-fk-pill-row">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="K7M4P2"
              aria-label="Room code"
              maxLength={8}
              className="hs-bt-pnp-input"
              style={{ maxWidth: '180px' }}
            />
            <button
              type="button"
              className="hs-bt-btn hs-bt-btn-primary"
              disabled={joinCode.replace(/[^A-Za-z0-9]/g, '').length !== 6}
              onClick={() => {
                setOnlineCode(joinCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase());
                setScreen('online_lobby');
              }}
            >
              Join Table
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'online_lobby') {
    return (
      <div className="hs-bt-setup-screen hs-bt-setup-screen-wide">
        <CardTableLobby
          title="Farkle"
          room={cardRoom.room}
          connectionStatus={cardRoom.connectionStatus}
          isGuest={isGuest}
          onConfigureCpu={cardRoom.configureCpu}
          onSwapSeat={(target) => cardRoom.swapSeat(target)}
          onStart={cardRoom.startGame}
          onLeave={() => {
            cardRoom.leave();
            setOnlineCode(null);
            setScreen('setup');
          }}
          onPlaySolo={() => setScreen('setup')}
        />
      </div>
    );
  }

  if (screen === 'setup' || (screen === 'play' && !snapshot)) {
    return (
      <BoardTableSetup
        testId="farkle-setup"
        title="Farkle"
        defaultDifficulty="medium"
        initialOpponents={['captain_sal', 'pip', 'barnaby']}
        minOpponents={1}
        maxOpponents={3}
        defaultOpponentCount={1}
        initialMode={launch.mode === 'pass_and_play' ? 'pass_and_play' : 'solo'}
        savedMatch={
          gameState && snapshot && gameState.phase !== 'finished'
            ? {
                modeLabel: localMode === 'pass_and_play' ? 'Pass & Play' : 'Solo vs. CPU',
                progressLabel: `Turn ${gameState.moveCount} · ${gameState.scores.join('–')}`,
                onResume: () => {
                  matchRunIdRef.current += 1;
                  cpuInFlightRef.current = false;
                  setScreen('play');
                },
                onDiscard: () => {
                  matchRunIdRef.current += 1;
                  cpuInFlightRef.current = false;
                  setGameState(null);
                  setSnapshot(null);
                  void services.storage.deleteSave(localMode).catch(() => {});
                },
              }
            : null
        }
        passAndPlay={{
          minPlayers: 2,
          maxPlayers: 4,
          defaultPlayerCount: 2,
          defaultFirstPlayerName: services.activeProfile.name || 'Player 1',
          confirmLabel: 'Start Game',
          onStartPassAndPlay: (players) => void handleStartPassAndPlay(players),
        }}
        rulesSlot={rulesSlot}
        howToPlay={howToContent}
        errorMsg={errorMsg}
        busy={busy}
        isGuest={isGuest}
        confirmLabel="Start Game"
        onResetDefaults={() => setOptions(DEFAULT_FARKLE_OPTIONS)}
        onExit={() => services.onExitToLibrary()}
        onStartSolo={(cfg) => void handleStartSolo(cfg)}
        onOpenOnline={() => {
          setErrorMsg(null);
          setScreen('online_entry');
        }}
      />
    );
  }

  const isOnline = screen === 'online_playing';
  const activeSnap = isOnline ? (cardRoom.room?.driverState ?? null) : snapshot;
  if (!activeSnap) {
    return (
      <div className="hs-bt-setup-screen">
        <p className="hs-bt-notice" role="status">
          Loading Farkle…
        </p>
      </div>
    );
  }

  const viewerSeat = isOnline ? (cardRoom.room?.viewerSeat ?? 0) : activeSnap.turn;
  const activeSeatObj = activeSnap.seats[activeSnap.turn];
  const isHumanTurn = isOnline
    ? activeSnap.phase === 'playing' && activeSnap.turn === viewerSeat
    : activeSnap.phase === 'playing' && activeSeatObj?.kind === 'human' && !busy;
  const activeName = activeSeatObj?.displayName ?? `Player ${activeSnap.turn + 1}`;
  const selectedCount = (activeSnap.selectedMask ?? []).filter(Boolean).length;
  const nextRollCount =
    (activeSnap.activeDice?.length ?? 0) === 0
      ? 6
      : (activeSnap.activeDice?.length ?? 0) - selectedCount === 0
        ? 6
        : (activeSnap.activeDice?.length ?? 0) - selectedCount;
  const bankPreview = (activeSnap.turnBank ?? 0) + (activeSnap.selectedScore ?? 0);
  const canRoll = isHumanTurn && activeSnap.canRoll;
  const canBank = isHumanTurn && activeSnap.canBank;
  const activeBanter = banterQueue.activeBanter;
  const showBanter = Boolean(
    (isOnline || localMode === 'solo') &&
    cardSettings.cpuBanterEnabled &&
    captionsEnabled &&
    activeBanter,
  );
  const winnerNames = (activeSnap.winnerSeats ?? [])
    .map((idx) => activeSnap.seats[idx]?.displayName ?? `Player ${idx + 1}`)
    .join(' & ');

  const displayDice =
    (activeSnap.activeDice?.length ?? 0) > 0
      ? activeSnap.activeDice.map((val, idx) => ({
          value: val,
          selected: Boolean(activeSnap.selectedMask[idx]),
          selectable: Boolean(activeSnap.eligibleMask[idx]),
          disabled: !isHumanTurn,
        }))
      : Array.from({ length: 6 }, () => ({ value: 0, disabled: true }));

  return (
    <section className="hs-fk-shell" aria-label="Farkle table">
      <header className="hs-fk-header">
        <div className="hs-fk-header-left">
          <button
            type="button"
            className="hs-bt-btn"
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
          <button
            type="button"
            className="hs-bt-btn hs-fk-hdr-btn"
            aria-label="Table setup"
            title="Table setup"
            onClick={() => {
              if (isOnline) {
                cardRoom.leave();
                setOnlineCode(null);
              }
              setScreen('setup');
            }}
          >
            Setup
          </button>
          <h1 className="hs-fk-title">Farkle</h1>
        </div>
        <div className="hs-fk-header-right">
          <span
            className="hs-bt-pill hs-bt-pill-accent hs-fk-turn-pill"
            data-testid="farkle-turn-pill"
          >
            {activeSnap.phase === 'finished'
              ? activeSnap.isTie
                ? 'Tie!'
                : `${winnerNames} Wins!`
              : activeSnap.finalRoundActive
                ? `Final · ${activeName}`
                : `${activeName}'s Turn`}
          </span>
          <button
            type="button"
            className="hs-bt-btn hs-fk-hdr-btn"
            title="Scoring guide"
            aria-expanded={quickRefOpen}
            onClick={() => setQuickRefOpen((v) => !v)}
          >
            Pts
          </button>
          <button
            type="button"
            className="hs-bt-btn hs-fk-hdr-btn"
            aria-label="How to play"
            onClick={() => setHowToOpen(true)}
          >
            ?
          </button>
          <div className="hs-bt-audio-wrap">
            <button
              type="button"
              className="hs-bt-btn hs-fk-hdr-btn"
              aria-label="Audio settings"
              aria-expanded={audioOpen}
              onClick={() => setAudioOpen((v) => !v)}
            >
              <span className="hs-fk-audio-label">Audio</span>
              <span className="hs-fk-audio-icon" aria-hidden="true">
                ♪
              </span>
            </button>
            {audioOpen ? (
              <div className="hs-bt-audio-popover" role="dialog" aria-label="Table audio">
                <div className="hs-bt-audio-row">
                  <span>Sound FX</span>
                  <button
                    type="button"
                    className="hs-bt-btn"
                    aria-pressed={audioControls.sfxEnabled}
                    onClick={audioControls.onToggleSfx}
                  >
                    {audioControls.sfxEnabled ? 'On' : 'Off'}
                  </button>
                </div>
                <div className="hs-bt-audio-row">
                  <span>Music</span>
                  <button
                    type="button"
                    className="hs-bt-btn"
                    aria-pressed={audioControls.musicEnabled}
                    onClick={audioControls.onToggleMusic}
                  >
                    {audioControls.musicEnabled ? 'On' : 'Off'}
                  </button>
                </div>
                {audioControls.onToggleVoice ? (
                  <div className="hs-bt-audio-row">
                    <span>Voices</span>
                    <button
                      type="button"
                      className="hs-bt-btn"
                      aria-pressed={Boolean(audioControls.voiceEnabled)}
                      onClick={audioControls.onToggleVoice}
                    >
                      {audioControls.voiceEnabled ? 'On' : 'Off'}
                    </button>
                  </div>
                ) : null}
                {audioControls.onToggleCaptions ? (
                  <div className="hs-bt-audio-row">
                    <span>Captions</span>
                    <button
                      type="button"
                      className="hs-bt-btn"
                      aria-pressed={Boolean(audioControls.captionsEnabled)}
                      onClick={audioControls.onToggleCaptions}
                    >
                      {audioControls.captionsEnabled ? 'On' : 'Off'}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="hs-fk-scoreboard" role="list" aria-label="Scores">
        {activeSnap.seats.map((seat, idx) => {
          const active = activeSnap.phase === 'playing' && activeSnap.turn === idx;
          const score = activeSnap.scores[idx] ?? 0;
          const pct = Math.min(
            100,
            Math.round((score / Math.max(1, activeSnap.options.targetScore)) * 100),
          );
          const cpuMeta =
            seat.kind === 'cpu' && seat.characterId ? getCharacterById(seat.characterId) : null;
          const expression =
            showBanter && activeBanter?.seatIndex === idx
              ? activeBanter.expression
              : active
                ? 'thinking'
                : 'idle';
          const frameIndex = EXPRESSION_FRAME_INDEX[expression];
          const diffLabel =
            seat.kind === 'cpu' && seat.difficulty
              ? `${seat.difficulty[0]!.toUpperCase()}${seat.difficulty.slice(1)}`
              : null;
          return (
            <div
              key={idx}
              role="listitem"
              data-seat-index={idx}
              ref={(el) => {
                seatRefs.current[idx] = el;
              }}
              className={`hs-fk-score-card${active ? ' hs-fk-score-active' : ''}`}
              data-testid={`farkle-seat-${idx}`}
            >
              {cpuMeta ? (
                <div className="hs-fk-avatar">
                  <div
                    className="hs-fk-avatar-sprite"
                    role="img"
                    aria-label={`${seat.displayName} (${expression})`}
                    data-character-id={cpuMeta.id}
                    data-expression={expression}
                    data-speaking={banterQueue.speakingSeatIndex === idx ? 'true' : undefined}
                    style={{
                      backgroundImage: `url(${cpuMeta.spriteUrl})`,
                      backgroundPosition: `${frameIndex * 25}% 8%`,
                    }}
                  />
                </div>
              ) : null}
              <div className="hs-fk-score-body">
                <div className="hs-fk-score-top">
                  <div className="hs-fk-score-title-row">
                    <span className="hs-fk-score-name">{seat.displayName}</span>
                    {diffLabel ? <span className="hs-fk-diff-tag">{diffLabel}</span> : null}
                  </div>
                  <span className="hs-fk-score-val">{score.toLocaleString()}</span>
                </div>
                <div className="hs-fk-progress-track" aria-hidden="true">
                  <div className="hs-fk-progress-fill" style={{ width: `${pct}%` }} />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="hs-fk-stage">
        {toast ? (
          <p
            className={`hs-fk-toast hs-fk-toast-${toastTone}`}
            role="status"
            data-testid="farkle-toast"
          >
            {toast}
          </p>
        ) : null}

        {quickRefOpen ? (
          <div className="hs-fk-quick-ref" role="dialog" aria-label="Quick scoring reference">
            <strong>Scoring</strong>
            {FARKLE_COMBOS.map(([label, pts]) => (
              <span key={label}>
                {label}: {pts}
              </span>
            ))}
          </div>
        ) : null}

        {showBanter && activeBanter ? (
          <SeatAnchoredBanter
            anchorEl={banterAnchorEl}
            message={activeBanter}
            enabled={Boolean((isOnline || localMode === 'solo') && cardSettings.cpuBanterEnabled)}
            captionsEnabled={captionsEnabled}
            isVoicePlaying={banterQueue.isVoicePlaying}
            preferredSide="below"
            testId="farkle-banter"
            onDismiss={() => banterQueue.dismiss(activeBanter.id)}
          />
        ) : null}

        <div className="hs-fk-play-grid">
          <div className="hs-fk-mat">
            <div className="hs-fk-bank-strip" aria-label="Turn bank">
              <div className="hs-fk-bank-stat">
                <span className="hs-fk-bank-label">Turn Bank</span>
                <strong className="hs-fk-bank-val" data-testid="farkle-turn-bank">
                  {bankPreview.toLocaleString()}
                </strong>
              </div>
              <div className="hs-fk-bank-stat">
                <span className="hs-fk-bank-label">Locked</span>
                <div className="hs-fk-locked-dice" aria-label="Locked dice this turn">
                  {(activeSnap.lockedDice?.length ?? 0) > 0 ? (
                    activeSnap.lockedDice.map((val, dIdx) => (
                      <MiniDieIcon key={`${dIdx}-${val}`} value={val} />
                    ))
                  ) : (
                    <span className="hs-fk-locked-empty">—</span>
                  )}
                </div>
              </div>
              <div className="hs-fk-bank-stat">
                <span className="hs-fk-bank-label">Goal</span>
                <strong className="hs-fk-bank-goal">
                  {activeSnap.options.targetScore.toLocaleString()}
                </strong>
              </div>
            </div>

            <DiceTray
              variant="tabletop"
              interactive
              rolling={rolling}
              rollSeq={rollSeq}
              dice={displayDice}
              onToggleDie={(idx) => {
                if (!isHumanTurn || (activeSnap.activeDice?.length ?? 0) === 0) return;
                if (isOnline) {
                  audio.playDiceHold();
                  cardRoom.sendAction({ type: 'toggle_select', dieIndex: idx });
                } else {
                  void sendLocalAction({ type: 'toggle_select', dieIndex: idx });
                }
              }}
            />

            <div className="hs-fk-actions">
              <button
                type="button"
                className="hs-bt-btn hs-bt-btn-primary hs-fk-action-btn"
                disabled={!canRoll}
                data-testid="farkle-roll-btn"
                onClick={() => {
                  if (isOnline) {
                    audio.playDiceRoll();
                    cardRoom.sendAction({ type: 'roll' });
                  } else {
                    void sendLocalAction({ type: 'roll' });
                  }
                }}
              >
                {(activeSnap.activeDice?.length ?? 0) === 0
                  ? 'Roll 6 Dice'
                  : nextRollCount === 6
                    ? 'Hot Dice! Roll 6'
                    : `Roll Remaining (${nextRollCount})`}
              </button>

              <button
                type="button"
                className="hs-bt-btn hs-fk-action-btn hs-fk-bank-btn"
                disabled={!canBank}
                data-testid="farkle-bank-btn"
                onClick={() => {
                  if (isOnline) {
                    audio.playScoreBank();
                    cardRoom.sendAction({ type: 'bank' });
                  } else {
                    void sendLocalAction({ type: 'bank' });
                  }
                }}
              >
                {bankPreview > 0 ? `Bank +${bankPreview.toLocaleString()}` : 'Bank'}
              </button>
            </div>

            <p className="hs-fk-bank-hint" role="status" data-testid="farkle-bank-hint">
              {!isHumanTurn
                ? `${activeName} is rolling…`
                : (activeSnap.activeDice?.length ?? 0) === 0
                  ? 'Roll dice to start your turn.'
                  : !activeSnap.selectionValid
                    ? 'Select scoring dice to roll or bank.'
                    : !canBank &&
                        (activeSnap.scores[activeSnap.turn] ?? 0) === 0 &&
                        activeSnap.options.openingThreshold > 0
                      ? `Need ${activeSnap.options.openingThreshold} pts to open.`
                      : 'Roll remaining dice or bank your points!'}
            </p>

            {errorMsg ? (
              <p className="hs-bt-error" role="alert">
                {errorMsg}
              </p>
            ) : null}
          </div>

          <aside className="hs-fk-combo-rail" aria-label="Scoring combinations">
            <h2 className="hs-fk-combo-title">Scoring Combos</h2>
            <ul className="hs-fk-combo-list">
              {FARKLE_COMBOS.map(([label, pts]) => (
                <li key={label} className="hs-fk-combo-row">
                  <span>{label}</span>
                  <strong>{pts}</strong>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      </div>

      {activeSnap.phase === 'finished' ? (
        <div
          className="hs-fk-victory-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Farkle finished"
        >
          <div className="hs-fk-victory-card">
            <h2 className="hs-fk-victory-title">
              {activeSnap.isTie ? `Tie: ${winnerNames}` : `${winnerNames} Wins!`}
            </h2>
            <p className="hs-fk-victory-sub">
              {activeSnap.seats
                .map((s, i) => `${s.displayName}: ${(activeSnap.scores[i] ?? 0).toLocaleString()}`)
                .join(' · ')}
            </p>
            <div className="hs-fk-pill-row">
              <button
                type="button"
                className="hs-bt-btn hs-bt-btn-primary"
                onClick={() => {
                  if (isOnline) cardRoom.rematch();
                  else if (localMode === 'pass_and_play') {
                    void handleStartPassAndPlay(
                      activeSnap.seats.map((s, i) => ({ name: s.displayName, pawnId: `p-${i}` })),
                    );
                  } else {
                    const cpus = activeSnap.seats.slice(1);
                    void handleStartSolo({
                      opponentCount: Math.max(1, cpus.length),
                      difficulty: cpus[0]?.difficulty ?? 'medium',
                      opponents: cpus.map((s) => s.characterId ?? 'random'),
                    });
                  }
                }}
              >
                Play Again
              </button>
              <button
                type="button"
                className="hs-bt-btn"
                onClick={() => {
                  if (isOnline) {
                    cardRoom.leave();
                    setOnlineCode(null);
                  }
                  setScreen('setup');
                }}
              >
                Setup
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <HowToPlayDrawer
        open={howToOpen}
        content={howToContent}
        onClose={() => setHowToOpen(false)}
      />
    </section>
  );
}
