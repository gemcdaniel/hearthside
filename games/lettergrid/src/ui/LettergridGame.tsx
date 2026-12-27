import type { ShellServices, SyncSaveTriggerReason } from '@hearthside/game-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatLettergridShortDifficultyLabel,
  formatLettergridSlotLabel,
  generatePracticeSeed,
  lettergridDailyCacheKey,
  parseLettergridLaunchMode,
} from '../engine/daily';
import { findPathForTypedPrefix, scoreLettergridLength, spellPathWord } from '../engine/path';
import { createLettergridState, lettergridActions, reduceLettergrid } from '../engine/reducer';
import {
  LETTERGRID_STATE_SCHEMA_VERSION,
  extractLettergridSaveSummary,
  serializeLettergridState,
  tryDeserializeLettergridState,
} from '../engine/serialization';
import {
  LETTERGRID_STATS_SCHEMA_VERSION,
  createEmptyLettergridStats,
  normalizeLettergridStats,
  recordLettergridGameCompleted,
  recordLettergridGameStarted,
  type LettergridProfileStats,
} from '../engine/stats';
import type { CellCoord, LettergridPuzzle, LettergridState, SolvedWord } from '../engine/types';
import {
  getDefaultLettergridWasmClient,
  type LettergridWasmClient,
} from '../wasm/lettergridWasmClient';
import { LettergridBoard } from './LettergridBoard';
import { LettergridSummaryModal, type LettergridLeaderboardStatus } from './LettergridSummaryModal';
import './lettergrid.css';

export interface LettergridGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClient?: LettergridWasmClient;
}

