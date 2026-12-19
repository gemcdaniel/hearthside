import type { ShellServices, SyncSaveTriggerReason } from '@hearthside/game-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatNonogramsShortDifficultyLabel,
  formatNonogramsSlotLabel,
  generatePracticeSeed,
  nonogramsDailyCacheKey,
  parseNonogramsLaunchMode,
} from '../engine/daily';
import {
  countFilledCells,
  createNonogramsState,
  nonogramsActions,
  reduceNonograms,
} from '../engine/reducer';
import {
  NONOGRAMS_STATE_SCHEMA_VERSION,
  extractNonogramsSaveSummary,
  serializeNonogramsState,
  tryDeserializeNonogramsState,
} from '../engine/serialization';
import { getNonogramsSettings } from '../engine/settings';
import {
  NONOGRAMS_STATS_SCHEMA_VERSION,
  createEmptyNonogramsStats,
  normalizeNonogramsStats,
  recordNonogramsGameCompleted,
  recordNonogramsGameStarted,
  type NonogramsProfileStats,
} from '../engine/stats';
import {
  CELL_FILLED,
  type NonogramsCell,
  type NonogramsPuzzle,
  type NonogramsState,
} from '../engine/types';
import {
  getDefaultNonogramsWasmClient,
  type NonogramsWasmClient,
} from '../wasm/nonogramsWasmClient';
import { NonogramsBoard } from './NonogramsBoard';
import { NonogramsVictoryModal } from './NonogramsVictoryModal';
import './nonograms.css';

export interface NonogramsGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClient?: NonogramsWasmClient;
}

