import type {
  RoomWordsearchPuzzleSnapshot,
  ShellServices,
  SyncSaveTriggerReason,
} from '@hearthside/game-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  WORDSEARCH_ENGINE_VERSION,
  WORDSEARCH_THEMES,
  formatWordsearchShortDifficultyLabel,
  formatWordsearchSlotLabel,
  generatePracticeSeed,
  parseWordsearchLaunchMode,
  wordsearchDailyCacheKey,
} from '../engine/daily';
import { createWordsearchState, reduceWordsearch, wordsearchActions } from '../engine/reducer';
import {
  WORDSEARCH_STATE_SCHEMA_VERSION,
  extractWordsearchSaveSummary,
  serializeWordsearchState,
  tryDeserializeWordsearchState,
} from '../engine/serialization';
import {
  WORDSEARCH_STATS_SCHEMA_VERSION,
  createEmptyWordsearchStats,
  normalizeWordsearchStats,
  recordWordsearchGameStarted,
  recordWordsearchGameWon,
  type WordsearchProfileStats,
} from '../engine/stats';
import type {
  WordsearchPuzzle,
  WordsearchSelection,
  WordsearchState,
  WordsearchThemeInfo,
} from '../engine/types';
import {
  getDefaultWordsearchWasmClient,
  type WordsearchWasmClient,
} from '../wasm/wordsearchWasmClient';
import { WordsearchBoard } from './WordsearchBoard';
import { WordsearchSummaryModal, type WordsearchLeaderboardStatus } from './WordsearchSummaryModal';
import './wordsearch.css';

export interface WordsearchGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClient?: WordsearchWasmClient;
}

