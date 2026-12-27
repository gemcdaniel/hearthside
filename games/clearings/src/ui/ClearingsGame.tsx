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
import { ClearingsSummaryModal, type ClearingsLeaderboardStatus } from './ClearingsSummaryModal';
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
  const h2h = services.headToHead?.room.gameId === 'clearings' ? services.headToHead : undefined;
  const isH2H = Boolean(h2h);
  const isH2HCountdown = isH2H && h2h?.room.state === 'countdown';
  const h2hPuzzle = h2h?.room.clearingsPuzzle;
  const h2hMyView = h2h?.room.myClearings;
  const h2hLocalPlayer = h2h?.room.players.find((p) => p.profileId === h2h.localRemoteProfileId);

  const clientRef = useRef<ClearingsWasmClient>(wasmClient ?? getDefaultClearingsWasmClient());
  clientRef.current = wasmClient ?? clientRef.current;

  const launch = parseClearingsLaunchMode(initialMode);
  const h2hSlotKey = h2h ? `h2h:${h2h.roomCode}` : '';
  const [slotKey, setSlotKey] = useState<string>(h2h ? h2hSlotKey : launch.slot);
  const [difficulty, setDifficulty] = useState<ClearingsDifficulty>(
    h2h ? (h2h.room.difficulty ?? 'easy') : launch.difficulty,
  );
  const [isDaily, setIsDaily] = useState<boolean>(!h2h && launch.isDaily);

  const [state, setState] = useState<ClearingsState | null>(null);
  const stateRef = useRef<ClearingsState | null>(null);
  stateRef.current = state;

  const [stats, setStats] = useState<ClearingsProfileStats>(createEmptyClearingsStats);
  const statsRef = useRef<ClearingsProfileStats>(stats);
  statsRef.current = stats;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [leaderboardStatus, setLeaderboardStatus] = useState<ClearingsLeaderboardStatus | null>(
    null,
  );
  const [countdownSeconds, setCountdownSeconds] = useState<number>(3);

  const busyRef = useRef(false);
  const startedAtRef = useRef<string>(new Date().toISOString());
  const recordedWinRef = useRef<string | null>(null);
  const serverOffsetMsRef = useRef<number>(0);
  const localFlagsRef = useRef<boolean[]>([]);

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

  const persistH2HFlags = useCallback(
    async (roomSlot: string, puzzleId: string, flagged: readonly boolean[]) => {
      if (!stateRef.current) return;
      try {
        await services.storage.saveGame({
          schemaVersion: CLEARINGS_STATE_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'clearings',
          slot: roomSlot,
          updatedAt: new Date().toISOString(),
          summary: {
            elapsedMs: Math.round(stateRef.current.elapsedMs),
            label: `Race ${roomSlot.replace(/^h2h:/, '')}`,
            puzzleId,
            completed: stateRef.current.status !== 'playing',
            filledCells: countClearingsRevealedSafe(stateRef.current),
            progressLabel: 'Head-to-Head Clearings',
          },
          payload: JSON.stringify({ puzzleId, flagged }),
        });
      } catch {
        // Non-blocking flag persistence.
      }
    },
    [services.activeProfile.id, services.storage],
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

      if (!isH2H && wonState.isDaily && wonState.dailyDate && services.leaderboards) {
        setLeaderboardStatus({ kind: 'submitting' });
        void services.leaderboards
          .submitResult({
            puzzleId: wonState.puzzleId,
            mode: 'daily',
            dailyDate: wonState.dailyDate,
            difficulty: wonState.difficulty,
            revealed: [...wonState.revealed],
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
      isH2H,
      persistSave,
      services.activeProfile.id,
      services.leaderboards,
      services.storage,
      services.sync,
    ],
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

  // Track server clock offset and 3-2-1 countdown timer for H2H Clearings races.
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

  // Restore local flags from IndexedDB when entering or reconnecting to an H2H room.
  useEffect(() => {
    if (!isH2H || !h2hPuzzle) return;
    let cancelled = false;
    void (async () => {
      const total = h2hPuzzle.rows * h2hPuzzle.cols;
      let restoredFlags = Array<boolean>(total).fill(false);
      try {
        const saved = await services.storage.loadSave(h2hSlotKey);
        if (saved && typeof saved.payload === 'string') {
          const parsed = JSON.parse(saved.payload) as {
            puzzleId?: string;
            flagged?: unknown;
          };
          if (
            parsed.puzzleId === h2hPuzzle.puzzleId &&
            Array.isArray(parsed.flagged) &&
            parsed.flagged.length === total
          ) {
            restoredFlags = parsed.flagged.map((v) => Boolean(v));
          }
        }
      } catch {
        // Ignore corrupt local flag cache.
      }
      if (!cancelled) {
        localFlagsRef.current = restoredFlags;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isH2H, h2hPuzzle?.puzzleId, h2hPuzzle?.rows, h2hPuzzle?.cols, h2hSlotKey, services.storage]);

  // Sync H2H Clearings state from authoritative server snapshots.
  useEffect(() => {
    if (!isH2H || !h2hPuzzle) return;
    const total = h2hPuzzle.rows * h2hPuzzle.cols;
    const revealed =
      h2hMyView && h2hMyView.revealed.length === total
        ? [...h2hMyView.revealed]
        : Array<boolean>(total).fill(false);
    const adjacentCounts =
      h2hMyView && h2hMyView.adjacentCounts.length === total
        ? [...h2hMyView.adjacentCounts]
        : Array<number>(total).fill(-1);
    const baseFlags =
      localFlagsRef.current.length === total
        ? [...localFlagsRef.current]
        : Array<boolean>(total).fill(false);
    const flagged = baseFlags.map((f, i) => (revealed[i] ? false : f));
    localFlagsRef.current = flagged;

    const status =
      h2hLocalPlayer?.status === 'finished'
        ? 'won'
        : h2hLocalPlayer?.status === 'dnf'
          ? 'lost'
          : 'playing';
    const hasStarted = revealed.some(Boolean) || status !== 'playing';
    const elapsedMs =
      h2hLocalPlayer?.elapsedMs !== undefined
        ? h2hLocalPlayer.elapsedMs
        : stateRef.current?.puzzleId === h2hPuzzle.puzzleId
          ? stateRef.current.elapsedMs
          : 0;
    const toolMode: ClearingsToolMode = stateRef.current?.toolMode ?? 'dig';

    const synced: ClearingsState = {
      puzzleId: h2hPuzzle.puzzleId,
      difficulty: h2hPuzzle.difficulty,
      rows: h2hPuzzle.rows,
      cols: h2hPuzzle.cols,
      mineCount: h2hPuzzle.mineCount,
      startRow: h2hPuzzle.startRow,
      startCol: h2hPuzzle.startCol,
      totalSafe: h2hPuzzle.totalSafe,
      isDaily: false,
      seed: 0,
      engineVersion: '1.0.0',
      ...(h2hMyView?.mines ? { mines: [...h2hMyView.mines] } : {}),
      revealed,
      flagged,
      adjacentCounts,
      toolMode,
      hasStarted,
      hitMineIndex: h2hMyView?.hitMineIndex ?? null,
      elapsedMs,
      status,
      feedback: status === 'lost' ? 'Hit a hidden mine.' : null,
    };

    setDifficulty(h2hPuzzle.difficulty);
    setIsDaily(false);
    setSlotKey(h2hSlotKey);
    setLoading(false);
    setError(null);
    stateRef.current = synced;
    setState(synced);
  }, [isH2H, h2hPuzzle, h2hMyView, h2hLocalPlayer?.status, h2hLocalPlayer?.elapsedMs, h2hSlotKey]);

  useEffect(() => {
    if (isH2H) {
      return;
    }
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
  }, [initialMode, isH2H, services.activeProfile.id]);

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
        if (isH2H) {
          localFlagsRef.current = [...next.flagged];
          stateRef.current = next;
          setState(next);
          void persistH2HFlags(h2hSlotKey, current.puzzleId, next.flagged);
        } else {
          commitState(next, slotKey, true, 'move');
        }
      }
    },
    [commitState, h2hSlotKey, isH2H, persistH2HFlags, slotKey],
  );

  const runReveal = useCallback(
    async (kind: 'flood' | 'chord', row: number, col: number) => {
      const current = stateRef.current;
      if (!current || current.status !== 'playing' || busyRef.current) {
        return;
      }
      if (isH2H && h2h) {
        const flaggedIndices: number[] = [];
        for (let i = 0; i < current.flagged.length; i++) {
          if (current.flagged[i]) flaggedIndices.push(i);
        }
        if (kind === 'chord') {
          h2h.chordClearingsCell?.(row, col, flaggedIndices);
        } else {
          h2h.revealClearingsCell?.(row, col, flaggedIndices);
        }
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
    [commitState, h2h, isH2H, persistSave, recordWin, slotKey],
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
            aria-label="Back to Play"
          >
            ← Play
          </button>
          <div className="hs-cl-title-group">
            <h1 className="hs-cl-title">Clearings</h1>
            <p className="hs-cl-subtitle">{formatClearingsSlotLabel(slotKey)}</p>
          </div>
        </div>
        <div className="hs-cl-header-right">
          {!isH2H ? (
            <button
              type="button"
              className="hs-cl-icon-btn"
              onClick={() => void startFreshPuzzle(difficulty, false)}
              aria-label={`New ${formatClearingsDifficultyLabel(difficulty)} meadow`}
            >
              New
            </button>
          ) : null}
        </div>
      </header>

      {isH2HCountdown ? (
        <div className="hs-cl-loading" role="status" aria-live="polite">
          Starting Clearings race in {countdownSeconds}…
        </div>
      ) : loading ? (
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
            open={!isH2H && summaryOpen}
            status={state.status}
            difficulty={state.difficulty}
            isDaily={state.isDaily}
            elapsedMs={state.elapsedMs}
            bestTimeMs={bestTimeMs}
            leaderboardStatus={leaderboardStatus}
            onViewLeaderboard={
              state.isDaily && state.dailyDate && services.leaderboards
                ? () =>
                    services.leaderboards?.openLeaderboard({
                      kind: 'daily',
                      gameId: 'clearings',
                      date: state.dailyDate,
                      difficulty: state.difficulty,
                    })
                : undefined
            }
            onPlayAgain={() => void startFreshPuzzle(state.difficulty, false)}
            onBackToLibrary={() => services.onExitToLibrary()}
            onClose={() => setSummaryOpen(false)}
          />
        </>
      )}
    </div>
  );
}
