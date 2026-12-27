import type { ShellServices, SyncSaveTriggerReason } from '@hearthside/game-core';
import { useFocusTrap } from '@hearthside/ui';
import { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { BOARD_SIZE, COL_OF, GRID_SIZE, PEERS, ROW_OF } from '../engine/boardMath';
import {
  DEFAULT_EASY_MIN_CLUES,
  SUDOKU_ENGINE_VERSION,
  computeDailySeed,
  computeOverflowSeed,
  dailyCacheKey,
  getDailyEasyMinClues,
  getDailySymmetryMode,
  parseSudokuLaunchMode,
} from '../engine/daily';
import {
  advanceActiveHint,
  boardToDigitsString,
  createActiveHintFromResponse,
  formatHintTierMessage,
  type ActiveHintState,
  type HintStep,
} from '../engine/hints';
import { createSudokuState, reduceSudoku, sudokuActions } from '../engine/reducer';
import {
  canRedo,
  canUndo,
  countFilledCells,
  getDuplicateConflicts,
  getRemainingDigitCounts,
  getWrongValueCells,
  isBoardFilledWithoutConflicts,
} from '../engine/selectors';
import { detectNewlyCompletedUnits } from '../engine/unitCompletion';
import {
  SUDOKU_STATE_SCHEMA_VERSION,
  deserializeSudokuState,
  extractSudokuSaveSummary,
  serializeSudokuState,
} from '../engine/serialization';
import { getStarterPuzzle, pickNextStarterPuzzle } from '../engine/starterBank';
import {
  SUDOKU_STATS_SCHEMA_VERSION,
  createEmptySudokuStats,
  normalizeSudokuStats,
  recordGameStarted,
  recordGameWon,
  type SudokuProfileStats,
} from '../engine/stats';
import type { PuzzleRecord, SudokuDifficulty, SudokuMode, SudokuState } from '../engine/types';
import { getDefaultSudokuWasmClient, type SudokuWasmClient } from '../wasm/sudokuWasmClient';
import { SudokuBoard } from './SudokuBoard';
import { SudokuControls } from './SudokuControls';
import type { VictoryLeaderboardState } from './SudokuVictoryModal';
import {
  BackIcon,
  NewPuzzleIcon,
  PauseIcon,
  PlayIcon,
  RotatePhoneIcon,
  StatsIcon,
} from './SudokuIcons';
import { formatElapsedTime } from './formatTime';
import './sudoku.css';

const LazySudokuStatsModal = lazy(() =>
  import('./SudokuStatsModal').then((mod) => ({ default: mod.SudokuStatsModal })),
);
const LazySudokuVictoryModal = lazy(() =>
  import('./SudokuVictoryModal').then((mod) => ({ default: mod.SudokuVictoryModal })),
);

export interface SudokuGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClient?: SudokuWasmClient;
}

interface VictorySummary {
  readonly puzzleId: string;
  readonly mode: SudokuMode;
  readonly difficulty: SudokuDifficulty;
  readonly dailyDate?: string;
  readonly elapsedMs: number;
  readonly hintsUsed: number;
  readonly isNewPersonalBest: boolean;
  readonly leaderboardState?: VictoryLeaderboardState;
}

function formatDifficultyLabel(difficulty: SudokuDifficulty): string {
  switch (difficulty) {
    case 'easy':
      return 'Easy';
    case 'medium':
      return 'Medium';
    case 'hard':
      return 'Hard';
  }
}

function moveSelectedCell(current: number | null, key: string): number | null {
  if (current === null) {
    return 0;
  }
  const row = ROW_OF[current] ?? 0;
  const col = COL_OF[current] ?? 0;
  switch (key) {
    case 'ArrowUp':
      return ((row + GRID_SIZE - 1) % GRID_SIZE) * GRID_SIZE + col;
    case 'ArrowDown':
      return ((row + 1) % GRID_SIZE) * GRID_SIZE + col;
    case 'ArrowLeft':
      return row * GRID_SIZE + ((col + GRID_SIZE - 1) % GRID_SIZE);
    case 'ArrowRight':
      return row * GRID_SIZE + ((col + 1) % GRID_SIZE);
    default:
      return current;
  }
}

function formatUnitCompletionAnnouncement(
  rows: readonly number[],
  cols: readonly number[],
  boxes: readonly number[],
): string {
  const parts: string[] = [];
  for (const r of rows) parts.push(`Row ${r + 1}`);
  for (const c of cols) parts.push(`Column ${c + 1}`);
  for (const b of boxes) parts.push(`Box ${b + 1}`);
  return parts.length > 0 ? `Completed ${parts.join(', ')}.` : '';
}

