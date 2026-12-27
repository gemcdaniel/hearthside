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
import { CrownsVictoryModal, type CrownsLeaderboardStatus } from './CrownsVictoryModal';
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
  const h2h = services.headToHead?.room.gameId === 'crowns' ? services.headToHead : undefined;
  const isH2H = Boolean(h2h);
  const isH2HCountdown = isH2H && h2h?.room.state === 'countdown';
  const h2hPuzzle = h2h?.room.crownsPuzzle;

  const clientRef = useRef<CrownsWasmClient>(wasmClient ?? getDefaultCrownsWasmClient());
  clientRef.current = wasmClient ?? clientRef.current;

  const crSettings = getCrownsSettings(services.settings);
  const launch = parseCrownsLaunchMode(initialMode);
  const h2hSlotKey = h2h ? `h2h:${h2h.roomCode}` : '';
  const [slotKey, setSlotKey] = useState<string>(h2h ? h2hSlotKey : launch.slot);
  const [difficulty, setDifficulty] = useState<CrownsDifficulty>(
    h2h ? (h2h.room.difficulty ?? 'easy') : launch.difficulty,
  );
  const [isDaily, setIsDaily] = useState<boolean>(!h2h && launch.isDaily);

  const [state, setState] = useState<CrownsState | null>(null);
  const stateRef = useRef<CrownsState | null>(null);
  stateRef.current = state;

  const [stats, setStats] = useState<CrownsProfileStats>(createEmptyCrownsStats);
  const statsRef = useRef<CrownsProfileStats>(stats);
  statsRef.current = stats;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [victoryOpen, setVictoryOpen] = useState(false);
  const [leaderboardStatus, setLeaderboardStatus] = useState<CrownsLeaderboardStatus | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState<number>(3);

  const startedAtRef = useRef<string>(new Date().toISOString());
  const recordedWinRef = useRef<string | null>(null);
  const serverOffsetMsRef = useRef<number>(0);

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

      if (isH2H && h2h) {
        services.audio.playSfx('win');
        h2h.reportProgress(wonState.size);
        await persistSave(wonState, targetSlot, 'complete');
        h2h.submitCrownsGrid?.(wonState.cells.map((c) => c === 'crown'));
        return;
      }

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

      if (wonState.isDaily && wonState.dailyDate && services.leaderboards) {
        setLeaderboardStatus({ kind: 'submitting' });
        void services.leaderboards
          .submitResult({
            puzzleId: wonState.puzzleId,
            mode: 'daily',
            dailyDate: wonState.dailyDate,
            difficulty: wonState.difficulty,
            crowns: wonState.cells.map((c) => c === 'crown'),
            elapsedMs: Math.max(1, Math.round(wonState.elapsedMs)),
            hintsUsed: 0,
            completedAt: nowIso,
          })
          .then((lbOutcome) => {
            if (recordedWinRef.current !== wonState.puzzleId) {
              return;
            }
            if (lbOutcome.status === 'submitted') {
              setLeaderboardStatus({
                kind: 'ranked',
                householdRank: lbOutcome.result.rank,
                totalHouseholdEntries: lbOutcome.result.totalEntries,
              });
            } else if (lbOutcome.status === 'queued') {
              setLeaderboardStatus({ kind: 'queued' });
            } else {
              setLeaderboardStatus(null);
            }
          })
          .catch(() => {
            if (recordedWinRef.current === wonState.puzzleId) {
              setLeaderboardStatus({ kind: 'queued' });
            }
          });
      }
    },
    [
      h2h,
      isH2H,
      persistSave,
      services.activeProfile.id,
      services.audio,
      services.leaderboards,
      services.storage,
      services.sync,
    ],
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
      if (isH2H && h2h) {
        const validCount = Math.max(0, countCrownsPlaced(next.cells) - next.conflicts.length);
        h2h.reportProgress(validCount);
      }
      void persistSave(next, targetSlot, 'move');
    },
    [h2h, isH2H, persistSave, recordWin, services.audio, slotKey],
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

  // Track server clock offset and 3-2-1 countdown timer for H2H Crowns races.
  useEffect(() => {
    if (!h2h?.room.serverTime) return;
    const parsedServer = Date.parse(h2h.room.serverTime);
    if (Number.isFinite(parsedServer)) {
      serverOffsetMsRef.current = parsedServer - Date.now();
    }
  }, [h2h?.room.serverTime]);

  useEffect(() => {
    if (!isH2HCountdown || !h2h?.room.startAt) return undefined;
    const startMs = Date.parse(h2h.room.startAt);
    if (!Number.isFinite(startMs)) return undefined;
    const updateCountdown = () => {
      const remainingMs = startMs - (Date.now() + serverOffsetMsRef.current);
      setCountdownSeconds(Math.max(1, Math.ceil(remainingMs / 1000)));
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 100);
    return () => window.clearInterval(timer);
  }, [h2h?.room.startAt, isH2HCountdown]);

  // Hydrate H2H Crowns puzzle & restore local board state on reconnect.
  useEffect(() => {
    if (!isH2H || !h2hPuzzle) return;
    let cancelled = false;
    setSlotKey(h2hSlotKey);
    setDifficulty(h2hPuzzle.difficulty);
    setIsDaily(false);
    setVictoryOpen(false);
    void (async () => {
      try {
        const saved = await services.storage.loadSave(h2hSlotKey);
        if (saved && typeof saved.payload === 'string') {
          const restored = tryDeserializeCrownsState(saved.payload);
          if (restored && restored.puzzleId === h2hPuzzle.puzzleId) {
            if (!cancelled) {
              stateRef.current = restored;
              setState(restored);
              setLoading(false);
              h2h?.reportProgress(
                Math.max(0, countCrownsPlaced(restored.cells) - restored.conflicts.length),
              );
            }
            return;
          }
        }
        const fresh = createCrownsState({
          id: h2hPuzzle.puzzleId,
          difficulty: h2hPuzzle.difficulty,
          size: h2hPuzzle.size,
          regions: [...h2hPuzzle.regions],
          seed: 0,
          engineVersion: '1.0.0',
        });
        if (!cancelled) {
          recordedWinRef.current = null;
          stateRef.current = fresh;
          setState(fresh);
          setLoading(false);
          void persistSave(fresh, h2hSlotKey, 'move');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to start Crowns race.');
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isH2H, h2hPuzzle?.puzzleId, h2hSlotKey]);

  useEffect(() => {
    if (isH2H) return;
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
  }, [initialMode, isH2H, services.activeProfile.id]);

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
            aria-label="Back to Play"
          >
            ← Play
          </button>
          <div className="hs-cr-title-group">
            <h1 className="hs-cr-title">Crowns</h1>
            <p className="hs-cr-subtitle">{formatCrownsSlotLabel(slotKey)}</p>
          </div>
        </div>
        <div className="hs-cr-header-right">
          {!isH2H ? (
            <button
              type="button"
              className="hs-cr-icon-btn"
              onClick={() => void startFreshPuzzle(difficulty, false)}
              aria-label={`New ${formatCrownsDifficultyLabel(difficulty)} puzzle`}
            >
              New
            </button>
          ) : null}
        </div>
      </header>

      {isH2HCountdown ? (
        <div className="hs-cr-loading" role="status" aria-live="polite">
          Starting Crowns race in {countdownSeconds}…
        </div>
      ) : loading ? (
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
            open={!isH2H && victoryOpen}
            difficulty={state.difficulty}
            isDaily={state.isDaily}
            elapsedMs={state.elapsedMs}
            currentDailyStreak={stats.currentDailyStreak}
            bestDailyStreak={stats.bestDailyStreak}
            leaderboardStatus={leaderboardStatus}
            onViewLeaderboard={
              state.isDaily && state.dailyDate && services.leaderboards
                ? () =>
                    services.leaderboards?.openLeaderboard({
                      kind: 'daily',
                      gameId: 'crowns',
                      date: state.dailyDate,
                      difficulty: state.difficulty,
                    })
                : undefined
            }
            onPlayAgain={() => void startFreshPuzzle(state.difficulty, false)}
            onBackToPlay={() => services.onExitToLibrary()}
            onClose={() => setVictoryOpen(false)}
          />
        </>
      )}
    </div>
  );
}
