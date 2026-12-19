import type { ShellServices, SyncSaveTriggerReason } from '@hearthside/game-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  crownsDailyCacheKey,
  formatCrownsDifficultyLabel,
  formatCrownsSlotLabel,
  generatePracticeSeed,
  parseCrownsLaunchMode,
} from '../engine/daily';
import { countCrownsPlaced, createCrownsState, reduceCrowns } from '../engine/reducer';
import {
  CROWNS_STATE_SCHEMA_VERSION,
  extractCrownsSaveSummary,
  serializeCrownsState,
  tryDeserializeCrownsState,
} from '../engine/serialization';
import { getCrownsSettings } from '../engine/settings';
import {
  CROWNS_STATS_SCHEMA_VERSION,
  createEmptyCrownsStats,
  normalizeCrownsStats,
  recordCrownsGameCompleted,
  recordCrownsGameStarted,
  type CrownsProfileStats,
} from '../engine/stats';
import type { CrownsCell, CrownsDifficulty, CrownsPuzzle, CrownsState } from '../engine/types';
import { getDefaultCrownsWasmClient, type CrownsWasmClient } from '../wasm/crownsWasmClient';
import { CrownsBoard } from './CrownsBoard';
import { CrownsVictoryModal } from './CrownsVictoryModal';
import './crowns.css';

export interface CrownsGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClient?: CrownsWasmClient;
}

