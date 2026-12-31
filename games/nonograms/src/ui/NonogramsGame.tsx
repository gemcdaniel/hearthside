import type {
  RoomNonogramsPuzzleSnapshot,
  ShellServices,
  SyncSaveTriggerReason,
} from '@hearthside/game-core';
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
import { NonogramsVictoryModal, type NonogramsLeaderboardStatus } from './NonogramsVictoryModal';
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

function toPuzzleFromH2HSnapshot(snapshot: RoomNonogramsPuzzleSnapshot): NonogramsPuzzle {
  return {
    id: snapshot.puzzleId,
    difficulty: snapshot.difficulty,
    size: snapshot.size,
    rowClues: snapshot.rowClues.map((row) => [...row]),
    colClues: snapshot.colClues.map((col) => [...col]),
    totalFilled: snapshot.totalFilled,
    seed: 0,
    engineVersion: '1.0.0',
  };
}

export function NonogramsGame({ services, initialMode, wasmClient }: NonogramsGameProps) {
  const h2h = services.headToHead?.room.gameId === 'nonograms' ? services.headToHead : undefined;
  const isH2H = Boolean(h2h);
  const isH2HCountdown = isH2H && h2h?.room.state === 'countdown';
  const h2hPuzzle = h2h?.room.nonogramsPuzzle;

  const launch = parseNonogramsLaunchMode(initialMode);
  const activeSlot = h2h ? `h2h:${h2h.roomCode}` : launch.slot;
  const ngSettings = getNonogramsSettings(services.settings);
  const effectiveFlagWrongCell = !isH2H && ngSettings.flagWrongCell;
  const clientRef = useRef<NonogramsWasmClient>(wasmClient ?? getDefaultNonogramsWasmClient());
  clientRef.current = wasmClient ?? clientRef.current;

  const [state, setState] = useState<NonogramsState | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState<number>(3);
  const [stats, setStats] = useState<NonogramsProfileStats>(createEmptyNonogramsStats);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [victoryOpen, setVictoryOpen] = useState(false);
  const [isNewPersonalBest, setIsNewPersonalBest] = useState(false);
  const [leaderboardStatus, setLeaderboardStatus] = useState<NonogramsLeaderboardStatus>(null);

  const stateRef = useRef<NonogramsState | null>(null);
  stateRef.current = state;
  const statsRef = useRef<NonogramsProfileStats>(stats);
  statsRef.current = stats;
  const startedAtRef = useRef<string>(new Date().toISOString());
  const lastTickAtRef = useRef<number>(Date.now());
  const serverOffsetMsRef = useRef<number>(0);
  const h2hRef = useRef(h2h);
  h2hRef.current = h2h;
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
          slot: activeSlot,
          updatedAt: new Date().toISOString(),
          summary: {
            elapsedMs: summary.elapsedMs,
            label: isH2H ? `Race ${h2h?.roomCode ?? ''}` : formatNonogramsSlotLabel(launch.slot),
            puzzleId: summary.puzzleId,
            completed: summary.completed,
            filledCells: summary.filledCells,
            progressLabel: `${nextState.size}×${nextState.size} · ${pct}%${summary.completed ? ' (Solved)' : ''}`,
          },
          payload: serializeNonogramsState(nextState),
        });
        dirtyRef.current = false;
        if (!isH2H) {
          void services.sync?.notifyGameSaved(activeSlot, reason);
        }
      } catch {
        // Ignore transient IndexedDB failures during gameplay.
      }
    },
    [
      activeSlot,
      h2h?.roomCode,
      isH2H,
      launch.slot,
      services.activeProfile.id,
      services.storage,
      services.sync,
    ],
  );

  const finalizeVictory = useCallback(
    async (wonState: NonogramsState) => {
      if (completedRecordedRef.current === wonState.puzzleId) {
        return;
      }
      completedRecordedRef.current = wonState.puzzleId;

      if (isH2H && h2h) {
        services.audio.playSfx('win');
        h2h.reportProgress(wonState.totalFilled);
        await persistState(wonState, 'complete');
        h2h.submitNonogramsGrid?.(wonState.cells.map((c) => c === CELL_FILLED));
        return;
      }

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
          elapsedMs: Math.max(1, Math.round(wonState.elapsedMs)),
          hintsUsed: wonState.wrongFills,
          startedAt: startedAtRef.current,
          completedAt: nowIso,
          updatedAt: nowIso,
        })
        .catch(() => {});

      await persistState(wonState, 'complete');

      if (wonState.isDaily && wonState.dailyDate && services.leaderboards) {
        setLeaderboardStatus({ kind: 'submitting' });
        void services.leaderboards
          .submitResult({
            puzzleId: wonState.puzzleId,
            mode: 'daily',
            dailyDate: wonState.dailyDate,
            difficulty: wonState.difficulty,
            grid: wonState.cells.map((c) => c === CELL_FILLED),
            elapsedMs: Math.max(1, Math.round(wonState.elapsedMs)),
            hintsUsed: 0,
            completedAt: nowIso,
          })
          .then((lbOutcome) => {
            if (completedRecordedRef.current !== wonState.puzzleId) {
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
            if (completedRecordedRef.current === wonState.puzzleId) {
              setLeaderboardStatus({ kind: 'queued' });
            }
          });
      }
    },
    [
      h2h,
      isH2H,
      persistState,
      services.activeProfile.id,
      services.audio,
      services.leaderboards,
      services.storage,
      services.sync,
    ],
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

  // Track server clock offset and 3-2-1 countdown timer for H2H Nonograms races.
  useEffect(() => {
    if (!h2h?.room.serverTime) {
      return;
    }
    const parsedServer = Date.parse(h2h.room.serverTime);
    if (Number.isFinite(parsedServer)) {
      serverOffsetMsRef.current = parsedServer - Date.now();
    }
  }, [h2h?.room.serverTime]);

  useEffect(() => {
    if (!isH2HCountdown || !h2h?.room.startAt) {
      return undefined;
    }
    const startMs = Date.parse(h2h.room.startAt);
    if (!Number.isFinite(startMs)) {
      return undefined;
    }
    const updateCountdown = () => {
      const remainingMs = startMs - (Date.now() + serverOffsetMsRef.current);
      setCountdownSeconds(Math.max(1, Math.ceil(remainingMs / 1000)));
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 100);
    return () => window.clearInterval(timer);
  }, [h2h?.room.startAt, isH2HCountdown]);

  // Initialize from IndexedDB or fresh puzzle (solo or H2H).
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setLeaderboardStatus(null);

    if (isH2H) {
      async function initH2H() {
        const currentH2H = h2hRef.current;
        const currentPuzzle = currentH2H?.room.nonogramsPuzzle;
        if (!currentH2H || !currentPuzzle) {
          if (!cancelled) {
            setLoadError('Waiting for race puzzle from server…');
            setLoading(false);
          }
          return;
        }
        try {
          const savedRecord = await services.storage.loadSave(activeSlot);
          if (savedRecord) {
            const restored = tryDeserializeNonogramsState(savedRecord.payload);
            if (restored && restored.puzzleId === currentPuzzle.puzzleId) {
              if (!cancelled) {
                lastTickAtRef.current = Date.now();
                completedRecordedRef.current = restored.status === 'won' ? restored.puzzleId : null;
                setState(restored);
                stateRef.current = restored;
                setVictoryOpen(false);
                setLoading(false);
                currentH2H.reportProgress(countFilledCells(restored.cells));
              }
              return;
            }
          }

          const fresh = createNonogramsState(toPuzzleFromH2HSnapshot(currentPuzzle), {
            isDaily: false,
          });
          if (!cancelled) {
            lastTickAtRef.current = Date.now();
            completedRecordedRef.current = null;
            setState(fresh);
            stateRef.current = fresh;
            setVictoryOpen(false);
            setLoading(false);
            dirtyRef.current = true;
            void persistState(fresh, 'move');
          }
        } catch (err: unknown) {
          if (!cancelled) {
            setLoadError(err instanceof Error ? err.message : 'Unable to start race puzzle.');
            setLoading(false);
          }
        }
      }

      void initH2H();
      return () => {
        cancelled = true;
      };
    }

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
  }, [
    activeSlot,
    h2hPuzzle?.puzzleId,
    isH2H,
    launch.slot,
    persistState,
    services.activeProfile.id,
    services.storage,
    startFreshPuzzle,
  ]);

  // Elapsed timer tick while playing.
  useEffect(() => {
    if (!state || state.status !== 'playing' || victoryOpen || isH2HCountdown) {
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
  }, [isH2HCountdown, state?.status, victoryOpen]);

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
      if (!current || current.status !== 'playing' || isH2HCountdown) {
        return;
      }
      const reduced = reduceNonograms(
        current,
        nonogramsActions.applyStroke(indices, targetState, effectiveFlagWrongCell),
      );
      if (reduced === current) {
        return;
      }
      const flushDelta =
        reduced.status === 'won'
          ? Math.max(0, Math.min(1500, Date.now() - lastTickAtRef.current))
          : 0;
      const next =
        flushDelta > 0 ? { ...reduced, elapsedMs: reduced.elapsedMs + flushDelta } : reduced;
      stateRef.current = next;
      setState(next);
      dirtyRef.current = true;

      if (next.status === 'won') {
        void finalizeVictory(next);
        return;
      }

      if (isH2H && h2h) {
        h2h.reportProgress(countFilledCells(next.cells));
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
    [
      effectiveFlagWrongCell,
      finalizeVictory,
      h2h,
      isH2H,
      isH2HCountdown,
      persistState,
      services.audio,
    ],
  );

  const handleUndo = useCallback(() => {
    const current = stateRef.current;
    if (
      !current ||
      current.status !== 'playing' ||
      isH2HCountdown ||
      current.undoStack.length === 0
    ) {
      return;
    }
    const next = reduceNonograms(current, nonogramsActions.undo());
    stateRef.current = next;
    setState(next);
    dirtyRef.current = true;
    if (isH2H && h2h) {
      h2h.reportProgress(countFilledCells(next.cells));
    }
    services.audio.playSfx('erase');
    void persistState(next, 'move');
  }, [h2h, isH2H, isH2HCountdown, persistState, services.audio]);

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
    if (!current || current.status !== 'playing' || isH2HCountdown) {
      return;
    }
    const next = reduceNonograms(current, nonogramsActions.clearBoard());
    if (next === current) {
      return;
    }
    stateRef.current = next;
    setState(next);
    dirtyRef.current = true;
    if (isH2H && h2h) {
      h2h.reportProgress(0);
    }
    services.audio.playSfx('erase');
    void persistState(next, 'move');
  }, [h2h, isH2H, isH2HCountdown, persistState, services.audio]);

  const handlePlayAgain = useCallback(async () => {
    if (launch.playType === 'daily' || isH2H) {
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
  }, [isH2H, launch.playType, startFreshPuzzle]);

  const handleExit = useCallback(() => {
    if (dirtyRef.current && stateRef.current) {
      void persistState(stateRef.current, 'pause');
    }
    if (h2h) {
      h2h.leaveMatch();
      return;
    }
    services.onExitToLibrary();
  }, [h2h, persistState, services]);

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
    <section className="hs-ng-page" aria-label="Nonograms" data-h2h={isH2H ? 'true' : 'false'}>
      <header className="hs-ng-hud">
        <div className="hs-ng-hud-left">
          <button
            type="button"
            className="hs-btn hs-btn-secondary hs-ng-hud-btn"
            aria-label={isH2H ? 'Leave Race' : 'Back to Play'}
            onClick={handleExit}
          >
            {isH2H ? 'Leave Race' : '← Play'}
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
          {!isH2H && launch.playType !== 'daily' ? (
            <button
              type="button"
              className="hs-btn hs-btn-secondary hs-ng-hud-btn"
              onClick={() => void handlePlayAgain()}
            >
              New
            </button>
          ) : null}
          {!isH2H && state.status === 'won' ? (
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

      <div className="hs-ng-stage">
        <NonogramsBoard
          size={state.size}
          rowClues={state.rowClues}
          colClues={state.colClues}
          cells={state.cells}
          solution={isH2H ? undefined : state.solution}
          toolMode={state.toolMode}
          flagWrongCell={effectiveFlagWrongCell}
          disabled={isH2HCountdown || state.status === 'won'}
          onApplyStroke={handleApplyStroke}
          onToggleToolMode={handleToggleToolMode}
          onUndo={handleUndo}
        />
        {isH2HCountdown ? (
          <div className="hs-ng-countdown-overlay" role="status" aria-live="assertive">
            <span className="hs-ng-countdown-label">Race starting in</span>
            <span className="hs-ng-countdown-number hs-tabular">{countdownSeconds}</span>
          </div>
        ) : null}
      </div>

      <footer className="hs-ng-controls" role="toolbar" aria-label="Nonograms tools">
        <div className="hs-ng-tool-toggle" role="group" aria-label="Paint tool">
          <button
            type="button"
            className={`hs-btn hs-ng-tool-btn ${state.toolMode === 'fill' ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
            aria-pressed={state.toolMode === 'fill'}
            disabled={state.status === 'won'}
            onClick={() => {
              const current = stateRef.current;
              if (!current || current.status === 'won') {
                return;
              }
              const next = reduceNonograms(current, nonogramsActions.setToolMode('fill'));
              if (next === current) {
                return;
              }
              stateRef.current = next;
              setState(next);
              dirtyRef.current = true;
              services.audio.playSfx('tap');
              void persistState(next, 'move');
            }}
          >
            <span aria-hidden="true">■</span> Fill
          </button>
          <button
            type="button"
            className={`hs-btn hs-ng-tool-btn ${state.toolMode === 'cross' ? 'hs-btn-primary' : 'hs-btn-secondary'}`}
            aria-pressed={state.toolMode === 'cross'}
            disabled={state.status === 'won'}
            onClick={() => {
              const current = stateRef.current;
              if (!current || current.status === 'won') {
                return;
              }
              const next = reduceNonograms(current, nonogramsActions.setToolMode('cross'));
              if (next === current) {
                return;
              }
              stateRef.current = next;
              setState(next);
              dirtyRef.current = true;
              services.audio.playSfx('tap');
              void persistState(next, 'move');
            }}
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

      {!isH2H ? (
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
          leaderboardStatus={leaderboardStatus}
          onOpenLeaderboard={
            state.isDaily && state.dailyDate && services.leaderboards
              ? () =>
                  services.leaderboards?.openLeaderboard({
                    kind: 'daily',
                    gameId: 'nonograms',
                    date: state.dailyDate ?? '',
                    difficulty: state.difficulty,
                  })
              : undefined
          }
          onPlayAgain={!state.isDaily ? () => void handlePlayAgain() : undefined}
          onClose={() => setVictoryOpen(false)}
          onExitToLibrary={handleExit}
        />
      ) : null}
    </section>
  );
}
