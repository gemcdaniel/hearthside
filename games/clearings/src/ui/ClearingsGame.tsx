import type { ShellServices, SyncSaveTriggerReason } from '@hearthside/game-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearingsDailyCacheKey,
  formatClearingsDifficultyLabel,
  formatClearingsSlotLabel,
  generatePracticeSeed,
  parseClearingsLaunchMode,
} from '../engine/daily';
import {
  countClearingsFlags,
  countClearingsRevealedSafe,
  createClearingsState,
  puzzleFromClearingsState,
  reduceClearings,
} from '../engine/reducer';
import {
  CLEARINGS_STATE_SCHEMA_VERSION,
  extractClearingsSaveSummary,
  serializeClearingsState,
  tryDeserializeClearingsState,
} from '../engine/serialization';
import {
  CLEARINGS_STATS_SCHEMA_VERSION,
  createEmptyClearingsStats,
  normalizeClearingsStats,
  recordClearingsGameCompleted,
  recordClearingsGameStarted,
  type ClearingsProfileStats,
} from '../engine/stats';
import type {
  ClearingsDifficulty,
  ClearingsPuzzle,
  ClearingsState,
  ClearingsToolMode,
} from '../engine/types';
import {
  getDefaultClearingsWasmClient,
  type ClearingsWasmClient,
} from '../wasm/clearingsWasmClient';
import { ClearingsBoard } from './ClearingsBoard';
import { ClearingsSummaryModal } from './ClearingsSummaryModal';
import './clearings.css';

export interface ClearingsGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClient?: ClearingsWasmClient;
}