function formatMMSS(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function NonogramsGame({ services, initialMode, wasmClient }: NonogramsGameProps) {
  const launch = parseNonogramsLaunchMode(initialMode);
  const ngSettings = getNonogramsSettings(services.settings);
  const clientRef = useRef<NonogramsWasmClient>(wasmClient ?? getDefaultNonogramsWasmClient());
  clientRef.current = wasmClient ?? clientRef.current;

  const [state, setState] = useState<NonogramsState | null>(null);
  const [stats, setStats] = useState<NonogramsProfileStats>(createEmptyNonogramsStats);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [victoryOpen, setVictoryOpen] = useState(false);
  const [isNewPersonalBest, setIsNewPersonalBest] = useState(false);

  const stateRef = useRef<NonogramsState | null>(null);
  stateRef.current = state;
  const statsRef = useRef<NonogramsProfileStats>(stats);
  statsRef.current = stats;
  const startedAtRef = useRef<string>(new Date().toISOString());
  const lastTickAtRef = useRef<number>(Date.now());
  const dirtyRef = useRef(false);
  const completedRecordedRef = useRef<string | null>(null);

  const persistState = useCallback(
    async (nextState: NonogramsState, reason: SyncSaveTriggerReason) => {
      const summary = extractNonogramsSaveSummary(nextState);
      const pct =
        nextState.totalFilled > 0
          ? Math.min(100, Math.round((summary.filledCells / nextState.totalFilled) * 100))
          : 0;
      try {
        await services.storage.saveGame({
          schemaVersion: NONOGRAMS_STATE_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'nonograms',
          slot: launch.slot,
          updatedAt: new Date().toISOString(),
          summary: {
            elapsedMs: summary.elapsedMs,
            label: formatNonogramsSlotLabel(launch.slot),
            puzzleId: summary.puzzleId,
            completed: summary.completed,
            filledCells: summary.filledCells,
            progressLabel: `${nextState.size}×${nextState.size} · ${pct}%${summary.completed ? ' (Solved)' : ''}`,
          },
          payload: serializeNonogramsState(nextState),
        });
        dirtyRef.current = false;
        void services.sync?.notifyGameSaved(launch.slot, reason);
      } catch {
        // Ignore transient IndexedDB failures during gameplay.
      }
    },
    [launch.slot, services.activeProfile.id, services.storage, services.sync],
  );

  const finalizeVictory = useCallback(
    async (wonState: NonogramsState) => {
      if (completedRecordedRef.current === wonState.puzzleId) {
        return;
      }
      completedRecordedRef.current = wonState.puzzleId;

      services.audio.playSfx('win');
      setVictoryOpen(true);

      const outcome = recordNonogramsGameCompleted(statsRef.current, {
        difficulty: wonState.difficulty,
        elapsedMs: Math.round(wonState.elapsedMs),
        isDaily: wonState.isDaily,
        dailyDate: wonState.dailyDate,
      });
      setStats(outcome.stats);
      statsRef.current = outcome.stats;
      setIsNewPersonalBest(outcome.isNewPersonalBest);

      const nowIso = new Date().toISOString();
      await services.storage
        .saveStats({
          schemaVersion: NONOGRAMS_STATS_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'nonograms',
          updatedAt: nowIso,
          stats: outcome.stats,
        })
        .catch(() => {});

      await services.sync
        ?.recordPuzzleAttempt({
          profileId: services.activeProfile.id,
          gameId: 'nonograms',
          puzzleId: wonState.puzzleId,
          difficulty: wonState.difficulty,
          mode: wonState.isDaily ? 'daily' : 'standard',
          ...(wonState.dailyDate ? { dailyDate: wonState.dailyDate } : {}),
          status: 'completed',
          elapsedMs: Math.round(wonState.elapsedMs),
          hintsUsed: wonState.wrongFills,
          startedAt: startedAtRef.current,
          completedAt: nowIso,
          updatedAt: nowIso,
        })
        .catch(() => {});

      await persistState(wonState, 'complete');
    },
    [persistState, services.activeProfile.id, services.audio, services.storage, services.sync],
  );

  const startFreshPuzzle = useCallback(
    async (existingStats: NonogramsProfileStats, isCancelled: () => boolean) => {
      let puzzle: NonogramsPuzzle;
      if (launch.playType === 'daily' && launch.dailyDate) {
        const cacheKey = nonogramsDailyCacheKey(launch.dailyDate, launch.difficulty);
        const cached = await services.storage.loadCachedPuzzle<NonogramsPuzzle>(cacheKey);
        if (cached && Array.isArray(cached.rowClues) && cached.rowClues.length > 0) {
          puzzle = cached;
        } else {
          puzzle = await clientRef.current.dailyPuzzle(launch.dailyDate, launch.difficulty);
          await services.storage.saveCachedPuzzle(cacheKey, puzzle).catch(() => {});
        }
      } else {
        puzzle = await clientRef.current.practicePuzzle(generatePracticeSeed(), launch.difficulty);
      }

      if (isCancelled()) {
        return;
      }

      const fresh = createNonogramsState(puzzle, {
        isDaily: launch.playType === 'daily',
        dailyDate: launch.dailyDate,
      });
      const nowIso = new Date().toISOString();
      startedAtRef.current = nowIso;
      lastTickAtRef.current = Date.now();
      completedRecordedRef.current = null;

      const updatedStats = recordNonogramsGameStarted(existingStats, launch.difficulty);
      setStats(updatedStats);
      statsRef.current = updatedStats;
      setState(fresh);
      stateRef.current = fresh;
      setIsNewPersonalBest(false);
      setVictoryOpen(false);
      dirtyRef.current = true;

      await services.storage
        .saveStats({
          schemaVersion: NONOGRAMS_STATS_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'nonograms',
          updatedAt: nowIso,
          stats: updatedStats,
        })
        .catch(() => {});

      await services.sync
        ?.recordPuzzleAttempt({
          profileId: services.activeProfile.id,
          gameId: 'nonograms',
          puzzleId: fresh.puzzleId,
          difficulty: fresh.difficulty,
          mode: fresh.isDaily ? 'daily' : 'standard',
          ...(fresh.dailyDate ? { dailyDate: fresh.dailyDate } : {}),
          status: 'started',
          elapsedMs: 0,
          hintsUsed: 0,
          startedAt: nowIso,
          updatedAt: nowIso,
        })
        .catch(() => {});

      await persistState(fresh, 'move');
    },
    [
      launch.dailyDate,
      launch.difficulty,
      launch.playType,
      persistState,
      services.activeProfile.id,
      services.storage,
      services.sync,
    ],
  );

  // Initialize from IndexedDB or fresh puzzle.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    async function init() {
      try {
        const storedStats = await services.storage.loadStats();
        const normalizedStats = storedStats
          ? normalizeNonogramsStats(storedStats.stats)
          : createEmptyNonogramsStats();
        if (cancelled) {
          return;
        }
        setStats(normalizedStats);
        statsRef.current = normalizedStats;

        const savedRecord = await services.storage.loadSave(launch.slot);
        if (savedRecord) {
          const restored = tryDeserializeNonogramsState(savedRecord.payload);
          if (restored && (restored.status !== 'won' || restored.isDaily)) {
            if (!cancelled) {
              startedAtRef.current = savedRecord.updatedAt || new Date().toISOString();
              lastTickAtRef.current = Date.now();
              setState(restored);
              stateRef.current = restored;
              if (restored.status === 'won') {
                completedRecordedRef.current = restored.puzzleId;
                setVictoryOpen(true);
              }
              setLoading(false);
            }
            return;
          }
        }

        await startFreshPuzzle(normalizedStats, () => cancelled);
        if (!cancelled) {
          setLoading(false);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to start Nonograms.');
          setLoading(false);
        }
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, [launch.slot, services.activeProfile.id, services.storage, startFreshPuzzle]);

  // Elapsed timer tick while playing.
  useEffect(() => {
    if (!state || state.status !== 'playing' || victoryOpen) {
      return undefined;
    }
    lastTickAtRef.current = Date.now();
    const timerId = window.setInterval(() => {
      if (document.hidden) {
        lastTickAtRef.current = Date.now();
        return;
      }
      const now = Date.now();
      const delta = Math.max(0, Math.min(1500, now - lastTickAtRef.current));
      lastTickAtRef.current = now;
      const current = stateRef.current;
      if (!current || current.status !== 'playing') {
        return;
      }
      const next = reduceNonograms(current, nonogramsActions.tick(delta));
      stateRef.current = next;
      setState(next);
      dirtyRef.current = true;
    }, 500);
    return () => window.clearInterval(timerId);
  }, [state?.status, victoryOpen]);

  // Persist dirty state on visibilitychange / unmount.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && dirtyRef.current && stateRef.current) {
        void persistState(stateRef.current, 'pause');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (dirtyRef.current && stateRef.current) {
        void persistState(stateRef.current, 'pause');
      }
    };
  }, [persistState]);

  const handleApplyStroke = useCallback(
    (indices: readonly number[], targetState: NonogramsCell) => {
      const current = stateRef.current;
      if (!current || current.status !== 'playing') {
        return;
      }
      const next = reduceNonograms(
        current,
        nonogramsActions.applyStroke(indices, targetState, ngSettings.flagWrongCell),
      );
      if (next === current) {
        return;
      }
      stateRef.current = next;
      setState(next);
      dirtyRef.current = true;

      if (next.status === 'won') {
        void finalizeVictory(next);
        return;
      }

      if (next.wrongFills > current.wrongFills) {
        services.audio.playSfx('conflict');
      } else if (targetState === 0) {
        services.audio.playSfx('erase');
      } else {
        services.audio.playSfx('tap');
      }
      void persistState(next, 'move');
    },
    [finalizeVictory, ngSettings.flagWrongCell, persistState, services.audio],
  );

  const handleUndo = useCallback(() => {
    const current = stateRef.current;
    if (!current || current.status !== 'playing' || current.undoStack.length === 0) {
      return;
    }
    const next = reduceNonograms(current, nonogramsActions.undo());
    stateRef.current = next;
    setState(next);
    dirtyRef.current = true;
    services.audio.playSfx('erase');
    void persistState(next, 'move');
  }, [persistState, services.audio]);

  const handleToggleToolMode = useCallback(() => {
    const current = stateRef.current;
    if (!current || current.status !== 'playing') {
      return;
    }
    const nextMode = current.toolMode === 'fill' ? 'cross' : 'fill';
    const next = reduceNonograms(current, nonogramsActions.setToolMode(nextMode));
    stateRef.current = next;
    setState(next);
    services.audio.playSfx('tap');
  }, [services.audio]);

  const handleClear = useCallback(() => {
    const current = stateRef.current;
    if (!current || current.status !== 'playing') {
      return;
    }
    const next = reduceNonograms(current, nonogramsActions.clearBoard());
    if (next === current) {
      return;
    }
    stateRef.current = next;
    setState(next);
    dirtyRef.current = true;
    services.audio.playSfx('erase');
    void persistState(next, 'move');
  }, [persistState, services.audio]);

  const handlePlayAgain = useCallback(async () => {
    if (launch.playType === 'daily') {
      return;
    }
    setLoading(true);
    try {
      await startFreshPuzzle(statsRef.current, () => false);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Unable to start a new puzzle.');
    } finally {
      setLoading(false);
    }
  }, [launch.playType, startFreshPuzzle]);

  const handleExit = useCallback(() => {
    if (dirtyRef.current && stateRef.current) {
      void persistState(stateRef.current, 'pause');
    }
    services.onExitToLibrary();
  }, [persistState, services]);

  if (loading && !state) {
    return (
      <section className="hs-ng-page" aria-label="Nonograms">
        <div className="hs-ng-loading">
          <p className="hs-eyebrow">Nonograms</p>
          <p>Preparing ceramic picture grid…</p>
        </div>
      </section>
    );
  }

  if (loadError || !state) {
    return (
      <section className="hs-ng-page" aria-label="Nonograms">
        <div className="hs-ng-loading">
          <p className="hs-error-banner" role="alert">
            {loadError ?? 'Unable to load Nonograms puzzle.'}
          </p>
          <button type="button" className="hs-btn hs-btn-primary" onClick={handleExit}>
            Back to Play
          </button>
        </div>
      </section>
    );
  }

  const filledCount = countFilledCells(state.cells);
  const modeLabel = state.isDaily
    ? `Daily ${formatNonogramsShortDifficultyLabel(state.difficulty)}`
    : formatNonogramsShortDifficultyLabel(state.difficulty);

  return (
    <section className="hs-ng-page" aria-label="Nonograms">
      <header className="hs-ng-hud">
        <div className="hs-ng-hud-left">
          <button
            type="button"
            className="hs-btn hs-btn-secondary hs-ng-hud-btn"
            onClick={handleExit}
          >
            Back to Play
          </button>
          <span className="hs-ng-pill">{modeLabel}</span>
          <span
            className="hs-ng-pill hs-tabular"
            aria-label={`Elapsed time ${formatMMSS(state.elapsedMs)}`}
          >
            {formatMMSS(state.elapsedMs)}
          </span>
        </div>

        <div className="hs-ng-hud-right">
          <span
            className="hs-ng-pill hs-tabular"
            aria-label={`${filledCount} of ${state.totalFilled} filled`}
          >
            {filledCount}/{state.totalFilled}
          </span>
          {state.status === 'won' ? (
            <button
              type="button"
              className="hs-btn hs-btn-primary hs-ng-hud-btn"
              onClick={() => setVictoryOpen(true)}
            >
              View Picture
            </button>
          ) : null}
        </div>
      </header>

      <div className="hs-ng-status-row" aria-live="polite">
        <span className="hs-ng-status-pill" data-tone={state.lastFeedback?.tone ?? 'idle'}>
          {state.lastFeedback?.message ?? 'Fill squares matching every row and column clue.'}
        </span>
      </div>

      <main className="hs-ng-stage">
        <NonogramsBoard
          size={state.size}
          rowClues={state.rowClues}
          colClues={state.colClues}
          cells={state.cells}
          solution={state.solution}
          toolMode={state.toolMode}
          flagWrongCell={ngSettings.flagWrongCell}
          disabled={state.status === 'won'}
          onApplyStroke={handleApplyStroke}
          onToggleToolMode={handleToggleToolMode}
          onUndo={handleUndo}
        />
      </main>

      <footer className="hs-ng-controls" role="toolbar" aria-label="Nonograms tools">
        <div className="hs-ng-tool-toggle" role="group" aria-label="Paint tool">
          <button
            type="button"
            className={`hs-btn hs-ng-tool-btn ${state.toolMode === 'fill' ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
            aria-pressed={state.toolMode === 'fill'}
            disabled={state.status === 'won'}
            onClick={() =>
              setState((prev) =>
                prev ? reduceNonograms(prev, nonogramsActions.setToolMode('fill')) : prev,
              )
            }
          >
            <span aria-hidden="true">■</span> Fill
          </button>
          <button
            type="button"
            className={`hs-btn hs-ng-tool-btn ${state.toolMode === 'cross' ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
            aria-pressed={state.toolMode === 'cross'}
            disabled={state.status === 'won'}
            onClick={() =>
              setState((prev) =>
                prev ? reduceNonograms(prev, nonogramsActions.setToolMode('cross')) : prev,
              )
            }
          >
            <span aria-hidden="true">×</span> Cross
          </button>
        </div>

        <div className="hs-ng-action-btns">
          <button
            type="button"
            className="hs-btn hs-btn-secondary hs-ng-tool-btn"
            disabled={state.status === 'won' || state.undoStack.length === 0}
            onClick={handleUndo}
          >
            Undo
          </button>
          <button
            type="button"
            className="hs-btn hs-btn-secondary hs-ng-tool-btn"
            disabled={state.status === 'won' || state.cells.every((c) => c === 0)}
            onClick={handleClear}
          >
            Clear
          </button>
        </div>
      </footer>

      <NonogramsVictoryModal
        open={victoryOpen}
        difficulty={state.difficulty}
        size={state.size}
        isDaily={state.isDaily}
        dailyDate={state.dailyDate}
        title={state.status === 'won' ? state.title : undefined}
        cells={state.cells.map((c) => (c === CELL_FILLED ? CELL_FILLED : 0))}
        elapsedMs={state.elapsedMs}
        isNewPersonalBest={isNewPersonalBest}
        stats={stats}
        onPlayAgain={!state.isDaily ? () => void handlePlayAgain() : undefined}
        onClose={() => setVictoryOpen(false)}
        onExitToLibrary={handleExit}
      />
    </section>
  );
}