function formatMMSS(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function toPuzzleInput(state: WordsearchState): WordsearchPuzzle {
  return {
    id: state.puzzleId,
    difficulty: state.difficulty,
    theme: state.theme,
    themeName: state.themeName,
    rows: state.rows,
    cols: state.cols,
    grid: state.grid,
    words: state.words,
    seed: 0,
    ...(state.dailyDate ? { dailyDate: state.dailyDate } : {}),
    engineVersion: WORDSEARCH_ENGINE_VERSION,
  };
}

function toPuzzleFromH2HSnapshot(snapshot: RoomWordsearchPuzzleSnapshot): WordsearchPuzzle {
  return {
    id: snapshot.puzzleId,
    difficulty: snapshot.difficulty,
    theme: snapshot.theme,
    themeName: snapshot.themeName,
    rows: snapshot.rows,
    cols: snapshot.cols,
    grid: [...snapshot.grid],
    words: [...snapshot.words],
    seed: 0,
    engineVersion: WORDSEARCH_ENGINE_VERSION,
  };
}

export function WordsearchGame({ services, initialMode, wasmClient }: WordsearchGameProps) {
  const h2h = services.headToHead?.room.gameId === 'wordsearch' ? services.headToHead : undefined;
  const isH2H = Boolean(h2h);
  const isH2HCountdown = isH2H && h2h?.room.state === 'countdown';
  const h2hPuzzle = h2h?.room.wordsearchPuzzle;

  const launch = parseWordsearchLaunchMode(initialMode);
  const activeSlot = h2h ? `h2h:${h2h.roomCode}` : launch.slot;
  const clientRef = useRef<WordsearchWasmClient>(wasmClient ?? getDefaultWordsearchWasmClient());
  clientRef.current = wasmClient ?? clientRef.current;

  const [state, setState] = useState<WordsearchState | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState<number>(3);
  const [stats, setStats] = useState<WordsearchProfileStats>(createEmptyWordsearchStats);
  const [themes, setThemes] = useState<readonly WordsearchThemeInfo[]>(WORDSEARCH_THEMES);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [isNewBest, setIsNewBest] = useState(false);
  const [leaderboardStatus, setLeaderboardStatus] = useState<WordsearchLeaderboardStatus>(null);
  const [previewWord, setPreviewWord] = useState<string | null>(null);

  const stateRef = useRef<WordsearchState | null>(null);
  stateRef.current = state;
  const statsRef = useRef<WordsearchProfileStats>(stats);
  statsRef.current = stats;
  const startedAtRef = useRef<string>(new Date().toISOString());
  const lastTickAtRef = useRef<number>(Date.now());
  const serverOffsetMsRef = useRef<number>(0);
  const h2hRef = useRef(h2h);
  h2hRef.current = h2h;
  const dirtyRef = useRef(false);
  const validatingRef = useRef(false);

  const persistState = useCallback(
    async (nextState: WordsearchState, reason: SyncSaveTriggerReason) => {
      const summary = extractWordsearchSaveSummary(nextState);
      try {
        await services.storage.saveGame({
          schemaVersion: WORDSEARCH_STATE_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'wordsearch',
          slot: activeSlot,
          updatedAt: new Date().toISOString(),
          summary: {
            elapsedMs: summary.elapsedMs,
            label: isH2H ? `Race ${h2h?.roomCode ?? ''}` : formatWordsearchSlotLabel(launch.slot),
            puzzleId: summary.puzzleId,
            completed: summary.completed,
            filledCells: summary.filledCells,
            progressLabel: `${nextState.foundWords.length}/${nextState.words.length} words${summary.completed ? ' (Solved)' : ''}`,
          },
          payload: serializeWordsearchState(nextState),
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

  const startFreshPuzzle = useCallback(
    async (
      existingStats: WordsearchProfileStats,
      themeOverride: string | undefined,
      isCancelled: () => boolean,
    ) => {
      let puzzle: WordsearchPuzzle;
      if (launch.playType === 'daily' && launch.dailyDate) {
        const cacheKey = wordsearchDailyCacheKey(launch.dailyDate, launch.difficulty);
        const cached = await services.storage.loadCachedPuzzle<WordsearchPuzzle>(cacheKey);
        if (cached && Array.isArray(cached.grid) && cached.grid.length > 0) {
          puzzle = cached;
        } else {
          puzzle = await clientRef.current.dailyPuzzle(launch.dailyDate, launch.difficulty);
          await services.storage.saveCachedPuzzle(cacheKey, puzzle).catch(() => {});
        }
      } else {
        puzzle = await clientRef.current.practicePuzzle(
          generatePracticeSeed(),
          launch.difficulty,
          themeOverride,
        );
      }

      if (isCancelled()) {
        return;
      }

      const fresh = createWordsearchState(puzzle, {
        isDaily: launch.playType === 'daily',
        dailyDate: launch.dailyDate,
      });
      const nowIso = new Date().toISOString();
      startedAtRef.current = nowIso;
      lastTickAtRef.current = Date.now();

      const updatedStats = recordWordsearchGameStarted(existingStats, launch.difficulty);
      setStats(updatedStats);
      statsRef.current = updatedStats;
      setState(fresh);
      stateRef.current = fresh;
      setIsNewBest(false);
      setLeaderboardStatus(null);
      setSummaryOpen(false);
      setPreviewWord(null);
      dirtyRef.current = true;

      await services.storage
        .saveStats({
          schemaVersion: WORDSEARCH_STATS_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'wordsearch',
          updatedAt: nowIso,
          stats: updatedStats,
        })
        .catch(() => {});

      await services.sync
        ?.recordPuzzleAttempt({
          profileId: services.activeProfile.id,
          gameId: 'wordsearch',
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

  // Track server clock offset and countdown timer for H2H Word Search races.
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

  // Load theme list + saved game or start fresh puzzle (solo or H2H).
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setLeaderboardStatus(null);

    if (isH2H) {
      async function initH2H() {
        const currentH2H = h2hRef.current;
        const currentPuzzle = currentH2H?.room.wordsearchPuzzle;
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
            const restored = tryDeserializeWordsearchState(savedRecord.payload);
            if (restored && restored.puzzleId === currentPuzzle.puzzleId) {
              if (!cancelled) {
                lastTickAtRef.current = Date.now();
                setState(restored);
                stateRef.current = restored;
                setSummaryOpen(false);
                setPreviewWord(null);
                setLoading(false);
                currentH2H.reportProgress(restored.foundWords.length);
              }
              return;
            }
          }

          const fresh = createWordsearchState(toPuzzleFromH2HSnapshot(currentPuzzle), {
            isDaily: false,
          });
          if (!cancelled) {
            lastTickAtRef.current = Date.now();
            setState(fresh);
            stateRef.current = fresh;
            setSummaryOpen(false);
            setPreviewWord(null);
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

    void clientRef.current
      .listThemes()
      .then((loadedThemes) => {
        if (!cancelled && loadedThemes.length > 0) {
          setThemes(loadedThemes);
        }
      })
      .catch(() => {
        // Fallback to static WORDSEARCH_THEMES.
      });

    async function init() {
      try {
        const storedStatsRecord = await services.storage.loadStats();
        const normalizedStats = storedStatsRecord
          ? normalizeWordsearchStats(storedStatsRecord.stats)
          : createEmptyWordsearchStats();

        if (cancelled) {
          return;
        }
        setStats(normalizedStats);
        statsRef.current = normalizedStats;

        if (!launch.requestedTheme) {
          const savedRecord = await services.storage.loadSave(launch.slot);
          if (savedRecord) {
            const restored = tryDeserializeWordsearchState(savedRecord.payload);
            if (restored && (restored.status === 'playing' || restored.isDaily)) {
              if (!cancelled) {
                startedAtRef.current = savedRecord.updatedAt || new Date().toISOString();
                lastTickAtRef.current = Date.now();
                setState(restored);
                stateRef.current = restored;
                setLoading(false);
              }
              return;
            }
          }
        }

        await startFreshPuzzle(normalizedStats, launch.requestedTheme, () => cancelled);
        if (!cancelled) {
          setLoading(false);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to start Word Search puzzle.');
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
    launch.requestedTheme,
    launch.slot,
    persistState,
    services.activeProfile.id,
    services.storage,
    startFreshPuzzle,
  ]);

  // Elapsed timer tick while actively playing.
  useEffect(() => {
    if (!state || state.status !== 'playing' || summaryOpen || isH2HCountdown) {
      return undefined;
    }
    lastTickAtRef.current = Date.now();
    const timerId = window.setInterval(() => {
      if (document.hidden) {
        lastTickAtRef.current = Date.now();
        return;
      }
      const now = Date.now();
      const delta = Math.max(0, Math.min(2000, now - lastTickAtRef.current));
      lastTickAtRef.current = now;
      setState((prev) => {
        if (!prev || prev.status !== 'playing') {
          return prev;
        }
        const next = reduceWordsearch(prev, wordsearchActions.tick(delta));
        dirtyRef.current = true;
        return next;
      });
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [isH2HCountdown, state?.status, summaryOpen]);

  // Persist dirty progress on visibilitychange / unmount.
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

  const handleSubmitSelection = useCallback(
    async (selection: WordsearchSelection) => {
      const current = stateRef.current;
      if (!current || current.status !== 'playing' || validatingRef.current) {
        return;
      }
      if (selection.start.row === selection.end.row && selection.start.col === selection.end.col) {
        return;
      }

      validatingRef.current = true;
      try {
        const res = await clientRef.current.validateSelection(toPuzzleInput(current), selection);
        const latest = stateRef.current;
        if (!latest || latest.status !== 'playing') {
          return;
        }

        if (res.valid && res.word) {
          const upper = res.word.toUpperCase();
          if (latest.foundWords.some((entry) => entry.word === upper)) {
            setState((prev) =>
              prev
                ? reduceWordsearch(prev, wordsearchActions.rejectSelection('Already found'))
                : prev,
            );
            return;
          }

          const recorded = reduceWordsearch(
            latest,
            wordsearchActions.recordFoundWord(upper, selection.start, selection.end),
          );
          const flushDelta =
            recorded.status === 'won'
              ? Math.max(0, Math.min(1500, Date.now() - lastTickAtRef.current))
              : 0;
          const nextState =
            flushDelta > 0 ? { ...recorded, elapsedMs: recorded.elapsedMs + flushDelta } : recorded;
          setState(nextState);
          stateRef.current = nextState;
          dirtyRef.current = true;

          if (isH2H && h2h) {
            h2h.reportProgress(nextState.foundWords.length);
            if (nextState.status === 'won') {
              services.audio.playSfx('win');
              await persistState(nextState, 'complete');
              h2h.submitFoundSelections?.(
                nextState.foundWords.map((f) => ({
                  startRow: f.startRow,
                  startCol: f.startCol,
                  endRow: f.endRow,
                  endCol: f.endCol,
                })),
              );
            } else {
              services.audio.playSfx('tap');
              await persistState(nextState, 'move');
            }
            return;
          }

          if (nextState.status === 'won') {
            services.audio.playSfx('win');
            const winResult = recordWordsearchGameWon(statsRef.current, {
              difficulty: nextState.difficulty,
              elapsedMs: nextState.elapsedMs,
              isDaily: nextState.isDaily,
              dailyDate: nextState.dailyDate,
            });
            setStats(winResult.stats);
            statsRef.current = winResult.stats;
            setIsNewBest(winResult.isNewPersonalBest);
            setSummaryOpen(true);

            const nowIso = new Date().toISOString();
            await services.storage
              .saveStats({
                schemaVersion: WORDSEARCH_STATS_SCHEMA_VERSION,
                profileId: services.activeProfile.id,
                gameId: 'wordsearch',
                updatedAt: nowIso,
                stats: winResult.stats,
              })
              .catch(() => {});

            await services.sync
              ?.recordPuzzleAttempt({
                profileId: services.activeProfile.id,
                gameId: 'wordsearch',
                puzzleId: nextState.puzzleId,
                difficulty: nextState.difficulty,
                mode: nextState.isDaily ? 'daily' : 'standard',
                ...(nextState.dailyDate ? { dailyDate: nextState.dailyDate } : {}),
                status: 'completed',
                elapsedMs: Math.max(1, Math.round(nextState.elapsedMs)),
                hintsUsed: 0,
                startedAt: startedAtRef.current,
                completedAt: nowIso,
                updatedAt: nowIso,
              })
              .catch(() => {});

            await persistState(nextState, 'complete');

            if (nextState.isDaily && nextState.dailyDate && services.leaderboards) {
              setLeaderboardStatus({ kind: 'submitting' });
              const wonPuzzleId = nextState.puzzleId;
              void services.leaderboards
                .submitResult({
                  puzzleId: wonPuzzleId,
                  mode: 'daily',
                  dailyDate: nextState.dailyDate,
                  difficulty: nextState.difficulty,
                  foundSelections: nextState.foundWords.map((f) => ({
                    startRow: f.startRow,
                    startCol: f.startCol,
                    endRow: f.endRow,
                    endCol: f.endCol,
                  })),
                  elapsedMs: Math.max(1, Math.round(nextState.elapsedMs)),
                  hintsUsed: 0,
                  completedAt: nowIso,
                })
                .then((outcome) => {
                  if (stateRef.current?.puzzleId !== wonPuzzleId) {
                    return;
                  }
                  if (outcome.status === 'submitted') {
                    setLeaderboardStatus({
                      kind: 'ranked',
                      householdRank: outcome.result.rank,
                      totalHouseholdEntries: outcome.result.totalEntries,
                    });
                  } else if (outcome.status === 'queued') {
                    setLeaderboardStatus({ kind: 'queued' });
                  } else {
                    setLeaderboardStatus(null);
                  }
                })
                .catch(() => {
                  if (stateRef.current?.puzzleId === wonPuzzleId) {
                    setLeaderboardStatus({ kind: 'queued' });
                  }
                });
            }
          } else {
            services.audio.playSfx('tap');
            await persistState(nextState, 'move');
          }
          return;
        }

        services.audio.playSfx('conflict');
        setState((prev) =>
          prev
            ? reduceWordsearch(prev, wordsearchActions.rejectSelection('Not in word list'))
            : prev,
        );
      } catch {
        // Ignore transient worker validation errors.
      } finally {
        validatingRef.current = false;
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

  const handlePlayAgain = useCallback(
    async (themeOverride?: string) => {
      if (launch.playType === 'daily') {
        return;
      }
      setLoading(true);
      try {
        await startFreshPuzzle(
          statsRef.current,
          themeOverride ?? stateRef.current?.theme,
          () => false,
        );
      } catch (err: unknown) {
        setLoadError(err instanceof Error ? err.message : 'Unable to start new puzzle.');
      } finally {
        setLoading(false);
      }
    },
    [launch.playType, startFreshPuzzle],
  );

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
      <section className="hs-ws-page" aria-label="Word Search">
        <div className="hs-ws-loading">
          <p className="hs-eyebrow">Word Search</p>
          <p>Preparing ceramic letter grid…</p>
        </div>
      </section>
    );
  }

  if (loadError || !state) {
    return (
      <section className="hs-ws-page" aria-label="Word Search">
        <div className="hs-ws-loading">
          <p className="hs-error-banner" role="alert">
            {loadError ?? 'Unable to load Word Search puzzle.'}
          </p>
          <button type="button" className="hs-btn hs-btn-primary" onClick={handleExit}>
            Back to Play
          </button>
        </div>
      </section>
    );
  }

  const foundWordSet = new Set(state.foundWords.map((f) => f.word));
  const modeLabel = isH2H
    ? `Race · ${formatWordsearchShortDifficultyLabel(state.difficulty)}`
    : state.isDaily
      ? `Daily ${formatWordsearchShortDifficultyLabel(state.difficulty)}`
      : formatWordsearchShortDifficultyLabel(state.difficulty);

  return (
    <section className="hs-ws-page" aria-label="Word Search">
      <header className="hs-ws-hud">
        <div className="hs-ws-hud-left">
          <button
            type="button"
            className="hs-btn hs-btn-secondary hs-ws-back-btn"
            aria-label={isH2H ? 'Leave Race' : 'Back to Play'}
            onClick={handleExit}
          >
            {isH2H ? 'Leave Race' : '← Play'}
          </button>
          <span className="hs-ws-mode-pill">
            {isH2H || state.isDaily ? `${modeLabel} · ${state.themeName}` : modeLabel}
          </span>
          {!isH2H && !state.isDaily ? (
            <select
              aria-label="Change Word Search theme"
              className="hs-select hs-ws-hud-theme-select"
              value={state.theme}
              disabled={loading}
              onChange={(event) => void handlePlayAgain(event.target.value)}
            >
              {themes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        <div className="hs-ws-hud-right">
          <div className="hs-ws-preview-pill" aria-live="polite">
            {previewWord
              ? previewWord
              : state.feedbackMessage
                ? state.feedbackMessage
                : `${state.foundWords.length} / ${state.words.length} found`}
          </div>
          <span className="hs-ws-timer hs-tabular" aria-label="Elapsed time">
            {formatMMSS(state.elapsedMs)}
          </span>
          {!isH2H ? (
            <button
              type="button"
              className="hs-btn hs-btn-secondary hs-ws-stats-btn"
              onClick={() => setSummaryOpen(true)}
            >
              Stats
            </button>
          ) : null}
        </div>
      </header>

      <div className="hs-ws-workspace">
        <div className="hs-ws-board-stage">
          <WordsearchBoard
            rows={state.rows}
            cols={state.cols}
            grid={state.grid}
            foundWords={state.foundWords}
            disabled={isH2HCountdown || state.status !== 'playing' || summaryOpen}
            onSubmitSelection={(sel) => void handleSubmitSelection(sel)}
            onPreviewWordChange={setPreviewWord}
          />
          {isH2HCountdown ? (
            <div className="hs-ws-countdown-overlay" role="status" aria-live="assertive">
              <span className="hs-ws-countdown-label">Race starting in</span>
              <span className="hs-ws-countdown-number hs-tabular">{countdownSeconds}</span>
            </div>
          ) : null}
        </div>

        <aside className="hs-ws-word-bank-panel" aria-label="Word bank">
          <div className="hs-ws-word-bank-head">
            <span className="hs-eyebrow">
              Words ({state.foundWords.length}/{state.words.length})
            </span>
            {!isH2H && state.status === 'won' ? (
              <button
                type="button"
                className="hs-btn hs-btn-primary hs-ws-summary-btn"
                onClick={() => setSummaryOpen(true)}
              >
                View Summary
              </button>
            ) : null}
          </div>
          <ul className="hs-ws-word-list" role="list" aria-label="Words to find">
            {state.words.map((word) => {
              const found = foundWordSet.has(word);
              return (
                <li
                  key={word}
                  className="hs-ws-word-chip"
                  data-found={found ? 'true' : 'false'}
                  aria-label={found ? `${word}, found` : word}
                >
                  {found ? (
                    <svg
                      viewBox="0 0 16 16"
                      className="hs-ws-word-check"
                      aria-hidden="true"
                      focusable="false"
                    >
                      <path
                        d="M3.5 8.5 6.5 11.5 12.5 5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : null}
                  <span className="hs-ws-word-text">{word}</span>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>

      {!isH2H ? (
        <WordsearchSummaryModal
          open={summaryOpen}
          difficulty={state.difficulty}
          themeName={state.themeName}
          isDaily={state.isDaily}
          dailyDate={state.dailyDate}
          status={state.status}
          foundCount={state.foundWords.length}
          totalWords={state.words.length}
          elapsedMs={state.elapsedMs}
          isNewPersonalBest={isNewBest}
          stats={stats}
          leaderboardStatus={leaderboardStatus}
          onOpenLeaderboard={
            state.isDaily && state.dailyDate && services.leaderboards
              ? () =>
                  services.leaderboards?.openLeaderboard({
                    kind: 'daily',
                    gameId: 'wordsearch',
                    date: state.dailyDate ?? '',
                    difficulty: state.difficulty,
                  })
              : undefined
          }
          onPlayAgain={!state.isDaily ? () => void handlePlayAgain(state.theme) : undefined}
          onClose={() => setSummaryOpen(false)}
          onExitToLibrary={handleExit}
        />
      ) : null}
    </section>
  );
}