function formatMMSS(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function toPuzzleInput(state: LettergridState): LettergridPuzzle {
  return {
    id: state.puzzleId,
    difficulty: state.difficulty,
    size: state.size,
    minWordLen: state.minWordLen,
    durationSec: state.durationSec,
    cells: state.cells,
    totalWords: state.totalWords,
    maxScore: state.maxScore,
    seed: 0,
    ...(state.dailyDate ? { dailyDate: state.dailyDate } : {}),
    engineVersion: '1.0.0',
  };
}

export function LettergridGame({ services, initialMode, wasmClient }: LettergridGameProps) {
  const launch = parseLettergridLaunchMode(initialMode);
  const h2h = services.headToHead;
  const isH2H = Boolean(h2h);
  const h2hRef = useRef(h2h);
  h2hRef.current = h2h;
  const h2hRoomCode = h2h?.roomCode ?? null;
  const h2hRoomState = h2h?.room.state ?? null;
  const h2hStartAt = h2h?.room.startAt ?? null;
  const h2hEndsAt = h2h?.room.endsAt ?? null;
  const h2hServerTime = h2h?.room.serverTime ?? null;
  const h2hPuzzle = h2h?.room.lettergridPuzzle ?? null;
  const h2hPuzzleId = h2hPuzzle?.puzzleId ?? null;
  const h2hMyLettergrid = h2h?.room.myLettergrid ?? null;
  const h2hLastErrorMsg = h2h?.lastError?.message ?? null;

  const clientRef = useRef<LettergridWasmClient>(wasmClient ?? getDefaultLettergridWasmClient());
  clientRef.current = wasmClient ?? clientRef.current;

  const [state, setState] = useState<LettergridState | null>(null);
  const [stats, setStats] = useState<LettergridProfileStats>(createEmptyLettergridStats);
  const [activePath, setActivePath] = useState<readonly CellCoord[]>([]);
  const [typedPrefix, setTypedPrefix] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [isNewHighScore, setIsNewHighScore] = useState(false);
  const [solvedWords, setSolvedWords] = useState<readonly SolvedWord[] | null>(null);
  const [loadingSolvedWords, setLoadingSolvedWords] = useState(false);
  const [leaderboardStatus, setLeaderboardStatus] = useState<LettergridLeaderboardStatus>('idle');
  const [householdRank, setHouseholdRank] = useState<number | undefined>(undefined);
  const [totalHouseholdEntries, setTotalHouseholdEntries] = useState<number | undefined>(undefined);
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(null);
  const clockOffsetRef = useRef(0);
  const lastSubmittedLeaderboardRef = useRef<string | null>(null);

  const stateRef = useRef<LettergridState | null>(null);
  stateRef.current = state;
  const statsRef = useRef<LettergridProfileStats>(stats);
  statsRef.current = stats;
  const activePathRef = useRef<readonly CellCoord[]>([]);
  activePathRef.current = activePath;
  const typedPrefixRef = useRef('');
  typedPrefixRef.current = typedPrefix;
  const startedAtRef = useRef<string>(new Date().toISOString());
  const lastTickAtRef = useRef<number>(Date.now());
  const dirtyRef = useRef(false);
  const validatingRef = useRef(false);
  const completedRecordedRef = useRef<string | null>(null);

  const persistState = useCallback(
    async (nextState: LettergridState, reason: SyncSaveTriggerReason) => {
      const summary = extractLettergridSaveSummary(nextState);
      try {
        await services.storage.saveGame({
          schemaVersion: LETTERGRID_STATE_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'lettergrid',
          slot: launch.slot,
          updatedAt: new Date().toISOString(),
          summary: {
            elapsedMs: summary.elapsedMs,
            label: formatLettergridSlotLabel(launch.slot),
            puzzleId: summary.puzzleId,
            completed: summary.completed,
            filledCells: summary.filledCells,
            progressLabel: `${nextState.score} pts · ${nextState.foundWords.length} words${summary.completed ? ' (Done)' : ''}`,
          },
          payload: serializeLettergridState(nextState),
        });
        dirtyRef.current = false;
        void services.sync?.notifyGameSaved(launch.slot, reason);
      } catch {
        // Ignore transient IndexedDB failures during gameplay.
      }
    },
    [launch.slot, services.activeProfile.id, services.storage, services.sync],
  );

  const finalizeRound = useCallback(
    async (finishedState: LettergridState) => {
      if (completedRecordedRef.current === finishedState.puzzleId) {
        return;
      }
      completedRecordedRef.current = finishedState.puzzleId;

      services.audio.playSfx('win');
      setActivePath([]);
      setTypedPrefix('');
      setSummaryOpen(true);

      const elapsedMs = Math.max(
        1,
        Math.round(finishedState.durationSec * 1000 - finishedState.remainingMs),
      );
      const outcome = recordLettergridGameCompleted(statsRef.current, {
        difficulty: finishedState.difficulty,
        score: finishedState.score,
        wordsFound: finishedState.foundWords.length,
        elapsedMs,
        isDaily: finishedState.isDaily,
        dailyDate: finishedState.dailyDate,
      });
      setStats(outcome.stats);
      statsRef.current = outcome.stats;
      setIsNewHighScore(outcome.isNewHighScore);

      const nowIso = new Date().toISOString();
      await services.storage
        .saveStats({
          schemaVersion: LETTERGRID_STATS_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'lettergrid',
          updatedAt: nowIso,
          stats: outcome.stats,
        })
        .catch(() => {});

      await services.sync
        ?.recordPuzzleAttempt({
          profileId: services.activeProfile.id,
          gameId: 'lettergrid',
          puzzleId: finishedState.puzzleId,
          difficulty: finishedState.difficulty,
          mode: finishedState.isDaily ? 'daily' : 'standard',
          ...(finishedState.dailyDate ? { dailyDate: finishedState.dailyDate } : {}),
          status: 'completed',
          elapsedMs,
          hintsUsed: finishedState.score,
          startedAt: startedAtRef.current,
          completedAt: nowIso,
          updatedAt: nowIso,
        })
        .catch(() => {});

      await persistState(finishedState, 'complete');

      if (
        finishedState.isDaily &&
        finishedState.dailyDate &&
        services.leaderboards &&
        lastSubmittedLeaderboardRef.current !== finishedState.puzzleId
      ) {
        lastSubmittedLeaderboardRef.current = finishedState.puzzleId;
        setLeaderboardStatus('submitting');
        const finishedPuzzleId = finishedState.puzzleId;
        void services.leaderboards
          .submitResult({
            puzzleId: finishedPuzzleId,
            mode: 'daily',
            dailyDate: finishedState.dailyDate,
            difficulty: finishedState.difficulty,
            submissions: finishedState.foundWords.map((fw) => ({
              word: fw.word,
              path: fw.path,
            })),
            elapsedMs: Math.max(1000, elapsedMs),
            hintsUsed: 0,
            completedAt: nowIso,
          })
          .then((outcome) => {
            if (lastSubmittedLeaderboardRef.current !== finishedPuzzleId) {
              return;
            }
            if (outcome.status === 'submitted') {
              setLeaderboardStatus('submitted');
              setHouseholdRank(outcome.result.rank);
              setTotalHouseholdEntries(outcome.result.totalEntries);
            } else if (outcome.status === 'queued') {
              setLeaderboardStatus('queued');
            } else {
              setLeaderboardStatus('idle');
            }
          })
          .catch(() => {
            if (lastSubmittedLeaderboardRef.current === finishedPuzzleId) {
              setLeaderboardStatus('queued');
            }
          });
      }

      setLoadingSolvedWords(true);
      try {
        const res = await clientRef.current.solveBoard(toPuzzleInput(finishedState));
        setSolvedWords(res.words);
      } catch {
        setSolvedWords([]);
      } finally {
        setLoadingSolvedWords(false);
      }
    },
    [
      persistState,
      services.activeProfile.id,
      services.audio,
      services.leaderboards,
      services.storage,
      services.sync,
    ],
  );

  const startFreshPuzzle = useCallback(
    async (existingStats: LettergridProfileStats, isCancelled: () => boolean) => {
      let puzzle: LettergridPuzzle;
      if (launch.playType === 'daily' && launch.dailyDate) {
        const cacheKey = lettergridDailyCacheKey(launch.dailyDate, launch.difficulty);
        const cached = await services.storage.loadCachedPuzzle<LettergridPuzzle>(cacheKey);
        if (cached && Array.isArray(cached.cells) && cached.cells.length > 0) {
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

      const fresh = createLettergridState(puzzle, {
        isDaily: launch.playType === 'daily',
        dailyDate: launch.dailyDate,
      });
      const nowIso = new Date().toISOString();
      startedAtRef.current = nowIso;
      lastTickAtRef.current = Date.now();
      completedRecordedRef.current = null;

      const updatedStats = recordLettergridGameStarted(existingStats, launch.difficulty);
      setStats(updatedStats);
      statsRef.current = updatedStats;
      setState(fresh);
      stateRef.current = fresh;
      setActivePath([]);
      setTypedPrefix('');
      setSolvedWords(null);
      setLoadingSolvedWords(false);
      setIsNewHighScore(false);
      setSummaryOpen(false);
      dirtyRef.current = true;

      await services.storage
        .saveStats({
          schemaVersion: LETTERGRID_STATS_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'lettergrid',
          updatedAt: nowIso,
          stats: updatedStats,
        })
        .catch(() => {});

      await services.sync
        ?.recordPuzzleAttempt({
          profileId: services.activeProfile.id,
          gameId: 'lettergrid',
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

  // Track server clock offset for synchronized countdown and endsAt timer.
  useEffect(() => {
    if (!h2hServerTime) {
      return;
    }
    const serverMs = Date.parse(h2hServerTime);
    if (Number.isFinite(serverMs)) {
      clockOffsetRef.current = serverMs - Date.now();
    }
  }, [h2hServerTime]);

  // Synchronize H2H board snapshot from room state without resetting on unrelated room_state pushes.
  useEffect(() => {
    if (!isH2H || !h2hRoomCode || !h2hPuzzleId || !h2hPuzzle) {
      return;
    }
    const fresh: LettergridState = createLettergridState(
      {
        id: h2hPuzzle.puzzleId,
        difficulty: h2hPuzzle.difficulty,
        size: h2hPuzzle.size,
        minWordLen: h2hPuzzle.minWordLen,
        durationSec: h2hPuzzle.durationSec,
        cells: [...h2hPuzzle.cells],
        totalWords: h2hPuzzle.totalWords,
        maxScore: h2hPuzzle.maxScore,
        seed: 0,
        engineVersion: '1.0.0',
      },
      { isDaily: false },
    );
    const serverFound = h2hRef.current?.room.myLettergrid?.foundWords ?? [];
    const serverScore = h2hRef.current?.room.myLettergrid?.score ?? 0;
    const synced: LettergridState = {
      ...fresh,
      foundWords: serverFound.map((fw) => ({
        word: fw.word,
        score: fw.score,
        path: fw.path.map((pt) => ({ row: pt.row, col: pt.col })),
      })),
      score: serverScore,
      status: h2hRoomState === 'finished' ? 'finished' : 'playing',
    };
    setState(synced);
    stateRef.current = synced;
    setActivePath([]);
    setTypedPrefix('');
    setSummaryOpen(false);
    setLoadError(null);
    setLoading(false);
  }, [isH2H, h2hRoomCode, h2hPuzzleId]);

  // Sync authoritative H2H foundWords/score updates pushed by the server.
  useEffect(() => {
    if (!isH2H || !h2hMyLettergrid) {
      return;
    }
    setState((prev) => {
      if (!prev) {
        return prev;
      }
      const nextFound = h2hMyLettergrid.foundWords.map((fw) => ({
        word: fw.word,
        score: fw.score,
        path: fw.path.map((pt) => ({ row: pt.row, col: pt.col })),
      }));
      const gained = nextFound.length > prev.foundWords.length;
      const latestWord = gained ? nextFound[nextFound.length - 1] : undefined;
      const next: LettergridState = {
        ...prev,
        foundWords: nextFound,
        score: h2hMyLettergrid.score,
        status: h2hRoomState === 'finished' ? 'finished' : prev.status,
        ...(latestWord
          ? {
              lastFeedback: {
                message: `${latestWord.word} +${latestWord.score} pts`,
                tone: 'success' as const,
                nonce: (prev.lastFeedback?.nonce ?? 0) + 1,
              },
            }
          : {}),
      };
      stateRef.current = next;
      return next;
    });
  }, [isH2H, h2hMyLettergrid, h2hRoomState]);

  // Surface server H2H word validation errors cleanly.
  useEffect(() => {
    if (!isH2H || !h2hLastErrorMsg) {
      return;
    }
    setState((prev) => {
      if (!prev) {
        return prev;
      }
      const next = reduceLettergrid(prev, lettergridActions.setFeedback(h2hLastErrorMsg, 'error'));
      stateRef.current = next;
      return next;
    });
  }, [isH2H, h2hLastErrorMsg]);

  // Synchronized 3-2-1 countdown during H2H countdown phase.
  useEffect(() => {
    if (!isH2H || h2hRoomState !== 'countdown' || !h2hStartAt) {
      setCountdownSeconds(null);
      return undefined;
    }
    const startMs = Date.parse(h2hStartAt);
    const update = () => {
      const serverNow = Date.now() + clockOffsetRef.current;
      const rem = Math.max(0, startMs - serverNow);
      setCountdownSeconds(Math.ceil(rem / 1000));
    };
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [isH2H, h2hRoomState, h2hStartAt]);

  // Initialize from IndexedDB or fresh puzzle (solo mode only).
  useEffect(() => {
    if (isH2H) {
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    async function init() {
      try {
        const storedStats = await services.storage.loadStats();
        const normalizedStats = storedStats
          ? normalizeLettergridStats(storedStats.stats)
          : createEmptyLettergridStats();
        if (cancelled) {
          return;
        }
        setStats(normalizedStats);
        statsRef.current = normalizedStats;

        const savedRecord = await services.storage.loadSave(launch.slot);
        if (savedRecord) {
          const restored = tryDeserializeLettergridState(savedRecord.payload);
          if (restored && (restored.status !== 'finished' || restored.isDaily)) {
            if (!cancelled) {
              startedAtRef.current = savedRecord.updatedAt || new Date().toISOString();
              lastTickAtRef.current = Date.now();
              setState(restored);
              stateRef.current = restored;
              if (restored.status === 'finished') {
                completedRecordedRef.current = restored.puzzleId;
                setSummaryOpen(true);
                setLoadingSolvedWords(true);
                void clientRef.current
                  .solveBoard(toPuzzleInput(restored))
                  .then((res) => {
                    if (!cancelled) {
                      setSolvedWords(res.words);
                    }
                  })
                  .catch(() => {
                    if (!cancelled) {
                      setSolvedWords([]);
                    }
                  })
                  .finally(() => {
                    if (!cancelled) {
                      setLoadingSolvedWords(false);
                    }
                  });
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
          setLoadError(err instanceof Error ? err.message : 'Unable to start Lettergrid.');
          setLoading(false);
        }
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, [isH2H, launch.slot, services.activeProfile.id, services.storage, startFreshPuzzle]);

  // Countdown timer tick while playing (solo uses delta tick; H2H syncs strictly to server endsAt).
  useEffect(() => {
    if (isH2H) {
      if (h2hRoomState !== 'playing' || !h2hEndsAt) {
        return undefined;
      }
      const endMs = Date.parse(h2hEndsAt);
      const syncTimer = () => {
        const serverNow = Date.now() + clockOffsetRef.current;
        const rem = Math.max(0, endMs - serverNow);
        setState((prev) => {
          if (!prev) {
            return prev;
          }
          if (prev.remainingMs === rem) {
            return prev;
          }
          const next = { ...prev, remainingMs: rem };
          stateRef.current = next;
          return next;
        });
      };
      syncTimer();
      const timerId = window.setInterval(syncTimer, 200);
      return () => window.clearInterval(timerId);
    }
    if (!state || state.status !== 'playing' || summaryOpen) {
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
      const next = reduceLettergrid(current, lettergridActions.tick(delta));
      stateRef.current = next;
      setState(next);
      dirtyRef.current = true;
      if (next.status === 'finished') {
        void finalizeRound(next);
      }
    }, 250);

    return () => window.clearInterval(timerId);
  }, [finalizeRound, h2hEndsAt, h2hRoomState, isH2H, state?.status, summaryOpen]);

  // Persist dirty state on visibilitychange / unmount (solo only).
  useEffect(() => {
    if (isH2H) {
      return undefined;
    }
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
  }, [isH2H, persistState]);

  const handleSubmitPath = useCallback(
    async (pathToSubmit: readonly CellCoord[]) => {
      const current = stateRef.current;
      if (
        !current ||
        current.status !== 'playing' ||
        pathToSubmit.length === 0 ||
        validatingRef.current
      ) {
        return;
      }

      const spelled = spellPathWord(current.cells, current.size, pathToSubmit);
      setActivePath([]);
      setTypedPrefix('');

      if (spelled.length < current.minWordLen) {
        services.audio.playSfx('conflict');
        const next = reduceLettergrid(
          current,
          lettergridActions.setFeedback(`Too short (min ${current.minWordLen})`, 'error'),
        );
        stateRef.current = next;
        setState(next);
        return;
      }

      if (current.foundWords.some((entry) => entry.word === spelled)) {
        services.audio.playSfx('conflict');
        const next = reduceLettergrid(
          current,
          lettergridActions.setFeedback('Already found', 'info'),
        );
        stateRef.current = next;
        setState(next);
        return;
      }

      if (isH2H && h2hRef.current?.submitWord) {
        h2hRef.current.submitWord(pathToSubmit);
        services.audio.playSfx('tap');
        return;
      }

      validatingRef.current = true;
      try {
        const res = await clientRef.current.validatePath(toPuzzleInput(current), pathToSubmit);
        const latest = stateRef.current;
        if (!latest || latest.status !== 'playing') {
          return;
        }
        if (res.valid && res.word && typeof res.score === 'number') {
          const next = reduceLettergrid(
            latest,
            lettergridActions.recordFoundWord(res.word, res.score, pathToSubmit),
          );
          stateRef.current = next;
          setState(next);
          dirtyRef.current = true;
          services.audio.playSfx('win');
          await persistState(next, 'move');
        } else {
          services.audio.playSfx('conflict');
          const msg = res.error?.includes('short')
            ? `Too short (min ${latest.minWordLen})`
            : 'Not in word list';
          const next = reduceLettergrid(latest, lettergridActions.setFeedback(msg, 'error'));
          stateRef.current = next;
          setState(next);
        }
      } catch {
        // Ignore transient worker errors.
      } finally {
        validatingRef.current = false;
      }
    },
    [persistState, services.audio],
  );

  // Physical keyboard word typing support.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const current = stateRef.current;
      if (!current || current.status !== 'playing' || summaryOpen) {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if (event.key === 'Enter') {
        if (activePathRef.current.length > 0) {
          event.preventDefault();
          void handleSubmitPath(activePathRef.current);
        }
        return;
      }
      if (event.key === 'Escape') {
        if (activePathRef.current.length > 0 || typedPrefixRef.current.length > 0) {
          event.preventDefault();
          setActivePath([]);
          setTypedPrefix('');
        }
        return;
      }
      if (event.key === 'Backspace') {
        if (typedPrefixRef.current.length > 0) {
          event.preventDefault();
          const trimmed = typedPrefixRef.current.slice(0, -1);
          setTypedPrefix(trimmed);
          setActivePath(
            trimmed ? (findPathForTypedPrefix(current.cells, current.size, trimmed) ?? []) : [],
          );
        } else if (activePathRef.current.length > 0) {
          event.preventDefault();
          setActivePath(activePathRef.current.slice(0, -1));
        }
        return;
      }

      if (/^[a-zA-Z]$/.test(event.key)) {
        const nextPrefix = typedPrefixRef.current + event.key.toUpperCase();
        const match = findPathForTypedPrefix(current.cells, current.size, nextPrefix);
        if (match) {
          event.preventDefault();
          setTypedPrefix(nextPrefix);
          setActivePath(match);
          services.audio.playSfx('tap');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSubmitPath, services.audio, summaryOpen]);

  const handleTogglePause = useCallback(() => {
    const current = stateRef.current;
    if (!current || current.status === 'finished' || current.isDaily) {
      return;
    }
    const next = reduceLettergrid(
      current,
      current.status === 'paused' ? lettergridActions.resume() : lettergridActions.pause(),
    );
    lastTickAtRef.current = Date.now();
    stateRef.current = next;
    setState(next);
    setActivePath([]);
    setTypedPrefix('');
    dirtyRef.current = true;
    void persistState(next, 'pause');
  }, [persistState]);

  const handleFinishEarly = useCallback(() => {
    if (isH2H && h2hRef.current?.finishEarly) {
      h2hRef.current.finishEarly();
      return;
    }
    const current = stateRef.current;
    if (!current || current.status === 'finished') {
      return;
    }
    const next = reduceLettergrid(current, lettergridActions.finishEarly());
    stateRef.current = next;
    setState(next);
    dirtyRef.current = true;
    void finalizeRound(next);
  }, [finalizeRound, isH2H]);

  const handlePlayAgain = useCallback(async () => {
    if (launch.playType === 'daily') {
      return;
    }
    setLoading(true);
    try {
      await startFreshPuzzle(statsRef.current, () => false);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Unable to start a new round.');
    } finally {
      setLoading(false);
    }
  }, [launch.playType, startFreshPuzzle]);

  const handleExit = useCallback(() => {
    if (isH2H && h2hRef.current) {
      h2hRef.current.leaveMatch();
      return;
    }
    if (dirtyRef.current && stateRef.current) {
      void persistState(stateRef.current, 'pause');
    }
    services.onExitToLibrary();
  }, [isH2H, persistState, services]);

  if (loading && !state) {
    return (
      <section className="hs-lg-page" aria-label="Lettergrid">
        <div className="hs-lg-loading">
          <p className="hs-eyebrow">Lettergrid</p>
          <p>Shaking ceramic letter cubes…</p>
        </div>
      </section>
    );
  }

  if (loadError || !state) {
    return (
      <section className="hs-lg-page" aria-label="Lettergrid">
        <div className="hs-lg-loading">
          <p className="hs-error-banner" role="alert">
            {loadError ?? 'Unable to load Lettergrid round.'}
          </p>
          <button type="button" className="hs-btn hs-btn-primary" onClick={handleExit}>
            Back to Play
          </button>
        </div>
      </section>
    );
  }

  const tracedWord =
    activePath.length > 0 ? spellPathWord(state.cells, state.size, activePath) : '';
  const potentialPts =
    tracedWord.length >= state.minWordLen
      ? scoreLettergridLength(tracedWord.length, state.minWordLen)
      : 0;
  const isUrgent = state.status === 'playing' && state.remainingMs <= 15_000;
  const modeLabel = state.isDaily
    ? `Daily ${formatLettergridShortDifficultyLabel(state.difficulty)}`
    : formatLettergridShortDifficultyLabel(state.difficulty);

  return (
    <section className="hs-lg-page" aria-label="Lettergrid" data-h2h={isH2H ? 'true' : 'false'}>
      <header className="hs-lg-hud">
        <div className="hs-lg-hud-left">
          <button
            type="button"
            className="hs-btn hs-btn-secondary hs-lg-hud-btn"
            aria-label={isH2H ? 'Leave Race' : 'Back to Play'}
            onClick={handleExit}
          >
            {isH2H ? 'Leave' : '← Play'}
          </button>
          <span className="hs-lg-mode-pill">{modeLabel}</span>
          <span
            className="hs-lg-timer hs-tabular"
            data-urgent={isUrgent ? 'true' : 'false'}
            aria-label={`Time remaining ${formatMMSS(state.remainingMs)}`}
          >
            {isUrgent ? <span aria-hidden="true">⚠ </span> : null}
            {formatMMSS(state.remainingMs)}
          </span>
        </div>

        <div className="hs-lg-hud-right">
          <span className="hs-lg-score-pill hs-tabular" aria-label={`Score ${state.score} points`}>
            {state.score} pts
          </span>
          <span
            className="hs-lg-count-pill hs-tabular"
            aria-label={`${state.foundWords.length} words found`}
          >
            {state.foundWords.length} words
          </span>
          {!isH2H && !state.isDaily && state.status !== 'finished' ? (
            <button
              type="button"
              className="hs-btn hs-btn-secondary hs-lg-hud-btn"
              onClick={handleTogglePause}
            >
              {state.status === 'paused' ? 'Resume' : 'Pause'}
            </button>
          ) : null}
          {state.status !== 'finished' ? (
            <button
              type="button"
              className="hs-btn hs-btn-secondary hs-lg-hud-btn"
              onClick={handleFinishEarly}
            >
              Finish Early
            </button>
          ) : !isH2H ? (
            <button
              type="button"
              className="hs-btn hs-btn-primary hs-lg-hud-btn"
              onClick={() => setSummaryOpen(true)}
            >
              View Summary
            </button>
          ) : null}
        </div>
      </header>

      <div className="hs-lg-preview-bar" aria-live="polite">
        <div
          className="hs-lg-preview-pill"
          data-tone={tracedWord ? 'active' : state.lastFeedback ? state.lastFeedback.tone : 'idle'}
        >
          {tracedWord ? (
            <>
              <span className="hs-lg-traced-word">{tracedWord}</span>
              {potentialPts > 0 ? (
                <span className="hs-lg-preview-pts hs-tabular">+{potentialPts}</span>
              ) : null}
            </>
          ) : state.lastFeedback ? (
            <span>{state.lastFeedback.message}</span>
          ) : (
            <span>Trace {state.minWordLen}+ letter words</span>
          )}
        </div>

        {activePath.length > 0 && state.status === 'playing' ? (
          <div className="hs-lg-trace-actions">
            <button
              type="button"
              className="hs-btn hs-btn-primary hs-lg-trace-btn"
              onClick={() => void handleSubmitPath(activePath)}
            >
              Submit
            </button>
            <button
              type="button"
              className="hs-btn hs-btn-secondary hs-lg-trace-btn"
              onClick={() => {
                setActivePath([]);
                setTypedPrefix('');
              }}
            >
              Clear
            </button>
          </div>
        ) : null}
      </div>

      <div className="hs-lg-workspace">
        <div className="hs-lg-board-stage">
          <LettergridBoard
            size={state.size}
            cells={state.cells}
            activePath={activePath}
            paused={state.status === 'paused'}
            disabled={
              state.status !== 'playing' || summaryOpen || (isH2H && h2hRoomState !== 'playing')
            }
            onPathChange={(next) => {
              setTypedPrefix('');
              setActivePath(next);
            }}
            onSubmitPath={(path) => void handleSubmitPath(path)}
            onResume={handleTogglePause}
            onStepSfx={() => services.audio.playSfx('tap')}
          />
          {isH2H && h2hRoomState === 'countdown' && countdownSeconds !== null ? (
            <div className="hs-lg-countdown-overlay" role="status" aria-live="assertive">
              <p className="hs-eyebrow">Starting Race</p>
              <span className="hs-lg-countdown-digit hs-tabular">
                {countdownSeconds > 0 ? countdownSeconds : 'GO!'}
              </span>
            </div>
          ) : null}
        </div>

        <aside className="hs-lg-found-panel" aria-label="Found words">
          <div className="hs-lg-found-head">
            <span className="hs-eyebrow">
              Found ({state.foundWords.length}
              {state.totalWords > 0 ? ` / ${state.totalWords}` : ''})
            </span>
          </div>
          {state.foundWords.length === 0 ? (
            <p className="hs-lg-found-empty">
              Drag, tap, or type connected letters to score points.
            </p>
          ) : (
            <ul className="hs-lg-found-list" role="list" aria-label="Found words list">
              {state.foundWords.map((entry) => (
                <li
                  key={entry.word}
                  className="hs-lg-word-pill"
                  aria-label={`${entry.word}, ${entry.score} ${entry.score === 1 ? 'point' : 'points'}`}
                >
                  <span>{entry.word}</span>
                  <span className="hs-lg-pill-pts hs-tabular">+{entry.score}</span>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      {!isH2H ? (
        <LettergridSummaryModal
          open={summaryOpen}
          difficulty={state.difficulty}
          isDaily={state.isDaily}
          dailyDate={state.dailyDate}
          status={state.status}
          score={state.score}
          totalPossibleWords={state.totalWords}
          maxScore={state.maxScore}
          foundWords={state.foundWords}
          solvedWords={solvedWords}
          loadingSolvedWords={loadingSolvedWords}
          isNewHighScore={isNewHighScore}
          stats={stats}
          leaderboardStatus={leaderboardStatus}
          householdRank={householdRank}
          totalHouseholdEntries={totalHouseholdEntries}
          onViewLeaderboard={
            state.isDaily && state.dailyDate && services.leaderboards
              ? () => {
                  setSummaryOpen(false);
                  services.leaderboards?.openLeaderboard({
                    kind: 'daily',
                    gameId: 'lettergrid',
                    date: state.dailyDate,
                    difficulty: state.difficulty,
                  });
                }
              : undefined
          }
          onPlayAgain={!state.isDaily ? () => void handlePlayAgain() : undefined}
          onClose={() => setSummaryOpen(false)}
          onExitToLibrary={handleExit}
        />
      ) : null}
    </section>
  );
}
