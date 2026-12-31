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
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { parseYachtLaunchMode } from '../metadata';
import {
  DEFAULT_YACHT_OPTIONS,
  YACHT_CATEGORIES,
  type YachtCategory,
  type YachtCategoryMeta,
  type YachtGameState,
  type YachtOptions,
  type YachtSaveState,
  type YachtSeat,
  type YachtSeatSnapshot,
} from '../types';
import { createYachtWasmClient, type YachtWasmClient } from '../wasm/yachtWasmClient';
import './yacht.css';

export interface YachtGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
}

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

const UPPER_CATS = YACHT_CATEGORIES.filter((c) => c.section === 'upper');
const LOWER_CATS = YACHT_CATEGORIES.filter((c) => c.section === 'lower');

const DIE_PIPS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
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

const UPPER_DIE_VALUE: Readonly<Partial<Record<YachtCategory, number>>> = {
  ones: 1,
  twos: 2,
  threes: 3,
  fours: 4,
  fives: 5,
  sixes: 6,
};

const SCOREPAD_COPY: Readonly<
  Record<YachtCategory, { readonly name: string; readonly short: string; readonly cue: string }>
> = {
  ones: { name: 'Aces', short: 'Aces', cue: 'Add only 1s' },
  twos: { name: 'Twos', short: 'Twos', cue: 'Add only 2s' },
  threes: { name: 'Threes', short: 'Threes', cue: 'Add only 3s' },
  fours: { name: 'Fours', short: 'Fours', cue: 'Add only 4s' },
  fives: { name: 'Fives', short: 'Fives', cue: 'Add only 5s' },
  sixes: { name: 'Sixes', short: 'Sixes', cue: 'Add only 6s' },
  three_of_a_kind: { name: '3 of a Kind', short: '3 of a Kind', cue: 'Total of all dice' },
  four_of_a_kind: { name: '4 of a Kind', short: '4 of a Kind', cue: 'Total of all dice' },
  full_house: { name: 'Full House', short: 'Full House', cue: 'Score 25' },
  small_straight: { name: 'Sm. Straight', short: 'Sm. Straight', cue: 'Seq. of 4 · 30' },
  large_straight: { name: 'Lg. Straight', short: 'Lg. Straight', cue: 'Seq. of 5 · 40' },
  yacht: { name: 'YACHT', short: 'YACHT', cue: '5 of a Kind · 50' },
  chance: { name: 'Chance', short: 'Chance', cue: 'Total of all dice' },
};

function UpperDieIcon({ value }: { readonly value: number }) {
  const pips = DIE_PIPS[value] ?? DIE_PIPS[1]!;
  return (
    <svg viewBox="0 0 24 24" className="hs-yd-die-icon" aria-hidden="true">
      <rect x="1.5" y="1.5" width="21" height="21" rx="4.5" className="hs-yd-die-icon-face" />
      {pips.map(([cx, cy], idx) => (
        <circle key={idx} cx={cx} cy={cy} r="2.2" className="hs-yd-die-icon-pip" />
      ))}
    </svg>
  );
}

function buildHowToPlay(options: YachtOptions): HowToPlayContent {
  return {
    title: 'Yacht Dice',
    summary: 'Roll 5 dice up to 3 times per turn and fill all 13 categories for the highest total.',
    activeHouseRules: [
      options.yachtBonus ? 'Yacht Bonus (+100 & Jokers): On' : 'Yacht Bonus: Off',
      'Upper Bonus: +35 when Upper subtotal ≥ 63',
    ],
    sections: [
      {
        heading: 'Upper Section',
        bullets: [
          'Ones through Sixes count the sum of matching dice.',
          'Reach 63+ points in the Upper Section for a +35 bonus!',
        ],
      },
      {
        heading: 'Lower Section',
        bullets: [
          '3-of-a-Kind / 4-of-a-Kind / Chance: sum of all 5 dice.',
          'Full House: 25 · Small Straight: 30 · Large Straight: 40 · Yacht (5-of-a-Kind): 50.',
        ],
      },
    ],
  };
}