function isEditableElementFocused(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

export function SudokuGame({ services, initialMode, wasmClient }: SudokuGameProps) {
  const h2h = services.headToHead;
  const isH2H = Boolean(h2h);
  const h2hRoom = h2h?.room ?? null;
  const h2hRoomState = h2hRoom?.state ?? null;
  const h2hPuzzle = h2hRoom?.puzzle ?? null;
  const h2hPuzzleId = h2hPuzzle?.puzzleId ?? null;
  const h2hPuzzleRef = useRef(h2hPuzzle);
  h2hPuzzleRef.current = h2hPuzzle;
  const h2hMatchNumber = h2hRoom?.matchNumber ?? 0;
  const h2hLocalPlayer = h2hRoom
    ? (h2hRoom.players.find((p) => p.profileId === h2h?.localRemoteProfileId) ?? null)
    : null;
  const isH2HCountdown = isH2H && h2hRoom?.state === 'countdown';
  const isH2HFinished =
    isH2H &&
    (h2hLocalPlayer?.status === 'finished' ||
      h2hLocalPlayer?.status === 'forfeited' ||
      h2hRoom?.state === 'finished');
  const hintsDisabledInH2H = isH2H && !(h2hPuzzle?.hintsAllowed ?? h2hRoom?.hintsAllowed ?? false);

  const launch = parseSudokuLaunchMode(initialMode);
  const mode = isH2H ? 'standard' : launch.mode;
  const difficulty: SudokuDifficulty =
    h2hPuzzle?.difficulty ?? h2hRoom?.difficulty ?? launch.difficulty;
  const dailyDate = isH2H ? undefined : launch.dailyDate;
  const slot = h2h ? `h2h:${h2h.roomCode}` : launch.slot;
  const effectiveWasm = wasmClient ?? getDefaultSudokuWasmClient();

  const [state, setState] = useState<SudokuState>(() =>
    createSudokuState(getStarterPuzzle(difficulty, 0), { mode, dailyDate }),
  );
  const [loaded, setLoaded] = useState(false);
  const [generatingPuzzle, setGeneratingPuzzle] = useState(!isH2H && mode === 'daily');
  const [h2hNowMs, setH2hNowMs] = useState(() => Date.now());
  const [h2hSubmitting, setH2hSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmNewPuzzle, setConfirmNewPuzzle] = useState(false);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);
  const [activeHint, setActiveHint] = useState<ActiveHintState>({ kind: 'idle' });
  const [stats, setStats] = useState<SudokuProfileStats>(createEmptySudokuStats);
  const [statsOpen, setStatsOpen] = useState(false);
  const [victorySummary, setVictorySummary] = useState<VictorySummary | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [popEffect, setPopEffect] = useState<{
    readonly cells: ReadonlySet<number>;
    readonly seq: number;
  } | null>(null);
  const [unitSweepEffect, setUnitSweepEffect] = useState<{
    readonly delayByCell: Readonly<Record<number, number>>;
    readonly seq: number;
  } | null>(null);
  const [nudgeEffect, setNudgeEffect] = useState<{
    readonly cells: ReadonlySet<number>;
    readonly seq: number;
  } | null>(null);
  const [victoryRippleActive, setVictoryRippleActive] = useState(false);

  const confirmDialogRef = useRef<HTMLDivElement>(null);
  const confirmTitleId = useId();
  const newPuzzleBtnRef = useRef<HTMLButtonElement>(null);
  const statsButtonRef = useRef<HTMLButtonElement>(null);
  const pauseButtonRef = useRef<HTMLButtonElement>(null);
  const pauseResumeBtnRef = useRef<HTMLButtonElement>(null);
  const prevPausedRef = useRef(false);

  useFocusTrap(confirmDialogRef, {
    active: confirmNewPuzzle,
    onEscape: () => setConfirmNewPuzzle(false),
    returnFocusRef: newPuzzleBtnRef,
  });

  const effectSeqRef = useRef(0);
  const effectTimersRef = useRef<{
    pop: ReturnType<typeof setTimeout> | null;
    sweep: ReturnType<typeof setTimeout> | null;
    nudge: ReturnType<typeof setTimeout> | null;
  }>({ pop: null, sweep: null, nudge: null });

  const stateRef = useRef(state);
  stateRef.current = state;

  const servicesRef = useRef(services);
  servicesRef.current = services;

  const wasmRef = useRef(effectiveWasm);
  wasmRef.current = effectiveWasm;

  const lastCompletedIdRef = useRef<string | null>(null);
  const completedIdsRef = useRef<Set<string>>(new Set());
  const hintRequestSeqRef = useRef(0);
  const overflowCountRef = useRef(0);
  const lastSelectedCellRef = useRef<number | null>(null);
  const puzzleStartedAtRef = useRef<string>(new Date().toISOString());
  const h2hClockOffsetRef = useRef(0);
  const lastSubmittedGridRef = useRef<string | null>(null);
  const h2hWonPuzzleIdRef = useRef<string | null>(null);

  const clearMotionEffects = useCallback(() => {
    const timers = effectTimersRef.current;
    if (timers.pop) {
      clearTimeout(timers.pop);
      timers.pop = null;
    }
    if (timers.sweep) {
      clearTimeout(timers.sweep);
      timers.sweep = null;
    }
    if (timers.nudge) {
      clearTimeout(timers.nudge);
      timers.nudge = null;
    }
    setPopEffect(null);
    setUnitSweepEffect(null);
    setNudgeEffect(null);
  }, []);

  const triggerPop = useCallback((cells: readonly number[]) => {
    if (cells.length === 0) return;
    if (effectTimersRef.current.pop) {
      clearTimeout(effectTimersRef.current.pop);
    }
    effectSeqRef.current += 1;
    setPopEffect({ cells: new Set(cells), seq: effectSeqRef.current });
    effectTimersRef.current.pop = setTimeout(() => {
      effectTimersRef.current.pop = null;
      setPopEffect(null);
    }, 180);
  }, []);

  const triggerUnitSweep = useCallback((delayByCell: Readonly<Record<number, number>>) => {
    if (effectTimersRef.current.sweep) {
      clearTimeout(effectTimersRef.current.sweep);
    }
    effectSeqRef.current += 1;
    setUnitSweepEffect({ delayByCell, seq: effectSeqRef.current });
    effectTimersRef.current.sweep = setTimeout(() => {
      effectTimersRef.current.sweep = null;
      setUnitSweepEffect(null);
    }, 700);
  }, []);

  const triggerNudge = useCallback((cells: readonly number[]) => {
    if (cells.length === 0) return;
    if (effectTimersRef.current.nudge) {
      clearTimeout(effectTimersRef.current.nudge);
    }
    effectSeqRef.current += 1;
    setNudgeEffect({ cells: new Set(cells), seq: effectSeqRef.current });
    effectTimersRef.current.nudge = setTimeout(() => {
      effectTimersRef.current.nudge = null;
      setNudgeEffect(null);
    }, 260);
  }, []);

  useEffect(() => {
    const timers = effectTimersRef.current;
    return () => {
      if (timers.pop) clearTimeout(timers.pop);
      if (timers.sweep) clearTimeout(timers.sweep);
      if (timers.nudge) clearTimeout(timers.nudge);
    };
  }, []);

  useEffect(() => {
    const wasPaused = prevPausedRef.current;
    prevPausedRef.current = state.paused;
    if (wasPaused === state.paused) {
      return;
    }
    if (state.paused) {
      setAnnouncement('Game paused. Board hidden and timer stopped.');
      pauseResumeBtnRef.current?.focus({ preventScroll: true });
    } else {
      setAnnouncement('Game resumed.');
      if (document.activeElement === document.body || document.activeElement === null) {
        pauseButtonRef.current?.focus({ preventScroll: true });
      }
    }
  }, [state.paused]);

  const persistSave = useCallback(
    async (snapshot: SudokuState, reason: SyncSaveTriggerReason = 'move') => {
      if (snapshot.completed) {
        return;
      }
      const modeLabel = isH2H
        ? `Race · ${formatDifficultyLabel(difficulty)}`
        : mode === 'daily' && dailyDate
          ? `Daily · ${formatDifficultyLabel(difficulty)}`
          : formatDifficultyLabel(difficulty);
      const summary = extractSudokuSaveSummary(snapshot);
      await servicesRef.current.storage.saveGame<string>({
        schemaVersion: SUDOKU_STATE_SCHEMA_VERSION,
        profileId: servicesRef.current.activeProfile.id,
        gameId: 'sudoku',
        slot,
        updatedAt: new Date().toISOString(),
        summary: {
          elapsedMs: summary.elapsedMs,
          label: modeLabel,
          puzzleId: summary.puzzleId,
          completed: summary.completed,
          filledCells: summary.filledCells,
        },
        payload: serializeSudokuState(snapshot),
      });
      if (!isH2H) {
        void servicesRef.current.sync?.notifyGameSaved(slot, reason);
      }
    },
    [difficulty, isH2H, mode, dailyDate, slot],
  );

  const emitPuzzleAttemptStarted = useCallback(
    (puzzle: PuzzleRecord, puzzleMode: SudokuMode, puzzleDailyDate?: string) => {
      const startedAt = new Date().toISOString();
      puzzleStartedAtRef.current = startedAt;
      void servicesRef.current.sync?.recordPuzzleAttempt({
        gameId: 'sudoku',
        puzzleId: puzzle.id,
        difficulty: puzzle.difficulty,
        mode: puzzleMode,
        ...(puzzleDailyDate ? { dailyDate: puzzleDailyDate } : {}),
        status: 'started',
        elapsedMs: 0,
        hintsUsed: 0,
        startedAt,
      });
    },
    [],
  );

  const incrementStartedStats = useCallback(async () => {
    try {
      const existing = await servicesRef.current.storage.loadStats();
      const base = existing ? normalizeSudokuStats(existing.stats) : createEmptySudokuStats();
      const updated = recordGameStarted(base, difficulty);
      setStats(updated);
      await servicesRef.current.storage.saveStats({
        schemaVersion: SUDOKU_STATS_SCHEMA_VERSION,
        profileId: servicesRef.current.activeProfile.id,
        gameId: 'sudoku',
        updatedAt: new Date().toISOString(),
        stats: updated,
      });
    } catch {
      // Non-fatal if IndexedDB stats write is temporarily unavailable.
    }
  }, [difficulty]);

  const resolveNextStandardPuzzle = useCallback(
    async (excludeIds: ReadonlySet<string>): Promise<PuzzleRecord> => {
      const fromBank = pickNextStarterPuzzle(difficulty, excludeIds);
      if (fromBank) {
        return fromBank;
      }

      if (servicesRef.current.puzzleSync) {
        try {
          const fromServerBank =
            await servicesRef.current.puzzleSync.pickCachedBankPuzzle<PuzzleRecord>(
              difficulty,
              excludeIds,
            );
          if (fromServerBank && !excludeIds.has(fromServerBank.id)) {
            return fromServerBank;
          }
        } catch {
          // Fall through seamlessly to local WASM overflow generation.
        }
      }

      for (let attempt = 0; attempt < 10; attempt += 1) {
        const seed = computeOverflowSeed(difficulty, overflowCountRef.current);
        overflowCountRef.current += 1;
        const generated = await wasmRef.current.generatePuzzle(
          seed,
          difficulty,
          'mixed',
          DEFAULT_EASY_MIN_CLUES,
        );
        if (!excludeIds.has(generated.id)) {
          return generated;
        }
      }
      return getStarterPuzzle(difficulty, 0);
    },
    [difficulty],
  );

  // Load stats, saved slot, cached/generated Daily Puzzle, or starter-bank puzzle on mount.
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        if (isH2H) {
          const currentH2HPuzzle = h2hPuzzleRef.current;
          if (!currentH2HPuzzle) {
            setGeneratingPuzzle(true);
            return;
          }
          lastSubmittedGridRef.current = null;
          setH2hSubmitting(false);
          setVictoryRippleActive(false);
          setCheckMessage(null);
          const existingSave = await services.storage.loadSave<string>(slot);
          if (!active) {
            return;
          }
          if (existingSave) {
            try {
              const restored = deserializeSudokuState(existingSave.payload);
              if (restored.puzzle.id === currentH2HPuzzle.puzzleId) {
                const unpaused = restored.paused
                  ? reduceSudoku(restored, sudokuActions.setPaused(false))
                  : restored;
                setState(unpaused);
                setGeneratingPuzzle(false);
                setLoaded(true);
                servicesRef.current.headToHead?.reportProgress(countFilledCells(unpaused.cells));
                return;
              }
            } catch {
              // Fall through cleanly to fresh board for this H2H match puzzle.
            }
          }

          const matchPuzzle: PuzzleRecord = {
            id: currentH2HPuzzle.puzzleId,
            seed: 0,
            engineVersion: SUDOKU_ENGINE_VERSION,
            difficulty: currentH2HPuzzle.difficulty,
            techniquesRequired: [],
            clues: currentH2HPuzzle.clues,
            solution: '',
          };
          const fresh = createSudokuState(matchPuzzle, { mode: 'standard' });
          setState(fresh);
          setGeneratingPuzzle(false);
          setLoaded(true);
          void persistSave(fresh, 'pause');
          servicesRef.current.headToHead?.reportProgress(countFilledCells(fresh.cells));
          return;
        }

        const [completedRecords, existingStats, existingSave] = await Promise.all([
          services.storage.listCompletedPuzzles(),
          services.storage.loadStats(),
          services.storage.loadSave<string>(slot),
        ]);
        if (!active) {
          return;
        }

        const completedSet = new Set(completedRecords.map((r) => r.puzzleId));
        completedIdsRef.current = completedSet;
        if (existingStats) {
          setStats(normalizeSudokuStats(existingStats.stats));
        }

        if (existingSave) {
          try {
            const restored = deserializeSudokuState(existingSave.payload);
            if (!restored.completed) {
              puzzleStartedAtRef.current = existingSave.updatedAt;
              setState(restored);
              setGeneratingPuzzle(false);
              setLoaded(true);
              return;
            }
          } catch {
            // Fall through to fresh puzzle creation if save payload is invalid.
          }
        }

        if (mode === 'daily' && dailyDate) {
          setGeneratingPuzzle(true);
          const cacheKey = dailyCacheKey(dailyDate, difficulty);
          let puzzle = await services.storage.loadCachedPuzzle<PuzzleRecord>(cacheKey);
          if (!active) {
            return;
          }
          if (!puzzle && services.puzzleSync) {
            try {
              puzzle = await services.puzzleSync.fetchDailyPuzzle<PuzzleRecord>(
                dailyDate,
                difficulty,
              );
              if (!active) {
                return;
              }
              if (puzzle) {
                await services.storage.saveCachedPuzzle(cacheKey, puzzle);
              }
            } catch {
              puzzle = null;
            }
          }
          if (!puzzle) {
            const seed = computeDailySeed(dailyDate, difficulty);
            puzzle = await wasmRef.current.generatePuzzle(
              seed,
              difficulty,
              getDailySymmetryMode(dailyDate),
              getDailyEasyMinClues(dailyDate),
            );
            if (!active) {
              return;
            }
            await services.storage.saveCachedPuzzle(cacheKey, puzzle);
          }
          setState(createSudokuState(puzzle, { mode: 'daily', dailyDate }));
          setGeneratingPuzzle(false);
          setLoaded(true);
          emitPuzzleAttemptStarted(puzzle, 'daily', dailyDate);
          void incrementStartedStats();
          return;
        }

        void services.puzzleSync?.requestBankTopUp?.(difficulty, completedSet);

        const bankPuzzle = pickNextStarterPuzzle(difficulty, completedSet);
        if (bankPuzzle) {
          setState(createSudokuState(bankPuzzle, { mode: 'standard' }));
          setGeneratingPuzzle(false);
          setLoaded(true);
          emitPuzzleAttemptStarted(bankPuzzle, 'standard');
          void incrementStartedStats();
          return;
        }

        setGeneratingPuzzle(true);
        const overflowPuzzle = await resolveNextStandardPuzzle(completedSet);
        if (!active) {
          return;
        }
        setState(createSudokuState(overflowPuzzle, { mode: 'standard' }));
        setGeneratingPuzzle(false);
        setLoaded(true);
        emitPuzzleAttemptStarted(overflowPuzzle, 'standard');
        void incrementStartedStats();
      } catch (err: unknown) {
        if (!active) {
          return;
        }
        setGeneratingPuzzle(false);
        setLoadError(err instanceof Error ? err.message : 'Unable to initialize puzzle.');
        setLoaded(true);
      }
    }

    void init();
    return () => {
      active = false;
    };
  }, [
    difficulty,
    isH2H,
    h2hPuzzleId,
    h2hMatchNumber,
    mode,
    dailyDate,
    slot,
    services.storage,
    emitPuzzleAttemptStarted,
    incrementStartedStats,
    persistSave,
    resolveNextStandardPuzzle,
  ]);

  // Keep server-synced clock fresh for H2H countdown and elapsed race timer.
  useEffect(() => {
    if (!h2hRoom?.serverTime) {
      return;
    }
    const parsed = Date.parse(h2hRoom.serverTime);
    if (Number.isFinite(parsed)) {
      h2hClockOffsetRef.current = parsed - Date.now();
    }
  }, [h2hRoom?.serverTime]);

  useEffect(() => {
    if (!isH2H || !h2hRoomState) {
      return;
    }
    const shouldTick =
      h2hRoomState === 'countdown' || (h2hRoomState === 'playing' && !isH2HFinished);
    if (!shouldTick) {
      return;
    }
    setH2hNowMs(Date.now() + h2hClockOffsetRef.current);
    const intervalMs = h2hRoomState === 'countdown' ? 150 : 500;
    const timer = window.setInterval(() => {
      setH2hNowMs(Date.now() + h2hClockOffsetRef.current);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isH2H, h2hRoomState, isH2HFinished]);

  // Win celebration when server confirms local H2H finish.
  useEffect(() => {
    if (!isH2H || !h2hPuzzleId || h2hLocalPlayer?.status !== 'finished') {
      return;
    }
    setH2hSubmitting(false);
    if (h2hWonPuzzleIdRef.current !== h2hPuzzleId) {
      h2hWonPuzzleIdRef.current = h2hPuzzleId;
      setActiveHint({ kind: 'idle' });
      setCheckMessage(null);
      setVictoryRippleActive(true);
      servicesRef.current.audio.playSfx('win');
      setAnnouncement('Race finished! Checking standings.');
    }
  }, [isH2H, h2hPuzzleId, h2hLocalPlayer?.status]);

  // Surface server invalid_solution errors cleanly without getting stuck submitting.
  useEffect(() => {
    if (!isH2H || !h2h?.lastError) {
      return;
    }
    setH2hSubmitting(false);
    if (h2h.lastError.code === 'invalid_solution') {
      servicesRef.current.audio.playSfx('conflict');
      setCheckMessage('That solution is not right yet — check for mistakes.');
      setAnnouncement('Submitted solution was incorrect. Check your entries.');
    } else {
      setCheckMessage(h2h.lastError.message);
    }
  }, [isH2H, h2h?.lastError]);

  // Report spoiler-free progress and auto-submit completed conflict-free boards during H2H play.
  useEffect(() => {
    if (!isH2H || !loaded || !h2hRoom || h2hRoom.state !== 'playing' || isH2HFinished) {
      return;
    }
    h2h?.reportProgress(countFilledCells(state.cells));
    if (isBoardFilledWithoutConflicts(state.cells)) {
      const solutionGrid = boardToDigitsString(state.cells);
      if (solutionGrid !== lastSubmittedGridRef.current) {
        lastSubmittedGridRef.current = solutionGrid;
        setH2hSubmitting(true);
        h2h?.submitSolution(solutionGrid);
      }
    } else {
      lastSubmittedGridRef.current = null;
    }
  }, [isH2H, loaded, h2hRoom, isH2HFinished, state.cells, h2h]);

  // 1-second timer tick while actively playing solo.
  useEffect(() => {
    if (isH2H || !loaded || generatingPuzzle || state.paused || state.completed) {
      return;
    }
    const timer = window.setInterval(() => {
      setState((prev) => reduceSudoku(prev, sudokuActions.tickTimer(1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isH2H, loaded, generatingPuzzle, state.paused, state.completed]);

  // Auto-save every 10 seconds while active.
  useEffect(() => {
    if (!loaded || generatingPuzzle || state.paused || state.completed || isH2HFinished) {
      return;
    }
    const saver = window.setInterval(() => {
      void persistSave(stateRef.current);
    }, 10_000);
    return () => window.clearInterval(saver);
  }, [loaded, generatingPuzzle, state.paused, state.completed, isH2HFinished, persistSave]);

  // Auto-pause (solo only) and persist when the browser tab becomes hidden (never on window.blur).
  useEffect(() => {
    function handleVisibilityChange() {
      if (!document.hidden || stateRef.current.completed) {
        return;
      }
      if (isH2H) {
        void persistSave(stateRef.current, 'visibility');
        return;
      }
      if (!stateRef.current.paused) {
        const pausedState = reduceSudoku(stateRef.current, sudokuActions.setPaused(true));
        setState(pausedState);
        void persistSave(pausedState, 'visibility');
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isH2H, persistSave]);

  // Handle solo puzzle completion transition (win SFX, completion record, stats update, Victory modal).
  useEffect(() => {
    if (isH2H || !loaded || generatingPuzzle || !state.completed) {
      return;
    }
    if (lastCompletedIdRef.current === state.puzzle.id) {
      return;
    }
    lastCompletedIdRef.current = state.puzzle.id;
    completedIdsRef.current.add(state.puzzle.id);

    setActiveHint({ kind: 'idle' });
    setCheckMessage(null);
    setUnitSweepEffect(null);
    setNudgeEffect(null);
    setVictoryRippleActive(true);
    setAnnouncement(`Puzzle solved in ${formatElapsedTime(state.elapsedMs)}!`);
    servicesRef.current.audio.playSfx('win');

    const snapshot = state;
    async function finalizeWin() {
      let isNewPersonalBest = false;
      const completedAt = new Date().toISOString();
      const solutionGrid = snapshot.cells.map((cell) => String(cell.value)).join('');

      try {
        const existingStats = await servicesRef.current.storage.loadStats();
        const base = existingStats
          ? normalizeSudokuStats(existingStats.stats)
          : createEmptySudokuStats();
        const result = recordGameWon(base, {
          difficulty: snapshot.puzzle.difficulty,
          mode: snapshot.mode,
          dailyDate: snapshot.dailyDate,
          elapsedMs: snapshot.elapsedMs,
          hintsUsed: snapshot.hintsUsed,
        });
        isNewPersonalBest = result.isNewPersonalBest;
        setStats(result.stats);

        await servicesRef.current.storage.saveStats({
          schemaVersion: SUDOKU_STATS_SCHEMA_VERSION,
          profileId: servicesRef.current.activeProfile.id,
          gameId: 'sudoku',
          updatedAt: completedAt,
          stats: result.stats,
        });
      } catch {
        // Proceed with victory modal even if stats persistence fails.
      }

      try {
        await servicesRef.current.storage.recordCompletedPuzzle({
          profileId: servicesRef.current.activeProfile.id,
          gameId: 'sudoku',
          puzzleId: snapshot.puzzle.id,
          difficulty: snapshot.puzzle.difficulty,
          mode: snapshot.mode,
          dailyDate: snapshot.dailyDate,
          completedAt,
          elapsedMs: snapshot.elapsedMs,
          hintsUsed: snapshot.hintsUsed,
        });
        await servicesRef.current.sync?.recordPuzzleAttempt({
          gameId: 'sudoku',
          puzzleId: snapshot.puzzle.id,
          difficulty: snapshot.puzzle.difficulty,
          mode: snapshot.mode,
          ...(snapshot.dailyDate ? { dailyDate: snapshot.dailyDate } : {}),
          status: 'completed',
          elapsedMs: snapshot.elapsedMs,
          hintsUsed: snapshot.hintsUsed,
          startedAt: puzzleStartedAtRef.current,
          completedAt,
        });
        await servicesRef.current.storage.deleteSave(slot);
      } catch {
        // Ignore non-fatal storage cleanup errors.
      }

      setVictorySummary({
        puzzleId: snapshot.puzzle.id,
        mode: snapshot.mode,
        difficulty: snapshot.puzzle.difficulty,
        dailyDate: snapshot.dailyDate,
        elapsedMs: snapshot.elapsedMs,
        hintsUsed: snapshot.hintsUsed,
        isNewPersonalBest,
      });

      const syncSvc = servicesRef.current.sync;
      if (syncSvc) {
        void Promise.resolve(syncSvc.notifyGameSaved(slot, 'complete')).catch(() => {});
      }

      const leaderboardSvc = servicesRef.current.leaderboards;
      if (leaderboardSvc) {
        void leaderboardSvc
          .submitResult({
            puzzleId: snapshot.puzzle.id,
            mode: snapshot.mode,
            ...(snapshot.dailyDate ? { dailyDate: snapshot.dailyDate } : {}),
            difficulty: snapshot.puzzle.difficulty,
            solutionGrid,
            elapsedMs: snapshot.elapsedMs,
            hintsUsed: snapshot.hintsUsed,
            completedAt,
          })
          .then((outcome) => {
            if (lastCompletedIdRef.current !== snapshot.puzzle.id) {
              return;
            }
            if (outcome.status === 'submitted') {
              setVictorySummary((prev) =>
                prev && prev.puzzleId === snapshot.puzzle.id
                  ? {
                      ...prev,
                      leaderboardState: {
                        kind: 'submitted',
                        rank: outcome.result.rank,
                        total: outcome.result.totalEntries,
                      },
                    }
                  : prev,
              );
            } else if (outcome.status === 'queued') {
              setVictorySummary((prev) =>
                prev && prev.puzzleId === snapshot.puzzle.id
                  ? { ...prev, leaderboardState: { kind: 'queued' } }
                  : prev,
              );
            }
          })
          .catch(() => {
            // Submission failure is non-fatal; offline queue remains untouched.
          });
      }
    }

    void finalizeWin();
  }, [loaded, generatingPuzzle, state, slot]);

  const clearTransientHint = useCallback(() => {
    hintRequestSeqRef.current += 1;
    setActiveHint((prev) => (prev.kind === 'idle' ? prev : { kind: 'idle' }));
  }, []);

  const applyAndSave = useCallback(
    (next: SudokuState, reason: SyncSaveTriggerReason = 'move') => {
      setState(next);
      void persistSave(next, reason);
    },
    [persistSave],
  );

  const handleSelectCell = useCallback((cell: number) => {
    if (lastSelectedCellRef.current !== cell && stateRef.current.selectedCell !== cell) {
      servicesRef.current.audio.playSfx('tap');
    }
    lastSelectedCellRef.current = cell;
    setState((prev) =>
      prev.selectedCell === cell ? prev : reduceSudoku(prev, sudokuActions.selectCell(cell)),
    );
  }, []);

  const handleDigitInput = useCallback(
    (digit: number) => {
      const current = stateRef.current;
      const cell = current.selectedCell;
      if (
        current.paused ||
        current.completed ||
        generatingPuzzle ||
        isH2HCountdown ||
        isH2HFinished ||
        cell === null
      ) {
        return;
      }
      const targetCell = current.cells[cell];
      if (!targetCell || targetCell.given) {
        return;
      }

      if (current.notesMode && targetCell.value === 0) {
        const next = reduceSudoku(current, sudokuActions.toggleNote(cell, digit));
        if (next !== current) {
          servicesRef.current.audio.playSfx('note');
          setCheckMessage(null);
          clearTransientHint();
          applyAndSave(next);
        }
        return;
      }

      const next = reduceSudoku(current, sudokuActions.placeDigit(cell, digit));
      if (next !== current) {
        triggerPop([cell]);

        const conflictSet = servicesRef.current.settings.sudoku.flagDuplicateConflicts
          ? new Set(getDuplicateConflicts(next.cells))
          : new Set<number>();
        const wrongSet = servicesRef.current.settings.sudoku.flagWrongValues
          ? new Set(getWrongValueCells(next.cells, next.puzzle.solution))
          : new Set<number>();
        const hasFlaggedConflict = conflictSet.has(cell);
        const hasFlaggedWrong = wrongSet.has(cell);

        if (hasFlaggedConflict || hasFlaggedWrong) {
          const nudged = new Set<number>([cell]);
          if (hasFlaggedConflict) {
            for (const peerIdx of PEERS[cell] ?? []) {
              if (next.cells[peerIdx]?.value === digit && conflictSet.has(peerIdx)) {
                nudged.add(peerIdx);
              }
            }
          }
          triggerNudge(Array.from(nudged));
          if (!next.completed) {
            servicesRef.current.audio.playSfx('conflict');
            const rowNum = (ROW_OF[cell] ?? 0) + 1;
            const colNum = (COL_OF[cell] ?? 0) + 1;
            setAnnouncement(
              hasFlaggedConflict
                ? `Duplicate conflict at Row ${rowNum}, Column ${colNum}.`
                : `Wrong value at Row ${rowNum}, Column ${colNum}.`,
            );
          }
        } else if (!next.completed) {
          const newlyCompleted = detectNewlyCompletedUnits(current.cells, next.cells, [cell]);
          if (newlyCompleted.cells.length > 0) {
            triggerUnitSweep(newlyCompleted.delayByCell);
            servicesRef.current.audio.playSfx('unitComplete');
            setAnnouncement(
              formatUnitCompletionAnnouncement(
                newlyCompleted.rows,
                newlyCompleted.cols,
                newlyCompleted.boxes,
              ),
            );
          } else {
            servicesRef.current.audio.playSfx('place');
          }
        }

        setCheckMessage(null);
        clearTransientHint();
        applyAndSave(next);
      }
    },
    [
      applyAndSave,
      clearTransientHint,
      generatingPuzzle,
      isH2HCountdown,
      isH2HFinished,
      triggerNudge,
      triggerPop,
      triggerUnitSweep,
    ],
  );

  const handleErase = useCallback(() => {
    const current = stateRef.current;
    if (
      current.paused ||
      current.completed ||
      generatingPuzzle ||
      isH2HCountdown ||
      isH2HFinished ||
      current.selectedCell === null
    ) {
      return;
    }
    const next = reduceSudoku(current, sudokuActions.clearCell(current.selectedCell));
    if (next !== current) {
      servicesRef.current.audio.playSfx('erase');
      setCheckMessage(null);
      clearTransientHint();
      applyAndSave(next);
    }
  }, [applyAndSave, clearTransientHint, generatingPuzzle, isH2HCountdown, isH2HFinished]);

  const handleUndo = useCallback(() => {
    const current = stateRef.current;
    const next = reduceSudoku(current, sudokuActions.undo());
    if (next !== current) {
      servicesRef.current.audio.playSfx('tap');
      setCheckMessage(null);
      setUnitSweepEffect(null);
      setNudgeEffect(null);
      clearTransientHint();
      applyAndSave(next);
    }
  }, [applyAndSave, clearTransientHint]);

  const handleRedo = useCallback(() => {
    const current = stateRef.current;
    const next = reduceSudoku(current, sudokuActions.redo());
    if (next !== current) {
      servicesRef.current.audio.playSfx('tap');
      setCheckMessage(null);
      setUnitSweepEffect(null);
      setNudgeEffect(null);
      clearTransientHint();
      applyAndSave(next);
    }
  }, [applyAndSave, clearTransientHint]);

  const handleToggleNotesMode = useCallback(() => {
    servicesRef.current.audio.playSfx('tap');
    setState((prev) => reduceSudoku(prev, sudokuActions.toggleNotesMode()));
  }, []);

  const handleToggleAutoShow = useCallback(() => {
    servicesRef.current.audio.playSfx('tap');
    const next = reduceSudoku(stateRef.current, sudokuActions.toggleAutoShow());
    applyAndSave(next);
  }, [applyAndSave]);

  const handleTogglePause = useCallback(() => {
    if (isH2H) {
      return;
    }
    const current = stateRef.current;
    if (current.completed || generatingPuzzle) {
      return;
    }
    servicesRef.current.audio.playSfx('tap');
    const next = reduceSudoku(current, sudokuActions.setPaused(!current.paused));
    applyAndSave(next, 'pause');
  }, [applyAndSave, generatingPuzzle, isH2H]);

  const handleCheckBoard = useCallback(() => {
    const current = stateRef.current;
    if (
      current.paused ||
      current.completed ||
      generatingPuzzle ||
      isH2HCountdown ||
      isH2HFinished
    ) {
      return;
    }
    if (current.puzzle.solution.length !== BOARD_SIZE) {
      const conflicts = getDuplicateConflicts(current.cells);
      if (conflicts.length === 0) {
        servicesRef.current.audio.playSfx('tap');
        const okMsg = 'No duplicate peer conflicts found so far.';
        setCheckMessage(okMsg);
        setAnnouncement(okMsg);
      } else {
        triggerNudge(conflicts);
        servicesRef.current.audio.playSfx('conflict');
        const conflictMsg = `${conflicts.length} conflicting ${
          conflicts.length === 1 ? 'cell' : 'cells'
        } highlighted.`;
        setCheckMessage(conflictMsg);
        setAnnouncement(conflictMsg);
      }
      return;
    }
    const next = reduceSudoku(current, sudokuActions.checkBoard());
    setState(next);
    if (next.checkedWrongCells.length === 0) {
      servicesRef.current.audio.playSfx('tap');
      const okMsg = 'Everything entered so far matches the solution!';
      setCheckMessage(okMsg);
      setAnnouncement(okMsg);
    } else {
      triggerNudge(next.checkedWrongCells);
      servicesRef.current.audio.playSfx('conflict');
      const wrongMsg = `${next.checkedWrongCells.length} wrong ${
        next.checkedWrongCells.length === 1 ? 'entry' : 'entries'
      } highlighted.`;
      setCheckMessage(wrongMsg);
      setAnnouncement(wrongMsg);
    }
  }, [generatingPuzzle, isH2HCountdown, isH2HFinished, triggerNudge]);

  const applyHintStep = useCallback(
    (step: HintStep) => {
      const current = stateRef.current;
      const next = reduceSudoku(
        current,
        sudokuActions.applyHintStep(step.placements, step.eliminations),
      );
      if (next !== current) {
        const placedCells = step.placements.map((p) => p.cell);
        if (placedCells.length > 0) {
          triggerPop(placedCells);
        }
        const applyMessage =
          step.placements.length > 0 ? 'Applied hint placement.' : 'Applied hint eliminations.';
        if (!next.completed) {
          const newlyCompleted =
            placedCells.length > 0
              ? detectNewlyCompletedUnits(current.cells, next.cells, placedCells)
              : null;
          if (newlyCompleted && newlyCompleted.cells.length > 0) {
            triggerUnitSweep(newlyCompleted.delayByCell);
            servicesRef.current.audio.playSfx('unitComplete');
            setAnnouncement(
              `${applyMessage} ${formatUnitCompletionAnnouncement(
                newlyCompleted.rows,
                newlyCompleted.cols,
                newlyCompleted.boxes,
              )}`.trim(),
            );
          } else {
            servicesRef.current.audio.playSfx('hint');
            setAnnouncement(applyMessage);
          }
        }
        setActiveHint({ kind: 'idle' });
        setCheckMessage(applyMessage);
        applyAndSave(next);
      } else {
        servicesRef.current.audio.playSfx('tap');
        const noticeMsg =
          'Turn on Auto-Show or add candidate notes to see elimination changes directly on empty cells.';
        setActiveHint({
          kind: 'notice',
          message: noticeMsg,
        });
        setAnnouncement(noticeMsg);
      }
    },
    [applyAndSave, triggerPop, triggerUnitSweep],
  );

  const handleHint = useCallback(async () => {
    const current = stateRef.current;
    if (
      hintsDisabledInH2H ||
      current.paused ||
      current.completed ||
      generatingPuzzle ||
      isH2HCountdown ||
      isH2HFinished
    ) {
      return;
    }

    if (activeHint.kind === 'loading') {
      return;
    }

    if (activeHint.kind === 'step') {
      const { next, shouldApplyStep } = advanceActiveHint(activeHint);
      if (!shouldApplyStep) {
        servicesRef.current.audio.playSfx('tap');
        setActiveHint(next);
        if (next.kind === 'step') {
          const msg = formatHintTierMessage(next.step, next.tier);
          setAnnouncement(`${msg.headline}. ${msg.detail}`);
        }
        return;
      }
      applyHintStep(activeHint.step);
      return;
    }

    const snapshotPuzzleId = current.puzzle.id;
    const snapshotSolution = current.puzzle.solution;
    const snapshotBoardDigits = boardToDigitsString(current.cells);
    const reqId = ++hintRequestSeqRef.current;
    setActiveHint({ kind: 'loading' });

    try {
      const response = await wasmRef.current.nextHint(snapshotBoardDigits, snapshotSolution);
      const latest = stateRef.current;
      if (reqId !== hintRequestSeqRef.current) {
        return;
      }
      if (
        latest.puzzle.id !== snapshotPuzzleId ||
        boardToDigitsString(latest.cells) !== snapshotBoardDigits
      ) {
        setActiveHint((prev) => (prev.kind === 'loading' ? { kind: 'idle' } : prev));
        return;
      }

      const nextHint = createActiveHintFromResponse(response);
      setActiveHint(nextHint);

      if (nextHint.kind === 'step') {
        servicesRef.current.audio.playSfx('hint');
        const msg = formatHintTierMessage(nextHint.step, nextHint.tier);
        setAnnouncement(`${msg.headline}. ${msg.detail}`);
        const recorded = reduceSudoku(latest, sudokuActions.recordHintViewed());
        if (recorded !== latest) {
          applyAndSave(recorded);
        }
      } else if (nextHint.kind === 'issue') {
        servicesRef.current.audio.playSfx('conflict');
        setAnnouncement(
          `${nextHint.status === 'conflict' ? 'Peer conflict found' : 'Wrong entry found'}: ${nextHint.message}`,
        );
      } else {
        servicesRef.current.audio.playSfx('tap');
        if (nextHint.kind === 'notice') {
          setAnnouncement(nextHint.message);
        }
      }
    } catch (err: unknown) {
      if (reqId !== hintRequestSeqRef.current) {
        return;
      }
      const errMsg = err instanceof Error ? err.message : 'Unable to compute hint right now.';
      setActiveHint({
        kind: 'notice',
        message: errMsg,
      });
      setAnnouncement(errMsg);
    }
  }, [
    activeHint,
    applyAndSave,
    applyHintStep,
    generatingPuzzle,
    hintsDisabledInH2H,
    isH2HCountdown,
    isH2HFinished,
  ]);

  const handleClearIssueCell = useCallback(
    (cells: readonly number[]) => {
      const current = stateRef.current;
      const targetIdx = cells.find((idx) => {
        const c = current.cells[idx];
        return Boolean(c && !c.given && c.value !== 0);
      });
      if (targetIdx === undefined) {
        clearTransientHint();
        return;
      }
      let next = reduceSudoku(current, sudokuActions.selectCell(targetIdx));
      next = reduceSudoku(next, sudokuActions.clearCell(targetIdx));
      servicesRef.current.audio.playSfx('erase');
      setCheckMessage(null);
      clearTransientHint();
      applyAndSave(next);
    },
    [applyAndSave, clearTransientHint],
  );

  const startNewPuzzle = useCallback(async () => {
    const current = stateRef.current;
    const exclude = new Set(completedIdsRef.current);
    exclude.add(current.puzzle.id);

    setConfirmNewPuzzle(false);
    setVictorySummary(null);
    setVictoryRippleActive(false);
    setCheckMessage(null);
    clearMotionEffects();
    clearTransientHint();

    let nextPuzzle: PuzzleRecord;
    const bankPuzzle = pickNextStarterPuzzle(difficulty, exclude);
    if (bankPuzzle) {
      nextPuzzle = bankPuzzle;
    } else {
      setGeneratingPuzzle(true);
      try {
        nextPuzzle = await resolveNextStandardPuzzle(exclude);
      } finally {
        setGeneratingPuzzle(false);
      }
    }

    lastCompletedIdRef.current = null;
    lastSelectedCellRef.current = null;
    const fresh = createSudokuState(nextPuzzle, { mode: 'standard' });
    servicesRef.current.audio.playSfx('tap');
    applyAndSave(fresh, 'pause');
    emitPuzzleAttemptStarted(nextPuzzle, 'standard');
    void incrementStartedStats();
  }, [
    difficulty,
    applyAndSave,
    clearMotionEffects,
    clearTransientHint,
    emitPuzzleAttemptStarted,
    incrementStartedStats,
    resolveNextStandardPuzzle,
  ]);

  function handleRequestNewPuzzle() {
    if (state.completed || (state.history.length === 0 && state.elapsedMs === 0)) {
      void startNewPuzzle();
      return;
    }
    services.audio.playSfx('tap');
    setConfirmNewPuzzle(true);
  }

  function handleExit() {
    services.audio.playSfx('tap');
    if (h2h) {
      h2h.leaveMatch();
      return;
    }
    if (!stateRef.current.completed && !generatingPuzzle) {
      void persistSave(stateRef.current, 'pause');
    }
    services.onExitToLibrary();
  }

  // Keyboard shortcuts
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isEditableElementFocused(event.target)) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }

      const mod = event.ctrlKey || event.metaKey;
      const lowerKey = event.key.toLowerCase();

      if (mod && lowerKey === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if (mod && lowerKey === 'y') {
        event.preventDefault();
        handleRedo();
        return;
      }
      if (mod || event.altKey) {
        return;
      }

      if (lowerKey === 'p' || event.key === 'Escape') {
        if (isH2H) {
          return;
        }
        event.preventDefault();
        handleTogglePause();
        return;
      }

      if (
        stateRef.current.paused ||
        stateRef.current.completed ||
        generatingPuzzle ||
        isH2HCountdown ||
        isH2HFinished
      ) {
        return;
      }

      if (event.key.startsWith('Arrow')) {
        event.preventDefault();
        const moved = moveSelectedCell(stateRef.current.selectedCell, event.key);
        if (moved !== null && moved >= 0 && moved < BOARD_SIZE) {
          handleSelectCell(moved);
        }
        return;
      }

      if (event.key >= '1' && event.key <= '9') {
        event.preventDefault();
        handleDigitInput(Number(event.key));
        return;
      }

      if (event.key === 'Backspace' || event.key === 'Delete' || event.key === '0') {
        event.preventDefault();
        handleErase();
        return;
      }

      if (lowerKey === 'n') {
        event.preventDefault();
        handleToggleNotesMode();
        return;
      }

      if (lowerKey === 'a') {
        event.preventDefault();
        handleToggleAutoShow();
        return;
      }

      if (lowerKey === 'h') {
        event.preventDefault();
        void handleHint();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    generatingPuzzle,
    handleDigitInput,
    handleErase,
    handleHint,
    handleRedo,
    handleSelectCell,
    handleToggleAutoShow,
    handleToggleNotesMode,
    handleTogglePause,
    handleUndo,
    isH2H,
    isH2HCountdown,
    isH2HFinished,
  ]);

  const remainingCounts = getRemainingDigitCounts(state.cells);
  const selectedCellObj = state.selectedCell !== null ? state.cells[state.selectedCell] : undefined;
  const canEraseSelected = Boolean(selectedCellObj && !selectedCellObj.given);

  const h2hClockOffsetMs = useMemo(() => {
    if (!h2hRoom?.serverTime) {
      return 0;
    }
    const parsed = Date.parse(h2hRoom.serverTime);
    return Number.isFinite(parsed) ? parsed - Date.now() : 0;
  }, [h2hRoom?.serverTime]);

  const displayedElapsedMs = (() => {
    if (!isH2H) {
      return state.elapsedMs;
    }
    if (h2hLocalPlayer?.elapsedMs !== undefined) {
      return h2hLocalPlayer.elapsedMs;
    }
    if (h2hRoom?.state === 'playing' && h2hRoom.startAt) {
      const startMs = Date.parse(h2hRoom.startAt);
      if (Number.isFinite(startMs)) {
        return Math.max(0, h2hNowMs + h2hClockOffsetMs - startMs);
      }
    }
    return 0;
  })();

  const countdownRemainingSecs = (() => {
    if (!isH2HCountdown || !h2hRoom?.startAt) {
      return 3;
    }
    const startMs = Date.parse(h2hRoom.startAt);
    if (!Number.isFinite(startMs)) {
      return 3;
    }
    return Math.max(0, Math.ceil((startMs - (h2hNowMs + h2hClockOffsetMs)) / 1000));
  })();

  const hintTierMessage =
    activeHint.kind === 'step' ? formatHintTierMessage(activeHint.step, activeHint.tier) : null;

  const statusHeadline =
    hintTierMessage?.headline ??
    (h2hSubmitting
      ? 'Verifying completed board...'
      : activeHint.kind === 'issue'
        ? activeHint.status === 'conflict'
          ? 'Conflict detected on board'
          : 'Wrong entry detected'
        : activeHint.kind === 'notice'
          ? activeHint.message
          : activeHint.kind === 'loading'
            ? 'Checking next logical step...'
            : (checkMessage ?? loadError));

  const stageOverlay = isH2HCountdown ? (
    <div
      className="hs-sudoku-overlay hs-h2h-countdown-overlay"
      role="status"
      aria-live="polite"
      aria-label="Race starting countdown"
      data-testid="h2h-countdown-overlay"
    >
      <p className="hs-sudoku-curtain-subtitle">
        Head-to-Head · {formatDifficultyLabel(difficulty)}
      </p>
      <div className="hs-h2h-countdown-number" aria-hidden="true">
        {countdownRemainingSecs > 0 ? countdownRemainingSecs : 'GO!'}
      </div>
      <p className="hs-sudoku-curtain-title">
        {countdownRemainingSecs > 0 ? `Get ready… ${countdownRemainingSecs}` : 'Race started!'}
      </p>
      <p className="hs-sudoku-curtain-subtitle">
        {hintsDisabledInH2H ? 'Hints disabled' : 'Hints allowed'}
      </p>
    </div>
  ) : generatingPuzzle ? (
    <div className="hs-sudoku-overlay" role="status" aria-label="Generating puzzle">
      <p className="hs-sudoku-curtain-title">
        {isH2H
          ? 'Waiting for match puzzle...'
          : mode === 'daily'
            ? 'Preparing Daily Puzzle...'
            : 'Generating Fresh Puzzle...'}
      </p>
      <p className="hs-sudoku-curtain-subtitle">
        {isH2H
          ? 'Syncing canonical puzzle from the room server.'
          : 'Building your deterministic offline board locally in WASM.'}
      </p>
    </div>
  ) : confirmNewPuzzle ? (
    <div
      ref={confirmDialogRef}
      className="hs-sudoku-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby={confirmTitleId}
      tabIndex={-1}
    >
      <h2 id={confirmTitleId} className="hs-sudoku-curtain-title">
        New Puzzle?
      </h2>
      <p className="hs-sudoku-curtain-subtitle">
        Start a fresh {formatDifficultyLabel(difficulty)} puzzle?
      </p>
      <div className="hs-btn-group">
        <button
          type="button"
          className="hs-btn hs-btn-primary"
          onClick={() => void startNewPuzzle()}
        >
          Start New
        </button>
        <button
          type="button"
          className="hs-btn hs-btn-secondary"
          onClick={() => setConfirmNewPuzzle(false)}
        >
          Cancel
        </button>
      </div>
    </div>
  ) : null;

  const hintCard =
    activeHint.kind === 'step' && hintTierMessage ? (
      <div className="hs-sudoku-hint-sheet" data-testid="sudoku-hint-card" role="status">
        <div className="hs-sudoku-hint-body">
          <strong className="hs-sudoku-hint-title">{hintTierMessage.headline}</strong>
          <p className="hs-sudoku-hint-detail">{hintTierMessage.detail}</p>
        </div>
        <div className="hs-sudoku-hint-actions">
          <button
            type="button"
            className="hs-sudoku-hint-primary"
            onClick={() => void handleHint()}
          >
            {activeHint.tier === 3 ? 'Apply Step' : 'Next Hint'}
          </button>
          <button type="button" className="hs-sudoku-hint-dismiss" onClick={clearTransientHint}>
            Dismiss
          </button>
        </div>
      </div>
    ) : activeHint.kind === 'issue' ? (
      <div
        className="hs-sudoku-hint-sheet"
        data-testid="sudoku-hint-card"
        data-tone="issue"
        role="alert"
      >
        <div className="hs-sudoku-hint-body">
          <strong className="hs-sudoku-hint-title">
            {activeHint.status === 'conflict' ? 'Peer Conflict Found' : 'Wrong Entry Found'}
          </strong>
          <p className="hs-sudoku-hint-detail">{activeHint.message}</p>
        </div>
        <div className="hs-sudoku-hint-actions">
          <button
            type="button"
            className="hs-sudoku-hint-secondary"
            onClick={() => {
              const first = activeHint.cells[0];
              if (first !== undefined) {
                handleSelectCell(first);
              }
            }}
          >
            Show
          </button>
          <button
            type="button"
            className="hs-sudoku-hint-primary"
            onClick={() => handleClearIssueCell(activeHint.cells)}
          >
            Clear
          </button>
          <button type="button" className="hs-sudoku-hint-dismiss" onClick={clearTransientHint}>
            Dismiss
          </button>
        </div>
      </div>
    ) : activeHint.kind === 'notice' ? (
      <div className="hs-sudoku-hint-sheet" data-testid="sudoku-hint-card" role="status">
        <div className="hs-sudoku-hint-body">
          <p className="hs-sudoku-hint-detail">{activeHint.message}</p>
        </div>
        <div className="hs-sudoku-hint-actions">
          <button type="button" className="hs-sudoku-hint-dismiss" onClick={clearTransientHint}>
            Dismiss
          </button>
        </div>
      </div>
    ) : null;

  return (
    <div className="hs-sudoku-root" data-h2h={isH2H ? 'true' : 'false'}>
      <div
        className="hs-sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="sudoku-live-announcer"
      >
        {announcement}
      </div>

      <div className="hs-sudoku-hud">
        <div className="hs-sudoku-hud-group">
          <button
            type="button"
            className="hs-sudoku-hud-btn"
            aria-label={isH2H ? 'Leave Race' : 'Back to Play'}
            onClick={handleExit}
          >
            <BackIcon />
            <span className="hs-sudoku-hud-label">{isH2H ? 'Leave' : 'Play'}</span>
          </button>
          <span className="hs-sudoku-diff-pill">
            {isH2H
              ? `Race · ${formatDifficultyLabel(difficulty)}`
              : mode === 'daily'
                ? `Daily · ${formatDifficultyLabel(difficulty)}`
                : formatDifficultyLabel(difficulty)}
          </span>
        </div>

        <div className="hs-sudoku-hud-group">
          <span
            className="hs-sudoku-timer"
            aria-label={`Elapsed time ${formatElapsedTime(displayedElapsedMs)}`}
          >
            {formatElapsedTime(displayedElapsedMs)}
          </span>
          {!isH2H ? (
            <>
              <button
                ref={statsButtonRef}
                type="button"
                className="hs-sudoku-hud-btn"
                aria-label="Stats"
                onClick={() => {
                  services.audio.playSfx('tap');
                  setStatsOpen(true);
                }}
              >
                <StatsIcon />
                <span className="hs-sudoku-hud-label">Stats</span>
              </button>
              <button
                ref={pauseButtonRef}
                type="button"
                className="hs-sudoku-hud-btn"
                aria-label={state.paused ? 'Resume' : 'Pause'}
                disabled={state.completed || generatingPuzzle}
                onClick={handleTogglePause}
              >
                {state.paused ? <PlayIcon /> : <PauseIcon />}
                <span className="hs-sudoku-hud-label">{state.paused ? 'Resume' : 'Pause'}</span>
              </button>
              {mode === 'standard' ? (
                <button
                  ref={newPuzzleBtnRef}
                  type="button"
                  className="hs-sudoku-hud-btn"
                  aria-label="New Puzzle"
                  onClick={handleRequestNewPuzzle}
                >
                  <NewPuzzleIcon />
                  <span className="hs-sudoku-hud-label">New</span>
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      <div className="hs-sudoku-workspace">
        <div className="hs-sudoku-board-col">
          <SudokuBoard
            state={state}
            flagDuplicateConflicts={services.settings.sudoku.flagDuplicateConflicts}
            flagWrongValues={isH2H ? false : services.settings.sudoku.flagWrongValues}
            highlightMatchingNotes={services.settings.sudoku.highlightMatchingNotes}
            concealed={isH2HCountdown}
            activeHint={activeHint}
            popCells={popEffect?.cells}
            popSeq={popEffect?.seq}
            sweepDelayByCell={unitSweepEffect?.delayByCell}
            sweepSeq={unitSweepEffect?.seq}
            nudgeCells={nudgeEffect?.cells}
            nudgeSeq={nudgeEffect?.seq}
            victoryRipple={victoryRippleActive}
            pauseResumeBtnRef={pauseResumeBtnRef}
            onSelectCell={handleSelectCell}
            onResume={handleTogglePause}
            stageOverlay={stageOverlay}
          />

          <div
            className="hs-sudoku-status-rail"
            data-testid="sudoku-status-rail"
            data-has-message={statusHeadline ? 'true' : 'false'}
          >
            {statusHeadline ? (
              <>
                <span className="hs-sudoku-status-text">{statusHeadline}</span>
                {checkMessage && activeHint.kind === 'idle' ? (
                  <button
                    type="button"
                    className="hs-sudoku-status-dismiss"
                    onClick={() => {
                      setCheckMessage(null);
                      setState((prev) => reduceSudoku(prev, sudokuActions.clearCheckBoard()));
                    }}
                  >
                    Dismiss
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        </div>

        <aside className="hs-sudoku-panel-col" aria-label="Puzzle controls">
          <SudokuControls
            canUndo={canUndo(state)}
            canRedo={canRedo(state)}
            notesMode={state.notesMode}
            autoShowEnabled={state.autoShowEnabled}
            canErase={canEraseSelected}
            disabled={
              state.paused ||
              state.completed ||
              confirmNewPuzzle ||
              generatingPuzzle ||
              isH2HCountdown ||
              isH2HFinished
            }
            hintsDisabled={hintsDisabledInH2H}
            hintActive={activeHint.kind !== 'idle'}
            hintLoading={activeHint.kind === 'loading'}
            hintTier={activeHint.kind === 'step' ? activeHint.tier : undefined}
            hintCard={hintCard}
            remainingCounts={remainingCounts}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onErase={handleErase}
            onToggleNotesMode={handleToggleNotesMode}
            onToggleAutoShow={handleToggleAutoShow}
            onCheckBoard={handleCheckBoard}
            onHint={() => void handleHint()}
            onDigitInput={handleDigitInput}
          />
        </aside>
      </div>

      {!isH2H && victorySummary !== null ? (
        <Suspense fallback={null}>
          <LazySudokuVictoryModal
            open={victorySummary !== null}
            mode={victorySummary.mode}
            difficulty={victorySummary.difficulty}
            dailyDate={victorySummary.dailyDate}
            elapsedMs={victorySummary.elapsedMs}
            hintsUsed={victorySummary.hintsUsed}
            isNewPersonalBest={victorySummary.isNewPersonalBest}
            leaderboardState={victorySummary.leaderboardState}
            onViewLeaderboard={
              services.leaderboards
                ? () => {
                    const target = victorySummary;
                    if (!target) {
                      return;
                    }
                    setVictorySummary(null);
                    services.leaderboards?.openLeaderboard(
                      target.mode === 'daily'
                        ? {
                            kind: 'daily',
                            date: target.dailyDate,
                            difficulty: target.difficulty,
                          }
                        : {
                            kind: 'puzzle',
                            puzzleId: target.puzzleId,
                            label: `${formatDifficultyLabel(target.difficulty)} Puzzle`,
                          },
                    );
                  }
                : undefined
            }
            onPlayAgain={() => void startNewPuzzle()}
            onViewStats={() => setStatsOpen(true)}
            onExitToLibrary={handleExit}
            onClose={() => setVictorySummary(null)}
          />
        </Suspense>
      ) : null}

      {statsOpen ? (
        <Suspense fallback={null}>
          <LazySudokuStatsModal
            open={statsOpen}
            profileName={services.activeProfile.name}
            stats={stats}
            returnFocusRef={victorySummary !== null ? undefined : statsButtonRef}
            onClose={() => setStatsOpen(false)}
          />
        </Suspense>
      ) : null}

      <div
        className="hs-sudoku-rotate-guard"
        data-testid="phone-landscape-guard"
        role="region"
        aria-label="Rotate device"
      >
        <div className="hs-sudoku-rotate-card">
          <RotatePhoneIcon />
          <p className="hs-sudoku-curtain-title">Rotate to portrait to play</p>
          <p className="hs-sudoku-curtain-subtitle">
            Sudoku is designed for portrait comfort on compact phone screens.
          </p>
          <button type="button" className="hs-btn hs-btn-secondary" onClick={handleExit}>
            Return to Library
          </button>
        </div>
      </div>
    </div>
  );
}