function formatMMSS(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function ClearingsGame({ services, initialMode, wasmClient }: ClearingsGameProps) {
  const clientRef = useRef<ClearingsWasmClient>(wasmClient ?? getDefaultClearingsWasmClient());
  clientRef.current = wasmClient ?? clientRef.current;

  const launch = parseClearingsLaunchMode(initialMode);
  const [slotKey, setSlotKey] = useState<string>(launch.slot);
  const [difficulty, setDifficulty] = useState<ClearingsDifficulty>(launch.difficulty);
  const [isDaily, setIsDaily] = useState<boolean>(launch.isDaily);

  const [state, setState] = useState<ClearingsState | null>(null);
  const stateRef = useRef<ClearingsState | null>(null);
  stateRef.current = state;

  const [stats, setStats] = useState<ClearingsProfileStats>(createEmptyClearingsStats);
  const statsRef = useRef<ClearingsProfileStats>(stats);
  statsRef.current = stats;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const busyRef = useRef(false);
  const startedAtRef = useRef<string>(new Date().toISOString());
  const recordedWinRef = useRef<string | null>(null);

  const persistSave = useCallback(
    async (next: ClearingsState, targetSlot: string, reason: SyncSaveTriggerReason = 'move') => {
      try {
        const nowIso = new Date().toISOString();
        const summary = extractClearingsSaveSummary(next);
        const pct =
          next.totalSafe > 0
            ? Math.min(100, Math.round((summary.filledCells / next.totalSafe) * 100))
            : 0;
        await services.storage.saveGame({
          schemaVersion: CLEARINGS_STATE_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'clearings',
          slot: targetSlot,
          updatedAt: nowIso,
          summary: {
            elapsedMs: summary.elapsedMs,
            label: formatClearingsSlotLabel(targetSlot),
            puzzleId: summary.puzzleId,
            completed: summary.completed,
            filledCells: summary.filledCells,
            progressLabel: `${next.rows}×${next.cols} · ${pct}%${summary.completed ? ' (Cleared)' : ''}`,
          },
          payload: serializeClearingsState(next),
        });
        void services.sync?.notifyGameSaved(targetSlot, reason);
      } catch {
        // Keep gameplay uninterrupted if storage fails.
      }
    },
    [services.activeProfile.id, services.storage, services.sync],
  );

  const commitState = useCallback(
    (
      next: ClearingsState,
      targetSlot: string = slotKey,
      shouldPersist = false,
      reason: SyncSaveTriggerReason = 'move',
    ) => {
      stateRef.current = next;
      setState(next);
      if (shouldPersist) {
        void persistSave(next, targetSlot, reason);
      }
    },
    [slotKey, persistSave],
  );

  const recordWin = useCallback(
    async (wonState: ClearingsState, targetSlot: string) => {
      if (recordedWinRef.current === wonState.puzzleId) {
        return;
      }
      recordedWinRef.current = wonState.puzzleId;

      const outcome = recordClearingsGameCompleted(statsRef.current, {
        difficulty: wonState.difficulty,
        elapsedMs: Math.max(1, Math.round(wonState.elapsedMs)),
        isDaily: wonState.isDaily,
        dailyDate: wonState.dailyDate,
      });
      statsRef.current = outcome.stats;
      setStats(outcome.stats);

      const nowIso = new Date().toISOString();
      await services.storage
        .saveStats({
          schemaVersion: CLEARINGS_STATS_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'clearings',
          updatedAt: nowIso,
          stats: outcome.stats,
        })
        .catch(() => {});

      await services.sync
        ?.recordPuzzleAttempt({
          profileId: services.activeProfile.id,
          gameId: 'clearings',
          puzzleId: wonState.puzzleId,
          difficulty: wonState.difficulty,
          mode: wonState.isDaily ? 'daily' : 'standard',
          ...(wonState.dailyDate ? { dailyDate: wonState.dailyDate } : {}),
          status: 'completed',
          elapsedMs: Math.max(1, Math.round(wonState.elapsedMs)),
          hintsUsed: 0,
          startedAt: startedAtRef.current,
          completedAt: nowIso,
          updatedAt: nowIso,
        })
        .catch(() => {});

      await persistSave(wonState, targetSlot, 'complete');
    },
    [persistSave, services.activeProfile.id, services.storage, services.sync],
  );

  const loadDailyPuzzle = useCallback(
    async (date: string, diff: ClearingsDifficulty): Promise<ClearingsPuzzle> => {
      const cacheKey = clearingsDailyCacheKey(date, diff);
      const cached = await services.storage.loadCachedPuzzle<ClearingsPuzzle>(cacheKey);
      if (cached && typeof cached.rows === 'number' && cached.rows > 0) {
        return cached;
      }
      const puzzle = await clientRef.current.dailyPuzzle(date, diff);
      await services.storage.saveCachedPuzzle(cacheKey, puzzle).catch(() => {});
      return puzzle;
    },
    [services.storage],
  );

  const startFreshPuzzle = useCallback(
    async (
      targetDifficulty: ClearingsDifficulty,
      targetDaily: boolean,
      targetDailyDate?: string,
    ) => {
      const modeStr = targetDaily
        ? targetDailyDate
          ? `daily:${targetDailyDate}:${targetDifficulty}`
          : `daily-${targetDifficulty}`
        : targetDifficulty;
      const nextLaunch = parseClearingsLaunchMode(modeStr);
      setLoading(true);
      setError(null);
      setSummaryOpen(false);
      setDifficulty(nextLaunch.difficulty);
      setIsDaily(nextLaunch.isDaily);
      setSlotKey(nextLaunch.slot);
      recordedWinRef.current = null;
      startedAtRef.current = new Date().toISOString();

      try {
        const puzzle =
          nextLaunch.isDaily && nextLaunch.dailyDate
            ? await loadDailyPuzzle(nextLaunch.dailyDate, nextLaunch.difficulty)
            : await clientRef.current.practicePuzzle(generatePracticeSeed(), nextLaunch.difficulty);
        const updatedStats = recordClearingsGameStarted(statsRef.current, nextLaunch.difficulty);
        statsRef.current = updatedStats;
        setStats(updatedStats);
        await services.storage
          .saveStats({
            schemaVersion: CLEARINGS_STATS_SCHEMA_VERSION,
            profileId: services.activeProfile.id,
            gameId: 'clearings',
            updatedAt: new Date().toISOString(),
            stats: updatedStats,
          })
          .catch(() => {});

        const toolMode: ClearingsToolMode = stateRef.current?.toolMode ?? 'dig';
        const next = createClearingsState(puzzle, toolMode);
        commitState(next, nextLaunch.slot, true, 'move');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to start Clearings.');
      } finally {
        setLoading(false);
      }
    },
    [commitState, loadDailyPuzzle, services.activeProfile.id, services.storage],
  );

  useEffect(() => {
    let cancelled = false;
    const target = parseClearingsLaunchMode(initialMode);
    setDifficulty(target.difficulty);
    setIsDaily(target.isDaily);
    setSlotKey(target.slot);
    setLoading(true);
    setError(null);
    setSummaryOpen(false);
    startedAtRef.current = new Date().toISOString();

    void (async () => {
      try {
        const [savedStats, savedSlot] = await Promise.all([
          services.storage.loadStats(),
          services.storage.loadSave(target.slot),
        ]);
        if (cancelled) return;

        const normalizedStats = normalizeClearingsStats(savedStats?.stats);
        statsRef.current = normalizedStats;
        setStats(normalizedStats);

        if (savedSlot && typeof savedSlot.payload === 'string') {
          const restored = tryDeserializeClearingsState(savedSlot.payload);
          const sameDaily = !target.isDaily || restored?.dailyDate === target.dailyDate;
          if (restored && sameDaily && restored.status === 'playing') {
            commitState(restored, target.slot, false);
            setLoading(false);
            return;
          }
        }

        const puzzle =
          target.isDaily && target.dailyDate
            ? await loadDailyPuzzle(target.dailyDate, target.difficulty)
            : await clientRef.current.practicePuzzle(generatePracticeSeed(), target.difficulty);
        if (cancelled) return;

        const updatedStats = recordClearingsGameStarted(normalizedStats, target.difficulty);
        statsRef.current = updatedStats;
        setStats(updatedStats);
        await services.storage
          .saveStats({
            schemaVersion: CLEARINGS_STATS_SCHEMA_VERSION,
            profileId: services.activeProfile.id,
            gameId: 'clearings',
            updatedAt: new Date().toISOString(),
            stats: updatedStats,
          })
          .catch(() => {});

        const next = createClearingsState(puzzle, 'dig');
        commitState(next, target.slot, true, 'move');
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load Clearings.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [initialMode, services.activeProfile.id]);

  // Elapsed timer ticks only after the first reveal and while playing.
  useEffect(() => {
    if (!state || state.status !== 'playing' || !state.hasStarted) {
      return;
    }
    const id = window.setInterval(() => {
      const current = stateRef.current;
      if (!current || current.status !== 'playing' || !current.hasStarted) {
        return;
      }
      const next = reduceClearings(current, { type: 'tick', deltaMs: 1000 });
      stateRef.current = next;
      setState(next);
    }, 1000);
    return () => window.clearInterval(id);
  }, [state?.puzzleId, state?.status, state?.hasStarted]);

  const handleToggleToolMode = useCallback(
    (nextMode: ClearingsToolMode) => {
      const current = stateRef.current;
      if (!current) return;
      const next = reduceClearings(current, { type: 'setToolMode', toolMode: nextMode });
      commitState(next, slotKey, true, 'move');
    },
    [commitState, slotKey],
  );

  const handleToggleFlag = useCallback(
    (row: number, col: number) => {
      const current = stateRef.current;
      if (!current || current.status !== 'playing') return;
      const index = row * current.cols + col;
      const next = reduceClearings(current, { type: 'toggleFlag', index });
      if (next !== current) {
        commitState(next, slotKey, true, 'move');
      }
    },
    [commitState, slotKey],
  );

  const runReveal = useCallback(
    async (kind: 'flood' | 'chord', row: number, col: number) => {
      const current = stateRef.current;
      if (!current || current.status !== 'playing' || busyRef.current) {
        return;
      }
      busyRef.current = true;
      try {
        const puzzle = puzzleFromClearingsState(current);
        const result =
          kind === 'flood'
            ? await clientRef.current.floodReveal(
                puzzle,
                current.revealed,
                current.flagged,
                row,
                col,
              )
            : await clientRef.current.chordReveal(
                puzzle,
                current.revealed,
                current.flagged,
                row,
                col,
              );

        const latest = stateRef.current;
        if (!latest || latest.puzzleId !== current.puzzleId) {
          return;
        }
        const next = reduceClearings(latest, { type: 'applyRevealResult', result });
        if (next === latest) {
          return;
        }
        const isTerminal = next.status === 'won' || next.status === 'lost';
        commitState(next, slotKey, !isTerminal, 'move');
        if (next.status === 'won') {
          void recordWin(next, slotKey);
          setSummaryOpen(true);
        } else if (next.status === 'lost') {
          void persistSave(next, slotKey, 'complete');
          setSummaryOpen(true);
        }
      } catch (err) {
        const latest = stateRef.current;
        if (latest) {
          commitState(
            reduceClearings(latest, {
              type: 'setFeedback',
              feedback: err instanceof Error ? err.message : 'Unable to reveal tile.',
            }),
            slotKey,
            false,
          );
        }
      } finally {
        busyRef.current = false;
      }
    },
    [commitState, persistSave, recordWin, slotKey],
  );

  const handleRevealCell = useCallback(
    (row: number, col: number) => {
      void runReveal('flood', row, col);
    },
    [runReveal],
  );

  const handleChordCell = useCallback(
    (row: number, col: number) => {
      void runReveal('chord', row, col);
    },
    [runReveal],
  );

  const flagsCount = state ? countClearingsFlags(state) : 0;
  const minesRemaining = state ? state.mineCount - flagsCount : 0;
  const safeCleared = state ? countClearingsRevealedSafe(state) : 0;
  const clearedPct =
    state && state.totalSafe > 0 ? Math.round((safeCleared / state.totalSafe) * 100) : 0;
  const bestTimeMs = state
    ? (stats.byDifficulty[state.difficulty].bestTimeMs ?? undefined)
    : undefined;

  return (
    <div className="hs-cl-shell">
      <header className="hs-cl-header">
        <div className="hs-cl-header-left">
          <button
            type="button"
            className="hs-cl-icon-btn"
            onClick={() => services.onExitToLibrary()}
            aria-label="Back to library"
          >
            ← Back
          </button>
          <div className="hs-cl-title-group">
            <h1 className="hs-cl-title">Clearings</h1>
            <p className="hs-cl-subtitle">{formatClearingsSlotLabel(slotKey)}</p>
          </div>
        </div>
        <div className="hs-cl-header-right">
          <button
            type="button"
            className="hs-cl-icon-btn"
            onClick={() => void startFreshPuzzle(difficulty, false)}
            aria-label={`New ${formatClearingsDifficultyLabel(difficulty)} meadow`}
          >
            New
          </button>
        </div>
      </header>

      {loading ? (
        <div className="hs-cl-loading" role="status" aria-live="polite">
          Preparing a no-guess meadow…
        </div>
      ) : error || !state ? (
        <div className="hs-cl-loading">
          <div className="hs-cl-error-card" role="alert">
            <p>{error ?? 'Unable to load Clearings.'}</p>
            <button
              type="button"
              className="hs-cl-btn-primary"
              onClick={() => void startFreshPuzzle(difficulty, isDaily)}
            >
              Try Again
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="hs-cl-hud">
            <div className="hs-cl-metrics" aria-label="Game status">
              <span className="hs-cl-pill" aria-label={`${minesRemaining} mines remaining`}>
                <span aria-hidden="true">✹</span> {minesRemaining}
              </span>
              <span
                className="hs-cl-pill"
                aria-label={`Elapsed time ${formatMMSS(state.elapsedMs)}`}
              >
                {formatMMSS(state.elapsedMs)}
              </span>
              <span
                className="hs-cl-pill hs-cl-pill-muted"
                aria-label={`${clearedPct} percent cleared`}
              >
                {clearedPct}%
              </span>
            </div>

            <div className="hs-cl-tools" role="group" aria-label="Board tool">
              <button
                type="button"
                className="hs-cl-tool-btn"
                aria-pressed={state.toolMode === 'dig'}
                onClick={() => handleToggleToolMode('dig')}
              >
                <span aria-hidden="true">⛏</span> Dig
              </button>
              <button
                type="button"
                className="hs-cl-tool-btn"
                aria-pressed={state.toolMode === 'flag'}
                onClick={() => handleToggleToolMode('flag')}
              >
                <span aria-hidden="true">⚑</span> Flag
              </button>
            </div>
          </div>

          <div
            className={`hs-cl-status-bar${state.status === 'lost' ? ' hs-cl-status-bar--error' : ''}`}
            role="status"
            aria-live="polite"
          >
            {state.feedback
              ? state.feedback
              : !state.hasStarted
                ? 'Tap the starred tile for a guaranteed safe opening.'
                : state.status === 'playing'
                  ? 'Tap a satisfied number to chord its neighbors.'
                  : ''}
          </div>

          <section className="hs-cl-board-stage" aria-label="Clearings play area">
            <ClearingsBoard
              state={state}
              onRevealCell={handleRevealCell}
              onChordCell={handleChordCell}
              onToggleFlag={handleToggleFlag}
            />
          </section>

          <footer className="hs-cl-footer">
            <span>Right-click, long-press, or press F to flag · Arrows move</span>
          </footer>

          <ClearingsSummaryModal
            open={summaryOpen}
            status={state.status}
            difficulty={state.difficulty}
            isDaily={state.isDaily}
            elapsedMs={state.elapsedMs}
            bestTimeMs={bestTimeMs}
            onPlayAgain={() => void startFreshPuzzle(state.difficulty, false)}
            onBackToLibrary={() => services.onExitToLibrary()}
            onClose={() => setSummaryOpen(false)}
          />
        </>
      )}
    </div>
  );
}
