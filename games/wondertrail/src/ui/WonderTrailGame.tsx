import {
  BoardTableSetup,
  CardTableLobby,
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
import { parseWonderTrailLaunchMode } from '../metadata';
import {
  hydrateLegacyTrailState,
  inferThemeFromSeatPawns,
  loadPreferredPawnSlot,
  resolveSoloSeatPawns,
  savePreferredPawnSlot,
} from '../pawns';
import {
  DEFAULT_TRAIL_OPTIONS,
  TRAIL_THEMES,
  getThemeMeta,
  type TrailGameState,
  type TrailMoveResult,
  type TrailOptions,
  type TrailSaveState,
  type TrailSeat,
  type TrailSeatSnapshot,
} from '../types';
import { createTrailWasmClient, type TrailWasmClient } from '../wasm/trailWasmClient';
import { TrailCardDeck, type TrailHistoryEntry } from './TrailCardDeck';
import { TrailPawnBadge } from './TrailIcons';
import { WonderTrailBoard } from './WonderTrailBoard';
import './wondertrail.css';

export interface WonderTrailGameProps {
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

function buildMoveStatus(
  move: TrailMoveResult,
  seatNames: readonly string[],
  finishName: string,
): string {
  const actor = seatNames[move.seatIndex] ?? `Player ${move.seatIndex + 1}`;
  if (move.reachedFinish) {
    return `${actor} reached ${finishName}!`;
  }
  if (move.shortcutTaken) {
    return `${actor} took ${move.shortcutTaken.name}!`;
  }
  if (move.stickyTriggered && move.stickyName) {
    return `${actor} got stuck in ${move.stickyName}!`;
  }
  if (move.landmarkJumped && move.drawnCard.landmarkName) {
    return move.landmarkDirection === 'backward'
      ? `${actor} slid back to ${move.drawnCard.landmarkName}!`
      : `${actor} zoomed to ${move.drawnCard.landmarkName}!`;
  }
  if (move.landmarkStayedPut && move.drawnCard.landmarkName) {
    return `${actor} already passed ${move.drawnCard.landmarkName} — staying put!`;
  }
  if (move.exactFinishBlocked) {
    return `${actor} needs the exact final color to reach ${finishName}!`;
  }
  if (move.skippedStickyTurn && move.skippedStickySeats && move.skippedStickySeats.length > 0) {
    const skipped = move.skippedStickySeats
      .map((i) => seatNames[i] ?? `Player ${i + 1}`)
      .join(', ');
    return `${skipped} skipped a sticky turn — now free!`;
  }
  if (move.drawnCard.kind === 'double') {
    return `${actor} drew Double ${(move.drawnCard.color ?? '').toUpperCase()}!`;
  }
  if (move.reshuffled) {
    return `${actor} reshuffled the deck and drew ${(move.drawnCard.color ?? '').toUpperCase()}!`;
  }
  return `${actor} drew ${(move.drawnCard.color ?? '').toUpperCase()}!`;
}

function isFastBots(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__)
  );
}

function buildHowToPlay(options: TrailOptions): HowToPlayContent {
  const theme = getThemeMeta(options.theme);
  const activeHouseRules = [
    options.forwardOnlyLandmarks
      ? 'Forward-Only Landmarks: On (skip past landmarks)'
      : 'Classic Landmarks: On (may jump back)',
    options.stickySpaces
      ? `Sticky Spaces: ${options.stickyMode === 'classic' ? 'Classic (draw color to escape)' : 'Skip 1 Turn'}`
      : 'Sticky Spaces: Off',
    options.exactFinish ? 'Exact Finish: On' : 'Exact Finish: Off',
  ];
  return {
    title: 'Wonder Trail',
    summary: `Race 2–4 pawns across ${theme.name} to reach ${theme.finishName}!`,
    activeHouseRules,
    sections: [
      {
        heading: 'How to Play',
        bullets: [
          'Tap the deck to draw a color card or themed Landmark card.',
          'Single color moves to the next matching tile; Double moves to the 2nd matching tile.',
          `Shortcuts automatically hop you forward; finish at ${theme.finishName}.`,
        ],
      },
      {
        heading: 'Color + Shape Key',
        bullets: [
          'Red = Circle · Orange = Star · Yellow = Diamond',
          'Green = Triangle · Blue = Heart · Purple = Clover',
        ],
      },
    ],
  };
}