export function YachtGame({ services, initialMode }: YachtGameProps) {
  const launch = useMemo(() => parseYachtLaunchMode(initialMode), [initialMode]);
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

  const [options, setOptions] = useState<YachtOptions>(DEFAULT_YACHT_OPTIONS);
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
  const [gameState, setGameState] = useState<YachtGameState | null>(null);
  const [snapshot, setSnapshot] = useState<YachtSeatSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [rollSeq, setRollSeq] = useState(0);
  const [confirmScratch, setConfirmScratch] = useState<YachtCategory | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [howToOpen, setHowToOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);

  const clientRef = useRef<YachtWasmClient | null>(null);
  const gameStateRef = useRef<YachtGameState | null>(null);
  const mountedRef = useRef(true);
  const cpuInFlightRef = useRef(false);
  const matchRunIdRef = useRef(0);
  const startTimeRef = useRef<number>(Date.now());
  const banterSeqRef = useRef<number>(1);
  const recordedRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const prevOnlineMovesRef = useRef<number>(0);
  const lastOnlineBanterRef = useRef<string | null>(null);
  const prevRoundRef = useRef<number>(1);
  const seatRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const scoreScrollRef = useRef<HTMLDivElement | null>(null);
  const [banterAnchorEl, setBanterAnchorEl] = useState<HTMLElement | null>(null);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);
  const [isScoreScrollable, setIsScoreScrollable] = useState(false);

  const updateScrollCue = useCallback(() => {
    const el = scoreScrollRef.current;
    if (!el) {
      setHasMoreBelow(false);
      setIsScoreScrollable(false);
      return;
    }
    const scrollable = el.scrollHeight > el.clientHeight + 4;
    setIsScoreScrollable(scrollable);
    setHasMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  }, []);

  gameStateRef.current = gameState;

  const cardRoom = useCardRoom<YachtSeatSnapshot>({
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

  const showToast = useCallback((msg: string) => {
    setToast(msg);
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

  const ensureClient = useCallback((): YachtWasmClient => {
    if (!clientRef.current) clientRef.current = createYachtWasmClient();
    return clientRef.current;
  }, []);

  const persistSave = useCallback(
    async (mode: 'solo' | 'pass_and_play', state: YachtGameState) => {
      try {
        const payload: YachtSaveState = {
          mode,
          state,
          elapsedMs: Math.max(0, Date.now() - startTimeRef.current),
          savedAt: new Date().toISOString(),
        };
        await services.storage.saveGame({
          schemaVersion: 1,
          profileId: services.activeProfile.id,
          gameId: 'yacht',
          slot: mode,
          updatedAt: payload.savedAt,
          summary: {
            puzzleId: `yacht:${state.seed}`,
            completed: state.phase === 'finished',
            elapsedMs: payload.elapsedMs,
            filledCells: state.round,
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
        const parsed = JSON.parse(saved.payload) as YachtSaveState | null;
        if (!parsed || parsed.state.phase === 'finished') return;
        const snap = await ensureClient().snapshotForSeat(parsed.state, 0);
        if (cancelled) return;
        prevRoundRef.current = parsed.state.round;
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
    (state: YachtGameState, actorSeat: number, events: readonly string[]) => {
      if (localMode !== 'solo' || !cardSettings.cpuBanterEnabled) return;
      const cpu =
        state.seats.find((s, i) => s.kind === 'cpu' && i === actorSeat) ??
        state.seats.find((s) => s.kind === 'cpu');
      if (!cpu?.characterId || events.length === 0) return;
      const priority = [
        'yacht_five_of_a_kind',
        'yacht_upper_bonus',
        'yacht_straight_or_full_house',
        'yacht_final_round',
        'yacht_scratch',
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
      next: YachtGameState,
      snap: YachtSeatSnapshot,
      actorSeat: number,
      events: readonly string[],
      actionType: string,
    ) => {
      const prevRound = prevRoundRef.current;
      prevRoundRef.current = next.round;
      const derivedEvents = [...events];
      if (actionType === 'score_category') {
        if (
          (next.lastScoredCategory === 'full_house' ||
            next.lastScoredCategory === 'small_straight' ||
            next.lastScoredCategory === 'large_straight') &&
          next.lastScoredPoints > 0 &&
          !derivedEvents.includes('yacht_straight_or_full_house')
        ) {
          derivedEvents.push('yacht_straight_or_full_house');
        }
        if (next.lastScoredPoints === 0 && !derivedEvents.includes('yacht_scratch')) {
          derivedEvents.push('yacht_scratch');
        }
      }
      if (
        next.phase === 'playing' &&
        next.round === 13 &&
        prevRound < 13 &&
        !derivedEvents.includes('yacht_final_round')
      ) {
        derivedEvents.push('yacht_final_round');
      }

      setGameState(next);
      setSnapshot(snap);
      if (actionType === 'roll') {
        setRollSeq((s) => s + 1);
        setConfirmScratch(null);
        if (!isFastBots()) {
          setRolling(true);
          window.setTimeout(() => setRolling(false), 360);
        }
        if (derivedEvents.includes('yacht_five_of_a_kind')) {
          audio.playYachtFanfare();
        }
      } else if (actionType === 'score_category') {
        setConfirmScratch(null);
        if (
          derivedEvents.includes('yacht_five_of_a_kind') ||
          derivedEvents.includes('yacht_upper_bonus')
        ) {
          audio.playYachtFanfare();
        } else {
          audio.playScoreBank();
        }
      }
      if (next.lastBanner) showToast(next.lastBanner);
      emitBanter(next, actorSeat, derivedEvents);
      void persistSave(localMode, next);

      if (
        next.phase === 'finished' &&
        localMode === 'solo' &&
        recordedRef.current !== String(next.seed)
      ) {
        recordedRef.current = String(next.seed);
        const won = next.seats.length === 1 ? true : !next.isTie && next.winnerSeat === 0;
        const tied =
          next.seats.length > 1 && next.isTie && (next.winnerSeats?.includes(0) ?? false);
        recordSoloCardMatch(services, {
          matchId: `yacht:${next.seed}`,
          gameId: 'yacht',
          won,
          tied,
          highlights: {
            highScore: next.scorecards[0]?.grandTotal ?? 0,
            yachts: next.yachts[0] ?? 0,
            upperBonuses: next.upperBonuses[0] ?? 0,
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
        const seats: YachtSeat[] = [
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
        prevRoundRef.current = res.state.round;
        startTimeRef.current = Date.now();
        setLocalMode('solo');
        setConfirmScratch(null);
        setGameState(res.state);
        setSnapshot(snap);
        setRollSeq(0);
        setToast(null);
        setScreen('play');
        void persistSave('solo', res.state);
        emitBanter(res.state, 1, res.events);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Yacht Dice.');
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
        const seats: YachtSeat[] = players.map((p, idx) => ({
          index: idx,
          kind: 'human',
          displayName: p.name,
        }));
        const res = await ensureClient().newGame(seed, seats, options);
        const snap = await ensureClient().snapshotForSeat(res.state, 0);
        recordedRef.current = null;
        matchRunIdRef.current += 1;
        cpuInFlightRef.current = false;
        prevRoundRef.current = res.state.round;
        startTimeRef.current = Date.now();
        setLocalMode('pass_and_play');
        setConfirmScratch(null);
        setGameState(res.state);
        setSnapshot(snap);
        setRollSeq(0);
        setToast(`${seats[0]?.displayName ?? 'Player 1'} — Roll 1 of 3!`);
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
    async (action: {
      type: 'roll' | 'toggle_hold' | 'score_category';
      dieIndex?: number;
      category?: YachtCategory;
    }) => {
      const live = gameStateRef.current;
      if (!live || live.phase !== 'playing' || busy) return;
      const seat = live.seats[live.turn];
      if (!seat || seat.kind !== 'human') return;
      setBusy(true);
      setErrorMsg(null);
      if (action.type === 'roll') audio.playDiceRoll();
      if (action.type === 'toggle_hold') audio.playDiceHold();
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

  // CPU turns in Solo vs. CPU mode.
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
    const delay = fastBots ? 45 : Math.min(600, Math.max(240, cpuRef.current.getCpuTurnDelayMs()));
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
              (s.characterId ?? 'pip') as CharacterId,
              (s.difficulty ?? 'easy') as CpuDifficulty,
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
    gameState?.rollsRemaining,
    gameState?.held,
    gameState?.phase,
    gameState?.turn,
    localMode,
    screen,
  ]);

  // Online state sync.
  useEffect(() => {
    if (screen !== 'online_playing') return;
    const ds = cardRoom.room?.driverState;
    if (ds && ds.moveCount !== prevOnlineMovesRef.current) {
      prevOnlineMovesRef.current = ds.moveCount;
      setRollSeq((s) => s + 1);
      if (ds.lastBanner) showToast(ds.lastBanner);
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
          gameId: 'yacht',
          seatCount: onlineSeatCount,
          options: {
            ...options,
            cpuSpeed: cardSettings.cpuSpeed,
            tieSpeedToBanter: cardSettings.tieSpeedToBanter,
            adultBanter: effectiveAdultBanter,
          },
        }),
      });
      if (!res.ok) throw new Error('Could not create online Yacht Dice room.');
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

  const activeSeatCount =
    screen === 'online_playing'
      ? (cardRoom.room?.driverState?.seats.length ?? 0)
      : (snapshot?.seats.length ?? 0);
  const activeYachtBonus =
    screen === 'online_playing'
      ? Boolean(cardRoom.room?.driverState?.options.yachtBonus)
      : Boolean(snapshot?.options.yachtBonus);

  useEffect(() => {
    if (screen !== 'play' && screen !== 'online_playing') {
      setHasMoreBelow(false);
      return;
    }
    updateScrollCue();
    const el = scoreScrollRef.current;
    const onResize = () => updateScrollCue();
    window.addEventListener('resize', onResize);
    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => updateScrollCue());
      observer.observe(el);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
    };
  }, [activeSeatCount, activeYachtBonus, screen, updateScrollCue]);

  const howToContent = useMemo(
    () => buildHowToPlay(snapshot?.options ?? options),
    [options, snapshot?.options],
  );

  const rulesSlot = (
    <div className="hs-yd-rules-row">
      <span className="hs-yd-rule-label">House Rules</span>
      <button
        type="button"
        className={`hs-bt-btn${options.yachtBonus ? ' hs-bt-btn-primary' : ''}`}
        aria-pressed={options.yachtBonus}
        onClick={() => setOptions((prev) => ({ ...prev, yachtBonus: !prev.yachtBonus }))}
      >
        Yacht Bonus (+100 &amp; Jokers): {options.yachtBonus ? 'On' : 'Off'}
      </button>
    </div>
  );

  if (screen === 'online_entry' && !isGuest) {
    return (
      <div className="hs-bt-setup-screen hs-bt-setup-screen-wide" data-testid="yacht-online-entry">
        <div className="hs-bt-setup-topbar">
          <button type="button" className="hs-bt-btn" onClick={() => setScreen('setup')}>
            ← Play
          </button>
          <h2 className="hs-bt-setup-title">Yacht Dice Online</h2>
          <span />
        </div>
        {errorMsg ? (
          <p className="hs-bt-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
        <div className="hs-bt-online-bar-col">
          <strong className="hs-bt-online-label">Host a 2–4 Player Table</strong>
          <div className="hs-yd-pill-row">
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
          <div className="hs-yd-pill-row">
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
          title="Yacht Dice"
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
        testId="yacht-setup"
        title="Yacht Dice"
        defaultDifficulty="medium"
        initialOpponents={['random', 'random', 'random']}
        minOpponents={0}
        maxOpponents={3}
        defaultOpponentCount={1}
        initialMode={launch.mode === 'pass_and_play' ? 'pass_and_play' : 'solo'}
        savedMatch={
          gameState && snapshot && gameState.phase !== 'finished'
            ? {
                modeLabel: localMode === 'pass_and_play' ? 'Pass & Play' : 'Solo vs. CPU',
                progressLabel: `Round ${gameState.round}/13`,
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
        onResetDefaults={() => setOptions(DEFAULT_YACHT_OPTIONS)}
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
          Loading Yacht Dice…
        </p>
      </div>
    );
  }

  const viewerSeat = isOnline ? (cardRoom.room?.viewerSeat ?? 0) : activeSnap.turn;
  const activeSeatObj = activeSnap.seats[activeSnap.turn];
  const isHumanTurn = isOnline
    ? activeSnap.phase === 'playing' && activeSnap.turn === viewerSeat
    : activeSnap.phase === 'playing' && activeSeatObj?.kind === 'human' && !busy;
  const canRoll = isHumanTurn && activeSnap.rollsRemaining > 0;
  const canHold = isHumanTurn && activeSnap.rollsRemaining > 0 && activeSnap.rollsRemaining < 3;
  const canScore = isHumanTurn && activeSnap.rollsRemaining < 3;
  const rollNumber = 4 - activeSnap.rollsRemaining;
  const activeCard = activeSnap.scorecards[activeSnap.turn];
  const activeName = activeSeatObj?.displayName ?? `Player ${activeSnap.turn + 1}`;
  const activeBanter = banterQueue.activeBanter;
  const showBanter = Boolean(
    (isOnline || localMode === 'solo') &&
    cardSettings.cpuBanterEnabled &&
    captionsEnabled &&
    activeBanter,
  );

  function handleCategoryClick(cat: YachtCategoryMeta) {
    if (!canScore || !activeSnap) return;
    if (activeCard?.entries[cat.id] !== undefined) return;
    const pts = activeSnap.previewScores[cat.id] ?? 0;
    if (pts === 0 && confirmScratch !== cat.id) {
      setConfirmScratch(cat.id);
      return;
    }
    setConfirmScratch(null);
    if (isOnline) {
      audio.playScoreBank();
      cardRoom.sendAction({ type: 'score_category', category: cat.id });
    } else {
      void sendLocalAction({ type: 'score_category', category: cat.id });
    }
  }

  function renderSectionRows(cats: readonly YachtCategoryMeta[]) {
    if (!activeSnap) return null;
    const seatColsStyle = { '--yd-seats': activeSnap.seats.length } as CSSProperties;
    return cats.map((cat) => {
      const committed = activeCard?.entries[cat.id];
      const open = committed === undefined;
      const preview = open && canScore ? (activeSnap.previewScores[cat.id] ?? 0) : null;
      const isConfirming = confirmScratch === cat.id && preview === 0;
      const copy = SCOREPAD_COPY[cat.id];
      const dieVal = UPPER_DIE_VALUE[cat.id];
      return (
        <div
          key={cat.id}
          className={`hs-yd-grid-row${cat.id === 'yacht' ? ' hs-yd-row-yacht' : ''}`}
          style={seatColsStyle}
          data-category={cat.id}
        >
          <span className="hs-yd-cat-cell">
            {dieVal ? <UpperDieIcon value={dieVal} /> : null}
            <span className="hs-yd-cat-name">{copy.name}</span>
          </span>
          <span className="hs-yd-cat-cue">{copy.cue}</span>
          {activeSnap.seats.map((_, sIdx) => {
            const sc = activeSnap.scorecards[sIdx];
            const val = sc?.entries[cat.id];
            const isActiveCol = sIdx === activeSnap.turn;
            if (isActiveCol && open && canScore) {
              return (
                <div key={sIdx} className="hs-yd-cell-slot">
                  <button
                    type="button"
                    className={`hs-yd-cell-btn${preview === 0 ? ' hs-yd-cell-zero' : ''}${isConfirming ? ' hs-yd-cell-scratch' : ''}`}
                    data-testid={`yacht-cat-${cat.id}`}
                    onClick={() => handleCategoryClick(cat)}
                    title={
                      isConfirming
                        ? `Tap again to score 0 in ${cat.label}`
                        : `Score ${preview ?? 0} in ${cat.label}`
                    }
                  >
                    {isConfirming ? '0?' : (preview ?? 0)}
                  </button>
                </div>
              );
            }
            return (
              <span
                key={sIdx}
                className={`hs-yd-cell-val${val !== undefined ? ' hs-yd-cell-done' : ''}${val === 0 ? ' hs-yd-cell-zero-done' : ''}${isActiveCol ? ' hs-yd-cell-active' : ''}`}
              >
                {val !== undefined ? val : ''}
              </span>
            );
          })}
        </div>
      );
    });
  }

  const winnerNames = (activeSnap.winnerSeats ?? [])
    .map((idx) => activeSnap.seats[idx]?.displayName ?? `Player ${idx + 1}`)
    .join(' & ');

  return (
    <section className="hs-yd-shell" aria-label="Yacht Dice table">
      <header className="hs-yd-header">
        <div className="hs-yd-header-left">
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
            className="hs-bt-btn"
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
          <h1 className="hs-yd-title">Yacht Dice</h1>
        </div>
        <div className="hs-yd-header-right">
          <span className="hs-bt-pill hs-bt-pill-accent" data-testid="yacht-turn-pill">
            {activeSnap.phase === 'finished'
              ? activeSnap.isTie
                ? 'Tie!'
                : `${winnerNames} Wins!`
              : `R${activeSnap.round}/13 · ${activeName}`}
          </span>
          <button
            type="button"
            className="hs-bt-btn"
            aria-label="How to play"
            onClick={() => setHowToOpen(true)}
          >
            ?
          </button>
          <div className="hs-bt-audio-wrap">
            <button
              type="button"
              className="hs-bt-btn"
              aria-label="Audio settings"
              aria-expanded={audioOpen}
              onClick={() => setAudioOpen((v) => !v)}
            >
              Audio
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

      <div className="hs-yd-stage">
        {toast ? (
          <p className="hs-yd-toast" role="status" data-testid="yacht-toast">
            {toast}
          </p>
        ) : null}

        {errorMsg ? (
          <p className="hs-bt-error hs-yd-error-overlay" role="alert">
            {errorMsg}
          </p>
        ) : null}

        {showBanter && activeBanter ? (
          <SeatAnchoredBanter
            anchorEl={banterAnchorEl}
            message={activeBanter}
            enabled={Boolean((isOnline || localMode === 'solo') && cardSettings.cpuBanterEnabled)}
            captionsEnabled={captionsEnabled}
            isVoicePlaying={banterQueue.isVoicePlaying}
            testId="yacht-banter"
            onDismiss={() => banterQueue.dismiss(activeBanter.id)}
          />
        ) : null}

        <div className="hs-yd-tray-col">
          <div className="hs-yd-mat">
            {activeSnap.seats.some((s) => s.kind === 'cpu' && s.characterId) ? (
              <div className="hs-yd-cpu-strip">
                {activeSnap.seats
                  .filter((s) => s.kind === 'cpu' && s.characterId)
                  .map((cpu) => {
                    const cpuMeta = getCharacterById(cpu.characterId!);
                    const isActive =
                      activeSnap.turn === cpu.index && activeSnap.phase === 'playing';
                    const expression =
                      showBanter && activeBanter?.seatIndex === cpu.index
                        ? activeBanter.expression
                        : isActive
                          ? 'thinking'
                          : 'idle';
                    const frameIndex = EXPRESSION_FRAME_INDEX[expression];
                    const diffLabel = cpu.difficulty
                      ? `${cpu.difficulty[0]!.toUpperCase()}${cpu.difficulty.slice(1)}`
                      : 'CPU';
                    return (
                      <div
                        key={cpu.index}
                        data-seat-index={cpu.index}
                        ref={(el) => {
                          seatRefs.current[cpu.index] = el;
                        }}
                        className={`hs-yd-opponent-pill${isActive ? ' hs-yd-opponent-active' : ''}`}
                      >
                        <div className="hs-yd-opp-avatar">
                          <div
                            className="hs-yd-opp-sprite"
                            role="img"
                            aria-label={`${cpu.displayName} (${expression})`}
                            data-character-id={cpuMeta.id}
                            data-expression={expression}
                            style={{
                              backgroundImage: `url(${cpuMeta.spriteUrl})`,
                              backgroundPosition: `${frameIndex * 25}% 8%`,
                            }}
                          />
                        </div>
                        <div className="hs-yd-opp-meta">
                          <span className="hs-yd-opp-name">{cpu.displayName}</span>
                          <span className="hs-yd-opp-diff">{diffLabel}</span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            ) : null}

            <DiceTray
              variant="tabletop"
              interactive
              heldRail
              railLabel="Held"
              rolling={rolling}
              rollSeq={rollSeq}
              dice={activeSnap.dice.map((val, idx) => ({
                value: val,
                held: Boolean(activeSnap.held[idx]),
                disabled: !canHold,
              }))}
              onToggleDie={(idx) => {
                if (!canHold) return;
                if (isOnline) {
                  audio.playDiceHold();
                  cardRoom.sendAction({ type: 'toggle_hold', dieIndex: idx });
                } else {
                  void sendLocalAction({ type: 'toggle_hold', dieIndex: idx });
                }
              }}
            />

            <div className="hs-yd-roll-bar">
              <button
                type="button"
                className="hs-bt-btn hs-bt-btn-primary hs-yd-roll-btn"
                disabled={!canRoll}
                data-testid="yacht-roll-btn"
                onClick={() => {
                  if (isOnline) {
                    audio.playDiceRoll();
                    cardRoom.sendAction({ type: 'roll' });
                  } else {
                    void sendLocalAction({ type: 'roll' });
                  }
                }}
              >
                {activeSnap.rollsRemaining > 0
                  ? `Roll ${Math.min(3, rollNumber)} of 3`
                  : 'Pick a Category'}
              </button>
            </div>
          </div>
        </div>

        <div
          className="hs-yd-scorecard"
          role="region"
          aria-label="Yacht scorecard"
          data-testid="yacht-scorecard"
          data-seat-count={activeSnap.seats.length}
          style={{ '--yd-seats': activeSnap.seats.length } as CSSProperties}
        >
          <div className="hs-yd-pad-masthead">
            <span className="hs-yd-pad-title">YACHT DICE</span>
            <span className="hs-yd-pad-subtitle">SCORE PAD</span>
          </div>

          <div className="hs-yd-sc-scroll-wrap">
            <div
              ref={scoreScrollRef}
              className="hs-yd-sc-cols"
              data-testid="yacht-scorecard-scroll"
              role={isScoreScrollable ? 'region' : undefined}
              aria-label={isScoreScrollable ? 'Scorecard categories' : undefined}
              tabIndex={isScoreScrollable ? 0 : undefined}
              onScroll={updateScrollCue}
            >
              <div className="hs-yd-sc-section" data-section="upper">
                <div
                  className="hs-yd-grid-row hs-yd-grid-head"
                  style={{ '--yd-seats': activeSnap.seats.length } as CSSProperties}
                >
                  <span className="hs-yd-sec-label">UPPER SECTION</span>
                  <span className="hs-yd-cue-hdr">HOW TO SCORE</span>
                  {activeSnap.seats.map((seat, idx) => (
                    <span
                      key={idx}
                      className={`hs-yd-pl-hdr${idx === activeSnap.turn ? ' hs-yd-pl-hdr-active' : ''}`}
                      title={seat.displayName}
                    >
                      {seat.displayName.slice(0, 6)}
                    </span>
                  ))}
                </div>
                {renderSectionRows(UPPER_CATS)}
                <div
                  className="hs-yd-grid-row hs-yd-row-upper-summary hs-yd-row-divider"
                  style={{ '--yd-seats': activeSnap.seats.length } as CSSProperties}
                >
                  <span className="hs-yd-cat-cell hs-yd-upper-sum-label">
                    <span className="hs-yd-cat-name hs-yd-cat-strong">TOTAL (Upper)</span>
                    <span className="hs-yd-upper-sum-meta">TOTAL SCORE · BONUS</span>
                  </span>
                  <span className="hs-yd-cat-cue">If ≥ 63 → +35</span>
                  {activeSnap.scorecards.map((sc, idx) => (
                    <span
                      key={idx}
                      className={`hs-yd-cell-val hs-yd-cell-done hs-yd-upper-sum-cell${sc.upperBonus > 0 ? ' hs-yd-cell-bonus-hit' : ''}`}
                      data-testid={`yacht-bonus-${idx}`}
                    >
                      <span className="hs-yd-upper-sum-total">{sc.upperTotal + sc.upperBonus}</span>
                      <span className="hs-yd-upper-sum-bonus">
                        {sc.upperBonus > 0 ? `+${sc.upperBonus} ✓` : `${sc.upperTotal}/63`}
                      </span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="hs-yd-sc-section" data-section="lower">
                <div
                  className="hs-yd-grid-row hs-yd-grid-head"
                  style={{ '--yd-seats': activeSnap.seats.length } as CSSProperties}
                >
                  <span className="hs-yd-sec-label">LOWER SECTION</span>
                  <span className="hs-yd-cue-hdr">HOW TO SCORE</span>
                  {activeSnap.seats.map((seat, idx) => (
                    <span
                      key={idx}
                      className={`hs-yd-pl-hdr${idx === activeSnap.turn ? ' hs-yd-pl-hdr-active' : ''}`}
                      title={seat.displayName}
                    >
                      {seat.displayName.slice(0, 6)}
                    </span>
                  ))}
                </div>
                {renderSectionRows(LOWER_CATS)}
                {activeSnap.options.yachtBonus ? (
                  <div
                    className="hs-yd-grid-row hs-yd-row-bonus-boxes"
                    style={{ '--yd-seats': activeSnap.seats.length } as CSSProperties}
                    data-category="yacht_bonus"
                  >
                    <span className="hs-yd-cat-cell">
                      <span className="hs-yd-cat-name">Yacht Bonus</span>
                    </span>
                    <span className="hs-yd-cat-cue">+100 each</span>
                    {activeSnap.scorecards.map((sc, idx) => {
                      const count = Math.floor(sc.yachtBonus / 100);
                      return (
                        <span
                          key={idx}
                          className="hs-yd-cell-val hs-yd-cell-checks"
                          role="img"
                          aria-label={`${count} yacht bonus${count === 1 ? '' : 'es'}`}
                        >
                          {count > 3 ? (
                            <span className="hs-yd-bonus-count">+{sc.yachtBonus}</span>
                          ) : (
                            [0, 1, 2].map((slot) => (
                              <span
                                key={slot}
                                className={`hs-yd-check-box${slot < count ? ' hs-yd-check-filled' : ''}`}
                              >
                                {slot < count ? '✓' : ''}
                              </span>
                            ))
                          )}
                        </span>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </div>

            {hasMoreBelow ? (
              <div className="hs-yd-scroll-cue" aria-hidden="true" data-testid="yacht-scroll-cue" />
            ) : null}
          </div>

          {confirmScratch && canScore ? (
            <div
              className="hs-yd-scratch-prompt"
              role="status"
              aria-live="polite"
              data-testid="yacht-scratch-prompt"
            >
              <span>Tap {SCOREPAD_COPY[confirmScratch].short} again to score 0</span>
              <button
                type="button"
                className="hs-yd-scratch-cancel"
                onClick={() => setConfirmScratch(null)}
              >
                Cancel
              </button>
            </div>
          ) : null}

          <div
            className="hs-yd-grand-band"
            style={{ '--yd-seats': activeSnap.seats.length } as CSSProperties}
          >
            <div className="hs-yd-grand-meta">
              <span className="hs-yd-grand-label">GRAND TOTAL</span>
              <span className="hs-yd-grand-formula">Upper + Lower</span>
            </div>
            <div className="hs-yd-grand-scores">
              {activeSnap.scorecards.map((sc, idx) => {
                const seat = activeSnap.seats[idx];
                return (
                  <div
                    key={idx}
                    className={`hs-yd-grand-cell${idx === activeSnap.turn ? ' hs-yd-grand-cell-active' : ''}`}
                  >
                    <span className="hs-yd-grand-seat">{seat?.displayName.slice(0, 6)}</span>
                    <span className="hs-yd-cell-grand" data-testid={`yacht-total-${idx}`}>
                      {sc.grandTotal}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {activeSnap.phase === 'finished' ? (
        <div
          className="hs-yd-victory-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Yacht Dice finished"
        >
          <div className="hs-yd-victory-card">
            <h2 className="hs-yd-victory-title">
              {activeSnap.isTie ? `Tie: ${winnerNames}` : `${winnerNames} Wins!`}
            </h2>
            <p className="hs-yd-victory-sub">
              {activeSnap.seats
                .map((s, i) => `${s.displayName}: ${activeSnap.scorecards[i]?.grandTotal ?? 0}`)
                .join(' · ')}
            </p>
            <div className="hs-yd-pill-row">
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
                      opponentCount: cpus.length,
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