function formatMMSS(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function CrownsGame({ services, initialMode, wasmClient }: CrownsGameProps) {
  const clientRef = useRef<CrownsWasmClient>(wasmClient ?? getDefaultCrownsWasmClient());
  clientRef.current = wasmClient ?? clientRef.current;

  const crSettings = getCrownsSettings(services.settings);
  const launch = parseCrownsLaunchMode(initialMode);
  const [slotKey, setSlotKey] = useState<string>(launch.slot);
  const [difficulty, setDifficulty] = useState<CrownsDifficulty>(launch.difficulty);
  const [isDaily, setIsDaily] = useState<boolean>(launch.isDaily);

  const [state, setState] = useState<CrownsState | null>(null);
  const stateRef = useRef<CrownsState | null>(null);
  stateRef.current = state;

  const [stats, setStats] = useState<CrownsProfileStats>(createEmptyCrownsStats);
  const statsRef = useRef<CrownsProfileStats>(stats);
  statsRef.current = stats;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [victoryOpen, setVictoryOpen] = useState(false);

  const startedAtRef = useRef<string>(new Date().toISOString());
  const recordedWinRef = useRef<string | null>(null);

  const persistSave = useCallback(
    async (next: CrownsState, targetSlot: string, reason: SyncSaveTriggerReason = 'move') => {
      try {
        const nowIso = new Date().toISOString();
        const summary = extractCrownsSaveSummary(next);
        await services.storage.saveGame({
          schemaVersion: CROWNS_STATE_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'crowns',
          slot: targetSlot,
          updatedAt: nowIso,
          summary: {
            elapsedMs: summary.elapsedMs,
            label: formatCrownsSlotLabel(targetSlot),
            puzzleId: summary.puzzleId,
            completed: summary.completed,
            filledCells: summary.filledCells,
            progressLabel: `${next.size}×${next.size} · ${summary.filledCells}/${next.size} crowns${summary.completed ? ' (Solved)' : ''}`,
          },
          payload: serializeCrownsState(next),
        });
        void services.sync?.notifyGameSaved(targetSlot, reason);
      } catch {
        // Keep gameplay uninterrupted on transient storage errors.
      }
    },
    [services.activeProfile.id, services.storage, services.sync],
  );

  const recordWin = useCallback(
    async (wonState: CrownsState, targetSlot: string) => {
      if (recordedWinRef.current === wonState.puzzleId) return;
      recordedWinRef.current = wonState.puzzleId;

      services.audio.playSfx('win');
      setVictoryOpen(true);

      const outcome = recordCrownsGameCompleted(statsRef.current, {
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
          schemaVersion: CROWNS_STATS_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'crowns',
          updatedAt: nowIso,
          stats: outcome.stats,
        })
        .catch(() => {});

      await services.sync
        ?.recordPuzzleAttempt({
          profileId: services.activeProfile.id,
          gameId: 'crowns',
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
    [persistSave, services.activeProfile.id, services.audio, services.storage, services.sync],
  );

  const commitState = useCallback(
    (prev: CrownsState, next: CrownsState, targetSlot: string = slotKey) => {
      if (next === prev) return;
      stateRef.current = next;
      setState(next);

      if (next.status === 'won' && prev.status !== 'won') {
        void recordWin(next, targetSlot);
        return;
      }
      if (next.conflicts.length > prev.conflicts.length) {
        services.audio.playSfx('conflict');
      } else {
        services.audio.playSfx('tap');
      }
      void persistSave(next, targetSlot, 'move');
    },
    [persistSave, recordWin, services.audio, slotKey],
  );

  const loadDailyPuzzle = useCallback(
    async (date: string, diff: CrownsDifficulty): Promise<CrownsPuzzle> => {
      const cacheKey = crownsDailyCacheKey(date, diff);
      const cached = await services.storage.loadCachedPuzzle<CrownsPuzzle>(cacheKey);
      if (cached && typeof cached.size === 'number' && cached.size > 0) {
        return cached;
      }
      const puzzle = await clientRef.current.dailyPuzzle(date, diff);
      await services.storage.saveCachedPuzzle(cacheKey, puzzle).catch(() => {});
      return puzzle;
    },
    [services.storage],
  );

  const startFreshPuzzle = useCallback(
    async (targetDifficulty: CrownsDifficulty, targetDaily: boolean) => {
      const modeStr = targetDaily ? `daily-${targetDifficulty}` : targetDifficulty;
      const nextLaunch = parseCrownsLaunchMode(modeStr);
      setLoading(true);
      setError(null);
      setVictoryOpen(false);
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
        const updatedStats = recordCrownsGameStarted(statsRef.current, nextLaunch.difficulty);
        statsRef.current = updatedStats;
        setStats(updatedStats);
        await services.storage
          .saveStats({
            schemaVersion: CROWNS_STATS_SCHEMA_VERSION,
            profileId: services.activeProfile.id,
            gameId: 'crowns',
            updatedAt: new Date().toISOString(),
            stats: updatedStats,
          })
          .catch(() => {});

        const next = createCrownsState(puzzle);
        stateRef.current = next;
        setState(next);
        void persistSave(next, nextLaunch.slot, 'move');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to start Crowns.');
      } finally {
        setLoading(false);
      }
    },
    [loadDailyPuzzle, persistSave, services.activeProfile.id, services.storage],
  );

  useEffect(() => {
    let cancelled = false;
    const target = parseCrownsLaunchMode(initialMode);
    setDifficulty(target.difficulty);
    setIsDaily(target.isDaily);
    setSlotKey(target.slot);
    setLoading(true);
    setError(null);
    setVictoryOpen(false);
    startedAtRef.current = new Date().toISOString();

    void (async () => {
      try {
        const [savedStats, savedSlot] = await Promise.all([
          services.storage.loadStats(),
          services.storage.loadSave(target.slot),
        ]);
        if (cancelled) return;

        const normalizedStats = normalizeCrownsStats(savedStats?.stats);
        statsRef.current = normalizedStats;
        setStats(normalizedStats);

        if (savedSlot && typeof savedSlot.payload === 'string') {
          const restored = tryDeserializeCrownsState(savedSlot.payload);
          const sameDaily = !target.isDaily || restored?.dailyDate === target.dailyDate;
          if (restored && sameDaily && restored.status === 'playing') {
            stateRef.current = restored;
            setState(restored);
            setLoading(false);
            return;
          }
        }

        const puzzle =
          target.isDaily && target.dailyDate
            ? await loadDailyPuzzle(target.dailyDate, target.difficulty)
            : await clientRef.current.practicePuzzle(generatePracticeSeed(), target.difficulty);
        if (cancelled) return;

        const updatedStats = recordCrownsGameStarted(normalizedStats, target.difficulty);
        statsRef.current = updatedStats;
        setStats(updatedStats);
        await services.storage
          .saveStats({
            schemaVersion: CROWNS_STATS_SCHEMA_VERSION,
            profileId: services.activeProfile.id,
            gameId: 'crowns',
            updatedAt: new Date().toISOString(),
            stats: updatedStats,
          })
          .catch(() => {});

        const next = createCrownsState(puzzle);
        stateRef.current = next;
        setState(next);
        void persistSave(next, target.slot, 'move');
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load Crowns.');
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

  // Elapsed timer ticks while playing.
  useEffect(() => {
    if (!state || state.status !== 'playing') return;
    const id = window.setInterval(() => {
      const current = stateRef.current;
      if (!current || current.status !== 'playing') return;
      const next = reduceCrowns(current, { type: 'tick', deltaMs: 1000 });
      stateRef.current = next;
      setState(next);
    }, 1000);
    return () => window.clearInterval(id);
  }, [state?.puzzleId, state?.status]);

  const handleCycleCell = useCallback(
    (index: number) => {
      const current = stateRef.current;
      if (!current) return;
      const next = reduceCrowns(current, {
        type: 'cycleCell',
        index,
        autoCross: crSettings.autoCross,
      });
      commitState(current, next);
    },
    [commitState, crSettings.autoCross],
  );

  const handleSetCell = useCallback(
    (index: number, value: CrownsCell) => {
      const current = stateRef.current;
      if (!current) return;
      const next = reduceCrowns(current, {
        type: 'setCell',
        index,
        value,
        autoCross: crSettings.autoCross,
      });
      commitState(current, next);
    },
    [commitState, crSettings.autoCross],
  );

  const handleDragCrossBatch = useCallback(
    (indices: readonly number[], target: 'crossed' | 'empty') => {
      const current = stateRef.current;
      if (!current) return;
      const next = reduceCrowns(current, { type: 'applyDragCross', indices, target });
      if (next !== current) {
        stateRef.current = next;
        setState(next);
        void persistSave(next, slotKey, 'move');
      }
    },
    [persistSave, slotKey],
  );

  const handleUndo = useCallback(() => {
    const current = stateRef.current;
    if (!current || current.undoStack.length === 0) return;
    const next = reduceCrowns(current, { type: 'undo' });
    stateRef.current = next;
    setState(next);
    services.audio.playSfx('erase');
    void persistSave(next, slotKey, 'move');
  }, [persistSave, services.audio, slotKey]);

  const handleClear = useCallback(() => {
    const current = stateRef.current;
    if (!current) return;
    const next = reduceCrowns(current, { type: 'clearBoard' });
    if (next !== current) {
      stateRef.current = next;
      setState(next);
      services.audio.playSfx('erase');
      void persistSave(next, slotKey, 'move');
    }
  }, [persistSave, services.audio, slotKey]);

  const crownsPlaced = state ? countCrownsPlaced(state.cells) : 0;

  return (
    <div className="hs-cr-shell">
      <header className="hs-cr-header">
        <div className="hs-cr-header-left">
          <button
            type="button"
            className="hs-cr-icon-btn"
            onClick={() => services.onExitToLibrary()}
            aria-label="Back to library"
          >
            ← Back
          </button>
          <div className="hs-cr-title-group">
            <h1 className="hs-cr-title">Crowns</h1>
            <p className="hs-cr-subtitle">{formatCrownsSlotLabel(slotKey)}</p>
          </div>
        </div>
        <div className="hs-cr-header-right">
          <button
            type="button"
            className="hs-cr-icon-btn"
            onClick={() => void startFreshPuzzle(difficulty, false)}
            aria-label={`New ${formatCrownsDifficultyLabel(difficulty)} puzzle`}
          >
            New
          </button>
        </div>
      </header>

      {loading ? (
        <div className="hs-cr-loading" role="status" aria-live="polite">
          Preparing a unique-solution board…
        </div>
      ) : error || !state ? (
        <div className="hs-cr-loading">
          <div className="hs-cr-error-card" role="alert">
            <p>{error ?? 'Unable to load Crowns.'}</p>
            <button
              type="button"
              className="hs-cr-btn-primary"
              onClick={() => void startFreshPuzzle(difficulty, isDaily)}
            >
              Try Again
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="hs-cr-hud">
            <div className="hs-cr-metrics" aria-label="Game status">
              <span
                className="hs-cr-pill"
                aria-label={`${crownsPlaced} of ${state.size} crowns placed`}
              >
                <span aria-hidden="true">♛</span> {crownsPlaced}/{state.size}
              </span>
              <span
                className="hs-cr-pill"
                aria-label={`Elapsed time ${formatMMSS(state.elapsedMs)}`}
              >
                {formatMMSS(state.elapsedMs)}
              </span>
            </div>

            <div className="hs-cr-actions">
              <button
                type="button"
                className="hs-cr-icon-btn"
                disabled={state.status !== 'playing' || state.undoStack.length === 0}
                onClick={handleUndo}
              >
                Undo
              </button>
              <button
                type="button"
                className="hs-cr-icon-btn"
                disabled={state.status !== 'playing'}
                onClick={handleClear}
              >
                Clear
              </button>
            </div>
          </div>

          <div
            className={`hs-cr-status-bar${crSettings.highlightConflicts && state.conflicts.length > 0 ? ' hs-cr-status-bar--error' : ''}`}
            role="status"
            aria-live="polite"
          >
            {state.feedback ?? 'Tap to cycle: Empty → × → Crown · Drag to cross'}
          </div>

          <section className="hs-cr-board-stage" aria-label="Crowns play area">
            <CrownsBoard
              state={state}
              highlightConflicts={crSettings.highlightConflicts}
              onCycleCell={handleCycleCell}
              onSetCell={handleSetCell}
              onDragCrossBatch={handleDragCrossBatch}
              onUndo={handleUndo}
            />
          </section>

          <footer className="hs-cr-footer">
            <span>Arrows move · Space cycles · X crosses · C crowns · Z undoes</span>
          </footer>

          <CrownsVictoryModal
            open={victoryOpen}
            difficulty={state.difficulty}
            isDaily={state.isDaily}
            elapsedMs={state.elapsedMs}
            currentDailyStreak={stats.currentDailyStreak}
            bestDailyStreak={stats.bestDailyStreak}
            onPlayAgain={() => void startFreshPuzzle(state.difficulty, false)}
            onBackToPlay={() => services.onExitToLibrary()}
            onClose={() => setVictoryOpen(false)}
          />
        </>
      )}
    </div>
  );
}