export function WonderTrailGame({ services, initialMode }: WonderTrailGameProps) {
  const launch = useMemo(() => parseWonderTrailLaunchMode(initialMode), [initialMode]);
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

  const [options, setOptions] = useState<TrailOptions>(DEFAULT_TRAIL_OPTIONS);
  const [selectedPawnSlot, setSelectedPawnSlot] = useState<number>(() =>
    loadPreferredPawnSlot(services.activeProfile.id),
  );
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
  const [joinCode, setJoinCode] = useState('');
  const [localMode, setLocalMode] = useState<'solo' | 'pass_and_play'>(() =>
    launch.mode === 'pass_and_play' ? 'pass_and_play' : 'solo',
  );
  const [gameState, setGameState] = useState<TrailGameState | null>(null);
  const [snapshot, setSnapshot] = useState<TrailSeatSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [moveSeq, setMoveSeq] = useState(0);
  const [drawHistory, setDrawHistory] = useState<readonly TrailHistoryEntry[]>([]);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [howToOpen, setHowToOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [onlineSeatCount, setOnlineSeatCount] = useState(4);

  const clientRef = useRef<TrailWasmClient | null>(null);
  const gameStateRef = useRef<TrailGameState | null>(null);
  const mountedRef = useRef(true);
  const cpuInFlightRef = useRef(false);
  const matchRunIdRef = useRef(0);
  const startTimeRef = useRef<number>(Date.now());
  const banterSeqRef = useRef<number>(1);
  const recordedMatchRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const prevOnlineMovesRef = useRef<number>(0);
  const lastOnlineBanterIdRef = useRef<string | null>(null);
  const seatRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [banterAnchorEl, setBanterAnchorEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setSelectedPawnSlot(loadPreferredPawnSlot(services.activeProfile.id));
  }, [services.activeProfile.id]);

  const handleSelectPawnSlot = useCallback(
    (slot: number) => {
      setSelectedPawnSlot(slot);
      savePreferredPawnSlot(services.activeProfile.id, slot);
    },
    [services.activeProfile.id],
  );

  gameStateRef.current = gameState;

  const cardRoom = useCardRoom<TrailSeatSnapshot>({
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
    setStatusToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setStatusToast(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      matchRunIdRef.current += 1;
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  const ensureClient = useCallback((): TrailWasmClient => {
    if (!clientRef.current) {
      clientRef.current = createTrailWasmClient();
    }
    return clientRef.current;
  }, []);

  const persistLocalSave = useCallback(
    async (mode: 'solo' | 'pass_and_play', state: TrailGameState) => {
      try {
        const payload: TrailSaveState = {
          mode,
          state,
          elapsedMs: Math.max(0, Date.now() - startTimeRef.current),
          savedAt: new Date().toISOString(),
        };
        await services.storage.saveGame({
          schemaVersion: 1,
          profileId: services.activeProfile.id,
          gameId: 'wondertrail',
          slot: mode,
          updatedAt: payload.savedAt,
          summary: {
            puzzleId: `wondertrail:${state.seed}`,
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

  // Restore saved solo / pass_and_play match if available on mount.
  useEffect(() => {
    if (launch.mode === 'online') {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const slot = launch.mode === 'pass_and_play' ? 'pass_and_play' : 'solo';
        const saved = await services.storage.loadSave<string>(slot);
        if (cancelled || !saved || typeof saved.payload !== 'string') {
          return;
        }
        const parsed = JSON.parse(saved.payload) as TrailSaveState | null;
        if (!parsed || parsed.state.phase === 'finished') {
          return;
        }
        const hydrated = hydrateLegacyTrailState(parsed.state);
        const client = ensureClient();
        const snap = await client.snapshotForSeat(hydrated, 0);
        if (cancelled) return;
        setLocalMode(parsed.mode);
        setOptions(hydrated.options);
        setGameState(hydrated);
        setSnapshot(snap);
        startTimeRef.current = Date.now() - (parsed.elapsedMs ?? 0);
        setScreen('play');
      } catch {
        // Ignore stale saves gracefully.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ensureClient, launch.mode, services.storage]);

  const emitLocalBanter = useCallback(
    (state: TrailGameState, actorSeat: number, events: readonly string[]) => {
      if (localMode !== 'solo' || !cardSettings.cpuBanterEnabled) {
        return;
      }
      const cpuSeat = state.seats.find(
        (s, i) => s.kind === 'cpu' && (i === actorSeat || events.includes('win_round')),
      );
      const chosen = cpuSeat ?? state.seats.find((s) => s.kind === 'cpu');
      if (!chosen?.characterId) return;
      const rawEvent = events[0] ?? 'big_play';
      const event =
        state.phase === 'finished' || rawEvent === 'win_round' || rawEvent === 'lose_round'
          ? state.winnerSeat === chosen.index
            ? 'trail_win'
            : 'trail_lose'
          : rawEvent;
      if (
        event === 'game_start' ||
        event === 'win_round' ||
        event.startsWith('trail_') ||
        state.moveCount % 3 === 0
      ) {
        const msg: BanterMessage = createOfflineBanter(
          chosen.index,
          chosen.characterId,
          event,
          banterSeqRef.current++,
          effectiveAdultBanter,
          'trail',
        );
        banterQueue.enqueue(msg);
      }
    },
    [banterQueue, cardSettings.cpuBanterEnabled, effectiveAdultBanter, localMode],
  );

  const handleMoveApplied = useCallback(
    (
      next: TrailGameState,
      snap: TrailSeatSnapshot,
      actorSeat: number,
      events: readonly string[],
    ) => {
      setGameState(next);
      setSnapshot(snap);
      setMoveSeq((s) => s + 1);
      if (next.lastMove) {
        const names = snap.seats.map((s) => s.displayName);
        if (next.lastMove.drawnCard) {
          const entry: TrailHistoryEntry = {
            card: next.lastMove.drawnCard,
            actorName: names[next.lastMove.seatIndex] ?? `P${next.lastMove.seatIndex + 1}`,
            seq: next.moveCount,
          };
          setDrawHistory((prev) => [entry, ...prev].slice(0, 3));
        }
        showToast(buildMoveStatus(next.lastMove, names, snap.board.finishName));
        if (next.lastMove.reachedFinish) {
          audio.playTrailFanfare();
        } else if (isFastBots()) {
          if (next.lastMove.shortcutTaken) {
            audio.playTrailShortcut();
          } else if (next.lastMove.stickyTriggered) {
            audio.playTrailSticky();
          }
        }
      }
      emitLocalBanter(next, actorSeat, events);
      void persistLocalSave(localMode, next);

      if (
        next.phase === 'finished' &&
        localMode === 'solo' &&
        recordedMatchRef.current !== String(next.seed)
      ) {
        recordedMatchRef.current = String(next.seed);
        recordSoloCardMatch(services, {
          matchId: `wondertrail:${next.seed}`,
          gameId: 'wondertrail',
          won: next.winnerSeat === 0,
          highlights: {
            shortcutsTaken: next.shortcutsTaken[0] ?? 0,
            landmarksHit: next.landmarksHit[0] ?? 0,
            stickyEscapes: next.stickyEscapes[0] ?? 0,
          },
        });
      }
    },
    [audio, emitLocalBanter, localMode, persistLocalSave, services, showToast],
  );

  const handleStartSolo = useCallback(
    async (config: TableSetupConfig) => {
      setBusy(true);
      setErrorMsg(null);
      try {
        const client = ensureClient();
        const seed = makeSeed();
        const pickedChars = resolveRandomOpponents(config.opponents, config.opponentCount);
        const seats: TrailSeat[] = [
          {
            index: 0,
            kind: 'human',
            userId: services.activeProfile.id,
            displayName: services.activeProfile.name || 'You',
          },
          ...pickedChars.map((charId, idx) => {
            const info = getCharacterById(charId);
            return {
              index: idx + 1,
              kind: 'cpu' as const,
              displayName: info?.name ?? `CPU ${idx + 1}`,
              characterId: charId,
              difficulty: config.difficulty,
            };
          }),
        ];
        const nextOpts: TrailOptions = {
          ...options,
          seatPawns: resolveSoloSeatPawns(options.theme, selectedPawnSlot, seats.length),
        };
        const res = await client.newGame(seed, seats, nextOpts);
        const snap = await client.snapshotForSeat(res.state, 0);
        recordedMatchRef.current = null;
        matchRunIdRef.current += 1;
        cpuInFlightRef.current = false;
        setAnimating(false);
        startTimeRef.current = Date.now();
        setLocalMode('solo');
        setGameState(res.state);
        setSnapshot(snap);
        setMoveSeq(0);
        setStatusToast(null);
        setScreen('play');
        void persistLocalSave('solo', res.state);
        audio.playShuffle();
        emitLocalBanter(res.state, 1, res.events);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Wonder Trail.');
      } finally {
        setBusy(false);
      }
    },
    [
      audio,
      emitLocalBanter,
      ensureClient,
      options,
      persistLocalSave,
      selectedPawnSlot,
      services.activeProfile.id,
      services.activeProfile.name,
    ],
  );

  const handleStartPassAndPlay = useCallback(
    async (players: readonly PassAndPlayPlayerConfig[]) => {
      setBusy(true);
      setErrorMsg(null);
      try {
        const client = ensureClient();
        const seats: TrailSeat[] = players.map((p, idx) => ({
          index: idx,
          kind: 'human',
          displayName: p.name,
        }));
        const nextOpts: TrailOptions = {
          ...options,
          seatPawns: players.map((p) => p.pawnId),
        };
        const seed = makeSeed();
        const res = await client.newGame(seed, seats, nextOpts);
        const snap = await client.snapshotForSeat(res.state, 0);
        recordedMatchRef.current = null;
        matchRunIdRef.current += 1;
        cpuInFlightRef.current = false;
        setAnimating(false);
        startTimeRef.current = Date.now();
        setLocalMode('pass_and_play');
        setGameState(res.state);
        setSnapshot(snap);
        setMoveSeq(0);
        setStatusToast(`${seats[0]?.displayName ?? 'Player 1'} goes first!`);
        setScreen('play');
        void persistLocalSave('pass_and_play', res.state);
        audio.playShuffle();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Pass & Play match.');
      } finally {
        setBusy(false);
      }
    },
    [audio, ensureClient, options, persistLocalSave],
  );

  const handleLocalDraw = useCallback(async () => {
    const live = gameStateRef.current;
    if (!live || live.phase !== 'playing' || busy || animating) {
      return;
    }
    const activeSeat = live.seats[live.turn];
    if (!activeSeat || activeSeat.kind !== 'human') {
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    audio.playCardDraw();
    try {
      const client = ensureClient();
      const res = await client.applyAction(live, live.turn, { type: 'draw_card' });
      const snap = await client.snapshotForSeat(res.state, live.turn);
      if (!isFastBots()) {
        setAnimating(true);
      }
      handleMoveApplied(res.state, snap, live.turn, res.events);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Draw failed.');
    } finally {
      setBusy(false);
    }
  }, [animating, audio, busy, ensureClient, handleMoveApplied]);

  // Automatic timed CPU turns in Solo vs. CPU mode.
  const fastBots = isFastBots();
  const cpuRef = useRef({
    gameState,
    ensureClient,
    getCpuTurnDelayMs,
    waitBeforeCpuTurn,
    handleMoveApplied,
    audio,
  });
  cpuRef.current = {
    gameState,
    ensureClient,
    getCpuTurnDelayMs,
    waitBeforeCpuTurn,
    handleMoveApplied,
    audio,
  };

  // Failsafe so zero-hop / skipped-sticky turns can never leave `animating` stuck true.
  useEffect(() => {
    if (!animating) return;
    const failsafe = window.setTimeout(() => {
      if (mountedRef.current) setAnimating(false);
    }, 2500);
    return () => window.clearTimeout(failsafe);
  }, [animating]);

  useEffect(() => {
    const st = cpuRef.current.gameState;
    if (screen !== 'play' || localMode !== 'solo' || !st || st.phase !== 'playing') {
      return;
    }
    if (animating || cpuInFlightRef.current) {
      return;
    }
    const activeSeat = st.seats[st.turn];
    if (!activeSeat || activeSeat.kind !== 'cpu') {
      return;
    }
    const delayMs = fastBots
      ? 50
      : Math.min(900, Math.max(350, cpuRef.current.getCpuTurnDelayMs()));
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
              new Promise<void>((resolve) => window.setTimeout(resolve, 1600)),
            ]);
          }
          if (!mountedRef.current || matchRunIdRef.current !== runId) return;
          const live = gameStateRef.current;
          if (!live || live.phase !== 'playing') return;
          const seat = live.seats[live.turn];
          if (!seat || seat.kind !== 'cpu') return;
          const rt = cpuRef.current;
          const act = await rt
            .ensureClient()
            .computeBotAction(
              live,
              live.turn,
              (seat.characterId ?? 'pip') as CharacterId,
              (seat.difficulty ?? 'easy') as CpuDifficulty,
            );
          if (!mountedRef.current || matchRunIdRef.current !== runId) return;
          const res = await rt.ensureClient().applyAction(live, live.turn, act);
          if (!mountedRef.current || matchRunIdRef.current !== runId) return;
          const snap = await rt.ensureClient().snapshotForSeat(res.state, 0);
          if (!mountedRef.current || matchRunIdRef.current !== runId) return;
          cpuInFlightRef.current = false;
          setBusy(false);
          rt.audio.playCardDraw();
          if (!fastBots) {
            setAnimating(true);
          }
          rt.handleMoveApplied(res.state, snap, live.turn, res.events);
        } catch (err) {
          if (mountedRef.current && matchRunIdRef.current === runId) {
            setErrorMsg(err instanceof Error ? err.message : 'CPU turn failed.');
          }
        } finally {
          cpuInFlightRef.current = false;
          if (mountedRef.current) {
            setBusy(false);
          }
        }
      })();
    }, delayMs);
    return () => {
      window.clearTimeout(tid);
    };
  }, [
    animating,
    fastBots,
    gameState?.moveCount,
    gameState?.phase,
    gameState?.turn,
    localMode,
    screen,
  ]);

  // Sync Online Family Table state updates & banter.
  useEffect(() => {
    if (screen !== 'online_playing') {
      return;
    }
    const ds = cardRoom.room?.driverState;
    if (ds && ds.moveCount !== prevOnlineMovesRef.current) {
      prevOnlineMovesRef.current = ds.moveCount;
      setMoveSeq((s) => s + 1);
      if (ds.lastMove) {
        showToast(
          buildMoveStatus(
            ds.lastMove,
            ds.seats.map((s) => s.displayName),
            ds.board.finishName,
          ),
        );
        if (ds.lastMove.reachedFinish) {
          audio.playTrailFanfare();
        }
      }
    }
    if (cardRoom.activeBanter && cardRoom.activeBanter.id !== lastOnlineBanterIdRef.current) {
      lastOnlineBanterIdRef.current = cardRoom.activeBanter.id;
      banterQueue.enqueue(cardRoom.activeBanter);
    }
  }, [audio, banterQueue, cardRoom.activeBanter, cardRoom.room?.driverState, screen, showToast]);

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
          gameId: 'wondertrail',
          seatCount: onlineSeatCount,
          options: {
            ...options,
            seatPawns: resolveSoloSeatPawns(options.theme, selectedPawnSlot, onlineSeatCount),
            cpuSpeed: cardSettings.cpuSpeed,
            tieSpeedToBanter: cardSettings.tieSpeedToBanter,
            adultBanter: effectiveAdultBanter,
          },
        }),
      });
      if (!res.ok) throw new Error('Could not create online Wonder Trail room.');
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
    selectedPawnSlot,
  ]);

  const themeMeta = getThemeMeta(options.theme);
  const activePawnSlot = selectedPawnSlot % themeMeta.pawns.length;
  const pawnPickerSlot = (
    <div className="hs-tr-pawn-picker" data-testid="wondertrail-pawn-picker">
      <span className="hs-tr-rule-label">Choose Your Piece</span>
      <div className="hs-tr-pawn-picker-row" role="group" aria-label="Choose your piece">
        {themeMeta.pawns.map((pawn, idx) => {
          const selected = activePawnSlot === idx;
          return (
            <button
              key={pawn.id}
              type="button"
              className={`hs-bt-btn hs-tr-pawn-pick-btn${selected ? ' hs-tr-pawn-pick-selected' : ''}`}
              aria-label={pawn.label}
              aria-pressed={selected}
              onClick={() => handleSelectPawnSlot(idx)}
            >
              <span className="hs-tr-pawn-pick-badge">
                <TrailPawnBadge pawnId={pawn.id} size={32} />
              </span>
              <span className="hs-tr-pawn-pick-label">{pawn.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const rulesSlot = (
    <div className="hs-tr-rules-grid">
      <div className="hs-tr-rule-group hs-tr-rule-themes">
        <span className="hs-tr-rule-label">Board Theme</span>
        <div className="hs-tr-theme-pills" role="group" aria-label="Board Theme">
          {TRAIL_THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`hs-bt-btn hs-tr-theme-btn${options.theme === t.id ? ' hs-bt-btn-primary' : ''}`}
              aria-pressed={options.theme === t.id}
              onClick={() => setOptions((prev) => ({ ...prev, theme: t.id }))}
            >
              {t.name}
            </button>
          ))}
        </div>
      </div>

      <div className="hs-tr-rule-group">
        <span className="hs-tr-rule-label">House Rules</span>
        <div className="hs-tr-toggle-row">
          <button
            type="button"
            className={`hs-bt-btn hs-tr-toggle-btn${options.forwardOnlyLandmarks ? ' hs-bt-btn-primary' : ''}`}
            aria-pressed={options.forwardOnlyLandmarks}
            onClick={() =>
              setOptions((prev) => ({ ...prev, forwardOnlyLandmarks: !prev.forwardOnlyLandmarks }))
            }
          >
            Forward-Only Landmarks: {options.forwardOnlyLandmarks ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            className={`hs-bt-btn hs-tr-toggle-btn${options.stickySpaces ? ' hs-bt-btn-primary' : ''}`}
            aria-pressed={options.stickySpaces}
            onClick={() => setOptions((prev) => ({ ...prev, stickySpaces: !prev.stickySpaces }))}
          >
            Sticky Spaces: {options.stickySpaces ? 'On' : 'Off'}
          </button>
          {options.stickySpaces ? (
            <button
              type="button"
              className="hs-bt-btn hs-tr-toggle-btn"
              aria-pressed={options.stickyMode === 'classic'}
              onClick={() =>
                setOptions((prev) => ({
                  ...prev,
                  stickyMode: prev.stickyMode === 'classic' ? 'skip_turn' : 'classic',
                }))
              }
            >
              Sticky Rule: {options.stickyMode === 'classic' ? 'Classic' : 'Skip 1 Turn'}
            </button>
          ) : null}
          <button
            type="button"
            className={`hs-bt-btn hs-tr-toggle-btn${options.exactFinish ? ' hs-bt-btn-primary' : ''}`}
            aria-pressed={options.exactFinish}
            onClick={() => setOptions((prev) => ({ ...prev, exactFinish: !prev.exactFinish }))}
          >
            Exact Finish: {options.exactFinish ? 'On' : 'Off'}
          </button>
        </div>
      </div>
    </div>
  );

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
    [snapshot?.options, options],
  );

  if (screen === 'online_entry' && !isGuest) {
    return (
      <div
        className="hs-bt-setup-screen hs-bt-setup-screen-wide"
        data-testid="wondertrail-online-entry"
      >
        <div className="hs-bt-setup-topbar">
          <button type="button" className="hs-bt-btn" onClick={() => setScreen('setup')}>
            ← Play
          </button>
          <h2 className="hs-bt-setup-title">Wonder Trail Online</h2>
          <span />
        </div>
        {errorMsg ? (
          <p className="hs-bt-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
        <div className="hs-bt-online-bar-col">
          <strong className="hs-bt-online-label">Host a 2–4 Player Table</strong>
          <div className="hs-tr-theme-pills">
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
          {pawnPickerSlot}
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
          <div className="hs-tr-theme-pills">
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
    const lobbyTheme =
      cardRoom.room?.driverState?.board.theme ??
      inferThemeFromSeatPawns(cardRoom.room?.seats.map((s) => s.pawnId) ?? [], options.theme);
    const lobbyThemeMeta = getThemeMeta(lobbyTheme);
    return (
      <div className="hs-bt-setup-screen hs-bt-setup-screen-wide">
        <CardTableLobby
          title="Wonder Trail"
          room={cardRoom.room}
          connectionStatus={cardRoom.connectionStatus}
          isGuest={isGuest}
          pawnOptions={lobbyThemeMeta.pawns}
          renderPawnPreview={(pawnId) => <TrailPawnBadge pawnId={pawnId} size={30} />}
          onSelectPawn={(pawnId, seatIndex) => cardRoom.selectPawn(pawnId, seatIndex)}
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
        testId="wondertrail-setup"
        title="Wonder Trail"
        defaultDifficulty="easy"
        initialOpponents={['random', 'random', 'random']}
        minOpponents={1}
        maxOpponents={3}
        defaultOpponentCount={2}
        initialMode={launch.mode === 'pass_and_play' ? 'pass_and_play' : 'solo'}
        savedMatch={
          gameState && snapshot && gameState.phase !== 'finished'
            ? {
                modeLabel: localMode === 'pass_and_play' ? 'Pass & Play' : 'Solo vs. CPU',
                progressLabel: `Turn ${gameState.moveCount}`,
                onResume: () => {
                  matchRunIdRef.current += 1;
                  cpuInFlightRef.current = false;
                  setAnimating(false);
                  setScreen('play');
                },
                onDiscard: () => {
                  matchRunIdRef.current += 1;
                  cpuInFlightRef.current = false;
                  setAnimating(false);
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
          pawnOptions: themeMeta.pawns,
          uniquePawns: true,
          renderPawnPreview: (pawnId) => <TrailPawnBadge pawnId={pawnId} size={30} />,
          confirmLabel: 'Start Trail',
          onStartPassAndPlay: (players) => {
            void handleStartPassAndPlay(players);
          },
        }}
        rulesSlot={rulesSlot}
        soloRulesSlot={pawnPickerSlot}
        howToPlay={howToContent}
        errorMsg={errorMsg}
        busy={busy}
        isGuest={isGuest}
        confirmLabel="Start Trail"
        onResetDefaults={() => setOptions(DEFAULT_TRAIL_OPTIONS)}
        onExit={() => services.onExitToLibrary()}
        onStartSolo={(cfg) => {
          void handleStartSolo(cfg);
        }}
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
          Loading Wonder Trail table…
        </p>
      </div>
    );
  }

  const viewerSeat = isOnline ? (cardRoom.room?.viewerSeat ?? 0) : activeSnap.turn;
  const activeSeatObj = activeSnap.seats[activeSnap.turn];
  const isHumanTurn = isOnline
    ? activeSnap.phase === 'playing' && activeSnap.turn === viewerSeat
    : activeSnap.phase === 'playing' && activeSeatObj?.kind === 'human' && !animating && !busy;
  const activeName = activeSeatObj?.displayName ?? `Player ${activeSnap.turn + 1}`;
  const winnerName =
    activeSnap.winnerSeat >= 0
      ? (activeSnap.seats[activeSnap.winnerSeat]?.displayName ?? 'Winner')
      : '';
  const activeBanter = banterQueue.activeBanter;
  const showBanter = Boolean(
    (isOnline || localMode === 'solo') &&
    cardSettings.cpuBanterEnabled &&
    captionsEnabled &&
    activeBanter,
  );

  return (
    <section
      className="hs-tr-shell"
      data-wt-theme={activeSnap.board.theme}
      aria-label="Wonder Trail table"
    >
      <header className="hs-tr-header">
        <div className="hs-tr-header-left">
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
          <h1 className="hs-tr-title">{activeSnap.board.name}</h1>
        </div>

        <div className="hs-tr-header-right">
          <span className="hs-bt-pill hs-bt-pill-accent" data-testid="trail-turn-pill">
            {activeSnap.phase === 'finished' ? `${winnerName} wins!` : `${activeName}'s Turn`}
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

      <div className="hs-tr-roster-wrap">
        <div className="hs-tr-roster" role="list" aria-label="Players">
          {activeSnap.seats.map((seat, idx) => {
            const isActive = activeSnap.phase === 'playing' && activeSnap.turn === idx;
            const pos = activeSnap.positions[idx] ?? -1;
            const trapped = Boolean(activeSnap.stickyTrapped[idx]);
            const cpuMeta =
              seat.kind === 'cpu' && seat.characterId ? getCharacterById(seat.characterId) : null;
            const expression =
              showBanter && activeBanter?.seatIndex === idx
                ? activeBanter.expression
                : isActive
                  ? 'thinking'
                  : 'idle';
            const frameIndex = EXPRESSION_FRAME_INDEX[expression];
            return (
              <div
                key={idx}
                role="listitem"
                data-seat-index={idx}
                ref={(el) => {
                  seatRefs.current[idx] = el;
                }}
                className={`hs-tr-player-chip${isActive ? ' hs-tr-player-active' : ''}`}
                data-active={isActive ? 'true' : 'false'}
                data-testid={`trail-seat-${idx}`}
              >
                {cpuMeta ? (
                  <div className="hs-tr-chip-avatar">
                    <div
                      className="hs-tr-chip-sprite"
                      role="img"
                      aria-label={`${seat.displayName} (${expression})`}
                      data-character-id={cpuMeta.id}
                      data-expression={expression}
                      style={{
                        backgroundImage: `url(${cpuMeta.spriteUrl})`,
                        backgroundPosition: `${frameIndex * 25}% 8%`,
                      }}
                    />
                  </div>
                ) : null}
                <TrailPawnBadge pawnId={activeSnap.seatPawns[idx] ?? 'gingerbread'} size={24} />
                <div className="hs-tr-chip-meta">
                  <span className="hs-tr-chip-name">{seat.displayName}</span>
                  <span className="hs-tr-chip-pos">
                    {trapped
                      ? 'Sticky!'
                      : pos < 0
                        ? 'Start'
                        : `${pos + 1}/${activeSnap.board.finishIndex + 1}`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {showBanter && activeBanter ? (
          <SeatAnchoredBanter
            anchorEl={banterAnchorEl}
            message={activeBanter}
            enabled={Boolean((isOnline || localMode === 'solo') && cardSettings.cpuBanterEnabled)}
            captionsEnabled={captionsEnabled}
            isVoicePlaying={banterQueue.isVoicePlaying}
            preferredSide="below"
            testId="trail-banter-overlay"
            onDismiss={() => banterQueue.dismiss(activeBanter.id)}
          />
        ) : null}
      </div>

      <div className="hs-tr-stage">
        {!isOnline && localMode === 'pass_and_play' && activeSnap.phase === 'playing' ? (
          <div className="hs-tr-handoff-banner" role="status" data-testid="trail-handoff-banner">
            <TrailPawnBadge
              pawnId={activeSnap.seatPawns[activeSnap.turn] ?? 'gingerbread'}
              size={22}
            />
            <span>{activeName}&apos;s turn — tap the deck!</span>
          </div>
        ) : null}

        {statusToast ? (
          <p className="hs-tr-toast" role="status" data-testid="trail-status-toast">
            {statusToast}
          </p>
        ) : null}

        <WonderTrailBoard
          board={activeSnap.board}
          positions={activeSnap.positions}
          activeSeat={activeSnap.phase === 'playing' ? activeSnap.turn : -1}
          seatPawns={activeSnap.seatPawns}
          seatNames={activeSnap.seats.map((s) => s.displayName)}
          stickyTrapped={activeSnap.stickyTrapped}
          stickySpacesEnabled={activeSnap.options.stickySpaces}
          lastMove={activeSnap.lastMove}
          moveSeq={moveSeq}
          instant={fastBots}
          onHopSound={(step) => audio.playTrailHop(step)}
          onShortcutSound={() => audio.playTrailShortcut()}
          onStickySound={() => audio.playTrailSticky()}
          onAnimationDone={() => setAnimating(false)}
        />

        <TrailCardDeck
          deckCount={activeSnap.deckCount}
          lastCard={activeSnap.lastMove?.drawnCard ?? null}
          cardKey={activeSnap.moveCount}
          drawHistory={drawHistory}
          canDraw={isHumanTurn}
          busy={isOnline ? false : busy || animating}
          drawLabel={
            isHumanTurn ? `Tap to Draw — card for ${activeName}` : `Waiting… for ${activeName}`
          }
          onDraw={() => {
            if (isOnline) {
              audio.playCardDraw();
              cardRoom.sendAction({ type: 'draw_card' });
            } else {
              void handleLocalDraw();
            }
          }}
        />
      </div>

      {activeSnap.phase === 'finished' ? (
        <div
          className="hs-tr-victory-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Wonder Trail finished"
        >
          <div className="hs-tr-victory-card">
            <TrailPawnBadge
              pawnId={activeSnap.seatPawns[activeSnap.winnerSeat] ?? 'gingerbread'}
              size={58}
            />
            <h2 className="hs-tr-victory-title">{winnerName} Wins!</h2>
            <p className="hs-tr-victory-sub">
              First to {activeSnap.board.finishName} in {activeSnap.moveCount} turns
            </p>
            <div className="hs-tr-victory-actions">
              <button
                type="button"
                className="hs-bt-btn hs-bt-btn-primary"
                onClick={() => {
                  if (isOnline) {
                    cardRoom.rematch();
                  } else if (localMode === 'pass_and_play') {
                    void handleStartPassAndPlay(
                      activeSnap.seats.map((s, idx) => ({
                        name: s.displayName,
                        pawnId: activeSnap.seatPawns[idx] ?? 'gingerbread',
                      })),
                    );
                  } else {
                    const cpuSeats = activeSnap.seats.slice(1);
                    void handleStartSolo({
                      opponentCount: Math.max(1, cpuSeats.length),
                      difficulty: cpuSeats[0]?.difficulty ?? 'easy',
                      opponents: cpuSeats.map((s) => s.characterId ?? 'random'),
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
                Change Board
              </button>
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
