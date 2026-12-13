import type {
  FamilyWordChallengeDetail,
  ShellServices,
  SyncSaveTriggerReason,
} from '@hearthside/game-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatWordtilesModeLabel,
  formatWordtilesSlotLabel,
  generatePracticeSeed,
  parseWordtilesLaunchMode,
  wordtilesDailyCacheKey,
} from '../engine/daily';
import {
  createWordtilesState,
  deriveKeyboardStates,
  reduceWordtiles,
  wordtilesActions,
} from '../engine/reducer';
import {
  WORDTILES_STATE_SCHEMA_VERSION,
  deserializeWordtilesState,
  extractWordtilesSaveSummary,
  serializeWordtilesState,
} from '../engine/serialization';
import { getWordtilesSettings } from '../engine/settings';
import {
  WORDTILES_STATS_SCHEMA_VERSION,
  createEmptyWordtilesStats,
  normalizeWordtilesStats,
  recordWordtilesGameStarted,
  recordWordtilesGameWon,
  type WordtilesProfileStats,
} from '../engine/stats';
import type { WordtilesPuzzle, WordtilesState } from '../engine/types';
import {
  getDefaultWordtilesWasmClient,
  type WordtilesWasmClient,
} from '../wasm/wordtilesWasmClient';
import { QuordleBoard } from './QuordleBoard';
import { WordtilesBoard } from './WordtilesBoard';
import { WordtilesKeyboard } from './WordtilesKeyboard';
import { type WordtilesLeaderboardStatus, WordtilesSummaryModal } from './WordtilesSummaryModal';
import './wordtiles.css';

export interface WordtilesGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClient?: WordtilesWasmClient;
}

function formatMMSS(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function buildStateFromChallengeDetail(detail: FamilyWordChallengeDetail): WordtilesState {
  const guesses = detail.rows.map((row) => ({
    word: row.word.toUpperCase(),
    states: [...row.states],
  }));
  const status =
    detail.myStatus === 'won' ? 'won' : detail.myStatus === 'lost' ? 'lost' : 'playing';
  const target = (detail.secretWord ?? '').toUpperCase();
  return {
    puzzleId: `challenge:${detail.id}`,
    mode: detail.mode,
    playType: 'challenge',
    wordLength: detail.wordLength,
    boardCount: 1,
    maxGuesses: detail.maxGuesses,
    target,
    targets: [target],
    boards: [
      {
        index: 0,
        target,
        rows: guesses,
        solved: status === 'won',
        solvedAtGuess: status === 'won' ? guesses.length : null,
      },
    ],
    hardMode: detail.hardMode,
    guesses,
    currentInput: '',
    status,
    elapsedMs: detail.myElapsedMs,
    keyboardStates: deriveKeyboardStates(guesses),
    errorMessage: null,
    errorNonce: 0,
    lastCommittedRow: guesses.length > 0 ? guesses.length - 1 : null,
  };
}

export function WordtilesGame({ services, initialMode, wasmClient }: WordtilesGameProps) {
  const launch = parseWordtilesLaunchMode(initialMode);
  const wtSettings = getWordtilesSettings(services.settings);
  const clientRef = useRef<WordtilesWasmClient>(wasmClient ?? getDefaultWordtilesWasmClient());
  clientRef.current = wasmClient ?? clientRef.current;

  const [state, setState] = useState<WordtilesState | null>(null);
  const [challengeDetail, setChallengeDetail] = useState<FamilyWordChallengeDetail | null>(null);
  const [stats, setStats] = useState<WordtilesProfileStats>(createEmptyWordtilesStats);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [isNewBest, setIsNewBest] = useState(false);
  const [leaderboardStatus, setLeaderboardStatus] = useState<WordtilesLeaderboardStatus>(null);

  const stateRef = useRef<WordtilesState | null>(null);
  stateRef.current = state;
  const challengeDetailRef = useRef<FamilyWordChallengeDetail | null>(null);
  challengeDetailRef.current = challengeDetail;
  const statsRef = useRef<WordtilesProfileStats>(stats);
  statsRef.current = stats;
  const startedAtRef = useRef<string>(new Date().toISOString());
  const dirtyRef = useRef(false);
  const submittingRef = useRef(false);

  const persistState = useCallback(
    async (nextState: WordtilesState, reason: SyncSaveTriggerReason) => {
      if (nextState.playType === 'challenge') {
        dirtyRef.current = false;
        return;
      }
      const summary = extractWordtilesSaveSummary(nextState);
      try {
        await services.storage.saveGame({
          schemaVersion: WORDTILES_STATE_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'wordtiles',
          slot: launch.slot,
          updatedAt: new Date().toISOString(),
          summary: {
            elapsedMs: summary.elapsedMs,
            label: formatWordtilesSlotLabel(launch.slot),
            puzzleId: summary.puzzleId,
            completed: summary.completed,
            filledCells: summary.filledCells,
            progressLabel: `${nextState.guesses.length}/${nextState.maxGuesses} guesses${summary.completed ? (nextState.status === 'won' ? ' (Solved)' : ' (Finished)') : ''}`,
          },
          payload: serializeWordtilesState(nextState),
        });
        dirtyRef.current = false;
        void services.sync?.notifyGameSaved(launch.slot, reason);
      } catch {
        // Ignore transient IndexedDB failures during gameplay.
      }
    },
    [launch.slot, services.activeProfile.id, services.storage, services.sync],
  );

  const startFreshPuzzle = useCallback(
    async (existingStats: WordtilesProfileStats, isCancelled: () => boolean) => {
      let puzzle: WordtilesPuzzle;
      if (launch.playType === 'daily' && launch.dailyDate) {
        const cacheKey = wordtilesDailyCacheKey(launch.dailyDate, launch.mode);
        const cached = await services.storage.loadCachedPuzzle<WordtilesPuzzle>(cacheKey);
        if (cached && Array.isArray(cached.targets) && cached.targets.length > 0) {
          puzzle = cached;
        } else {
          puzzle = await clientRef.current.dailyPuzzle(launch.dailyDate, launch.mode);
          await services.storage.saveCachedPuzzle(cacheKey, puzzle).catch(() => {});
        }
      } else {
        puzzle = await clientRef.current.practicePuzzle(generatePracticeSeed(), launch.mode);
      }

      if (isCancelled()) {
        return;
      }

      const fresh = createWordtilesState(puzzle, {
        playType: launch.playType,
        dailyDate: launch.dailyDate,
        hardMode: wtSettings.hardMode,
      });
      const nowIso = new Date().toISOString();
      startedAtRef.current = nowIso;

      const updatedStats = recordWordtilesGameStarted(existingStats, launch.mode);
      setStats(updatedStats);
      statsRef.current = updatedStats;
      setState(fresh);
      stateRef.current = fresh;
      setIsNewBest(false);
      setLeaderboardStatus(null);
      setSummaryOpen(false);
      dirtyRef.current = true;

      await services.storage
        .saveStats({
          schemaVersion: WORDTILES_STATS_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'wordtiles',
          updatedAt: nowIso,
          stats: updatedStats,
        })
        .catch(() => {});

      if (fresh.playType !== 'challenge') {
        void services.sync?.recordPuzzleAttempt({
          gameId: 'wordtiles',
          puzzleId: fresh.puzzleId,
          difficulty: fresh.mode,
          mode: fresh.playType,
          ...(fresh.dailyDate ? { dailyDate: fresh.dailyDate } : {}),
          status: 'started',
          elapsedMs: 0,
          hintsUsed: 0,
          startedAt: nowIso,
        });
      }

      await persistState(fresh, 'move');
    },
    [
      launch.dailyDate,
      launch.mode,
      launch.playType,
      persistState,
      services.activeProfile.id,
      services.storage,
      services.sync,
      wtSettings.hardMode,
    ],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    void (async () => {
      try {
        if (launch.playType === 'challenge') {
          if (!launch.challengeId || !services.challenges) {
            throw new Error('Family Word Challenge service is unavailable.');
          }
          const detail = await services.challenges.getChallenge(launch.challengeId);
          if (cancelled) {
            return;
          }
          const loaded = buildStateFromChallengeDetail(detail);
          setChallengeDetail(detail);
          challengeDetailRef.current = detail;
          setState(loaded);
          stateRef.current = loaded;
          setSummaryOpen(false);
          setLoading(false);
          return;
        }

        const [savedEnvelope, statsRecord] = await Promise.all([
          services.storage.loadSave<string>(launch.slot),
          services.storage.loadStats(),
        ]);
        if (cancelled) {
          return;
        }

        const loadedStats = normalizeWordtilesStats(statsRecord?.stats);
        setStats(loadedStats);
        statsRef.current = loadedStats;

        if (savedEnvelope && typeof savedEnvelope.payload === 'string' && !savedEnvelope.deleted) {
          try {
            const restored = deserializeWordtilesState(savedEnvelope.payload);
            const syncedHardMode = reduceWordtiles(
              restored,
              wordtilesActions.setHardMode(wtSettings.hardMode),
            );
            startedAtRef.current = savedEnvelope.updatedAt;
            setState(syncedHardMode);
            stateRef.current = syncedHardMode;
            setSummaryOpen(false);
            setLoading(false);
            return;
          } catch {
            // Fall through to fresh puzzle if legacy/corrupted save cannot deserialize.
          }
        }

        await startFreshPuzzle(loadedStats, () => cancelled);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to prepare Wordtiles puzzle.');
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
  }, [
    launch.challengeId,
    launch.playType,
    launch.slot,
    services.challenges,
    services.storage,
    startFreshPuzzle,
    wtSettings.hardMode,
  ]);

  // Keep Hard Mode synced if changed via Settings (standard/daily only; challenges lock creator Hard Mode).
  useEffect(() => {
    setState((prev) =>
      prev && prev.playType !== 'challenge'
        ? reduceWordtiles(prev, wordtilesActions.setHardMode(wtSettings.hardMode))
        : prev,
    );
  }, [wtSettings.hardMode]);

  // Active 1s timer while playing and tab is visible.
  useEffect(() => {
    if (!state || state.status !== 'playing' || challengeDetail?.isCreator) {
      return undefined;
    }
    const id = window.setInterval(() => {
      if (document.hidden) {
        return;
      }
      setState((prev) => {
        if (!prev || prev.status !== 'playing') {
          return prev;
        }
        dirtyRef.current = true;
        return reduceWordtiles(prev, wordtilesActions.tickTimer(1000));
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [state?.status, state?.puzzleId]);

  // Flush save on visibility hide and unmount.
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden && dirtyRef.current && stateRef.current) {
        void persistState(stateRef.current, 'visibility');
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (dirtyRef.current && stateRef.current) {
        void persistState(stateRef.current, 'pause');
      }
    };
  }, [persistState]);

  const handleLetter = useCallback(
    (letter: string) => {
      if (submittingRef.current || challengeDetailRef.current?.isCreator) {
        return;
      }
      setState((prev) => {
        if (!prev || prev.status !== 'playing') {
          return prev;
        }
        const next = reduceWordtiles(prev, wordtilesActions.typeLetter(letter));
        if (next !== prev) {
          services.audio.playSfx('tap');
        }
        return next;
      });
    },
    [services.audio],
  );

  const handleBackspace = useCallback(() => {
    if (submittingRef.current || challengeDetailRef.current?.isCreator) {
      return;
    }
    setState((prev) => {
      if (!prev || prev.status !== 'playing') {
        return prev;
      }
      const next = reduceWordtiles(prev, wordtilesActions.backspace());
      if (next !== prev) {
        services.audio.playSfx('erase');
      }
      return next;
    });
  }, [services.audio]);

  const handleEnter = useCallback(async () => {
    const current = stateRef.current;
    if (
      !current ||
      current.status !== 'playing' ||
      submittingRef.current ||
      challengeDetailRef.current?.isCreator
    ) {
      return;
    }

    const candidate = current.currentInput.toUpperCase();
    if (candidate.length < current.wordLength) {
      services.audio.playSfx('conflict');
      setState((prev) =>
        prev ? reduceWordtiles(prev, wordtilesActions.rejectGuess('Not enough letters')) : prev,
      );
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      if (current.playType === 'challenge') {
        if (!launch.challengeId || !services.challenges) {
          throw new Error('Family Word Challenge service is unavailable.');
        }
        const outcome = await services.challenges.submitGuess(
          launch.challengeId,
          candidate,
          current.elapsedMs,
        );
        if (!outcome.ok) {
          services.audio.playSfx('conflict');
          setState((prev) =>
            prev ? reduceWordtiles(prev, wordtilesActions.rejectGuess(outcome.message)) : prev,
          );
          return;
        }

        const nextDetail = outcome.detail;
        const nextState = buildStateFromChallengeDetail(nextDetail);
        setChallengeDetail(nextDetail);
        challengeDetailRef.current = nextDetail;
        setState(nextState);
        stateRef.current = nextState;

        if (nextState.status === 'won') {
          services.audio.playSfx('win');
          setSummaryOpen(true);
        } else if (nextState.status === 'lost') {
          services.audio.playSfx('conflict');
          setSummaryOpen(true);
        } else {
          services.audio.playSfx('place');
        }
        return;
      }

      const validWord = await clientRef.current.isValidGuess(current.wordLength, candidate);
      if (!validWord) {
        services.audio.playSfx('conflict');
        setState((prev) =>
          prev ? reduceWordtiles(prev, wordtilesActions.rejectGuess('Not in word list')) : prev,
        );
        return;
      }

      if (current.hardMode) {
        const hardCheck =
          current.mode === 'quordle' && clientRef.current.validateQuordleHardMode
            ? await clientRef.current.validateQuordleHardMode(current.boards, candidate)
            : current.mode !== 'quordle'
              ? await clientRef.current.validateHardMode(current.guesses, candidate)
              : { valid: true };
        if (!hardCheck.valid) {
          services.audio.playSfx('conflict');
          setState((prev) =>
            prev
              ? reduceWordtiles(
                  prev,
                  wordtilesActions.rejectGuess(
                    hardCheck.violation?.message ?? 'Must follow Hard Mode clues',
                  ),
                )
              : prev,
          );
          return;
        }
      }

      const nowMs = Date.now();
      let nextState: WordtilesState;
      if (current.mode === 'quordle') {
        const priorWords = current.guesses.map((g) => g.word);
        let boardStates: readonly (readonly ('absent' | 'present' | 'correct')[] | null)[];
        if (clientRef.current.evaluateQuordle) {
          const qRes = await clientRef.current.evaluateQuordle(current.targets, [
            ...priorWords,
            candidate,
          ]);
          boardStates = current.boards.map((b, idx) => {
            if (b.solved) {
              return null;
            }
            const updatedBoard = qRes.boards[idx];
            const lastRow = updatedBoard?.rows[updatedBoard.rows.length - 1];
            return lastRow ? lastRow.states : null;
          });
        } else {
          boardStates = await Promise.all(
            current.boards.map((b) =>
              b.solved
                ? Promise.resolve(null)
                : clientRef.current.evaluateGuess(b.target, candidate),
            ),
          );
        }
        nextState = reduceWordtiles(
          current,
          wordtilesActions.commitQuordleGuess(candidate, boardStates, nowMs),
        );
      } else {
        const evalStates = await clientRef.current.evaluateGuess(current.target, candidate);
        nextState = reduceWordtiles(
          current,
          wordtilesActions.commitGuess({ word: candidate, states: evalStates }, nowMs),
        );
      }

      setState(nextState);
      stateRef.current = nextState;
      dirtyRef.current = true;

      if (nextState.status === 'won') {
        services.audio.playSfx('win');
        const wonAtIso = nextState.completedAt ?? new Date(nowMs).toISOString();
        const recordMode = nextState.playType === 'daily' ? 'daily' : 'standard';
        const wonResult = recordWordtilesGameWon(statsRef.current, {
          mode: nextState.mode,
          playType: recordMode,
          dailyDate: nextState.dailyDate,
          guessCount: nextState.guesses.length,
          elapsedMs: nextState.elapsedMs,
        });
        setStats(wonResult.stats);
        statsRef.current = wonResult.stats;
        setIsNewBest(wonResult.isNewPersonalBest);

        await services.storage
          .saveStats({
            schemaVersion: WORDTILES_STATS_SCHEMA_VERSION,
            profileId: services.activeProfile.id,
            gameId: 'wordtiles',
            updatedAt: wonAtIso,
            stats: wonResult.stats,
          })
          .catch(() => {});

        await services.storage
          .recordCompletedPuzzle({
            profileId: services.activeProfile.id,
            gameId: 'wordtiles',
            puzzleId: nextState.puzzleId,
            difficulty: nextState.mode,
            mode: recordMode,
            ...(nextState.dailyDate ? { dailyDate: nextState.dailyDate } : {}),
            completedAt: wonAtIso,
            elapsedMs: nextState.elapsedMs,
            hintsUsed: nextState.guesses.length,
          })
          .catch(() => {});

        void services.sync?.recordPuzzleAttempt({
          gameId: 'wordtiles',
          puzzleId: nextState.puzzleId,
          difficulty: nextState.mode,
          mode: recordMode,
          ...(nextState.dailyDate ? { dailyDate: nextState.dailyDate } : {}),
          status: 'completed',
          elapsedMs: nextState.elapsedMs,
          hintsUsed: nextState.guesses.length,
          startedAt: startedAtRef.current,
          completedAt: wonAtIso,
        });

        await persistState(nextState, 'complete');
        setSummaryOpen(true);

        if (nextState.playType === 'daily' && nextState.dailyDate && services.leaderboards) {
          setLeaderboardStatus({ kind: 'submitting' });
          void services.leaderboards
            .submitResult({
              puzzleId: nextState.puzzleId,
              mode: 'daily',
              dailyDate: nextState.dailyDate,
              difficulty: nextState.mode,
              guesses: nextState.guesses.map((g) => g.word),
              hardMode: nextState.hardMode,
              elapsedMs: nextState.elapsedMs,
              hintsUsed: 0,
              completedAt: wonAtIso,
            })
            .then((outcome) => {
              if (outcome.status === 'submitted') {
                setLeaderboardStatus({
                  kind: 'ranked',
                  householdRank: outcome.result.householdRank,
                  totalHouseholdEntries: outcome.result.totalHouseholdEntries,
                });
              } else if (outcome.status === 'queued') {
                setLeaderboardStatus({ kind: 'queued' });
              } else {
                setLeaderboardStatus(null);
              }
            })
            .catch(() => {
              setLeaderboardStatus(null);
            });
        }
      } else if (nextState.status === 'lost') {
        services.audio.playSfx('conflict');
        await persistState(nextState, 'complete');
        setSummaryOpen(true);
      } else {
        services.audio.playSfx('place');
        await persistState(nextState, 'move');
      }
    } catch (err) {
      setState((prev) =>
        prev
          ? reduceWordtiles(
              prev,
              wordtilesActions.rejectGuess(
                err instanceof Error ? err.message : 'Unable to check word.',
              ),
            )
          : prev,
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [
    launch.challengeId,
    persistState,
    services.activeProfile.id,
    services.audio,
    services.challenges,
    services.leaderboards,
    services.storage,
    services.sync,
  ]);

  // Physical keyboard support.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (summaryOpen || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const targetEl = event.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl.tagName === 'INPUT' ||
          targetEl.tagName === 'TEXTAREA' ||
          targetEl.isContentEditable)
      ) {
        return;
      }
      if (/^[a-zA-Z]$/.test(event.key)) {
        event.preventDefault();
        handleLetter(event.key.toUpperCase());
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        handleBackspace();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        void handleEnter();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBackspace, handleEnter, handleLetter, summaryOpen]);

  async function handleNewGame() {
    if (launch.playType === 'daily' || submittingRef.current) {
      return;
    }
    setLoading(true);
    try {
      await startFreshPuzzle(statsRef.current, () => false);
    } finally {
      setLoading(false);
    }
  }

  function handleBackToLibrary() {
    if (dirtyRef.current && stateRef.current) {
      void persistState(stateRef.current, 'pause');
    }
    services.onExitToLibrary();
  }

  if (loading && !state) {
    return (
      <section className="hs-wt-root" aria-label="Wordtiles">
        <p className="hs-library-caption">Preparing Wordtiles dictionary…</p>
      </section>
    );
  }

  if (loadError || !state) {
    return (
      <section className="hs-wt-root" aria-label="Wordtiles">
        <p className="hs-auth-error" role="alert">
          {loadError ?? 'Unable to load Wordtiles puzzle.'}
        </p>
        <button type="button" className="hs-btn hs-btn-primary" onClick={services.onExitToLibrary}>
          Back to Library
        </button>
      </section>
    );
  }

  const isCreatorView = Boolean(challengeDetail?.isCreator);
  const modeTitle =
    state.playType === 'challenge'
      ? `Challenge · ${formatWordtilesModeLabel(state.mode)}`
      : state.playType === 'daily' && state.dailyDate
        ? `Daily · ${formatWordtilesModeLabel(state.mode)}`
        : formatWordtilesModeLabel(state.mode);

  const railTone = state.errorMessage ? 'error' : 'info';
  const railText =
    state.errorMessage ??
    (isCreatorView
      ? `Created by you · ${challengeDetail?.results.length ?? 0} finished`
      : state.status === 'won'
        ? `Solved in ${state.guesses.length}/${state.maxGuesses}!`
        : state.status === 'lost'
          ? state.targets.length > 1
            ? `Words: ${state.targets.join(' · ')}`
            : `The word was ${state.target}`
          : `Guess ${Math.min(state.guesses.length + 1, state.maxGuesses)} of ${state.maxGuesses}`);

  return (
    <section
      className="hs-wt-root"
      aria-label="Wordtiles"
      data-mode={state.mode}
      data-finished={state.status !== 'playing' ? 'true' : 'false'}
    >
      <header className="hs-wt-hud">
        <div className="hs-wt-hud-group">
          <button
            type="button"
            className="hs-wt-hud-btn"
            aria-label="Back to Library"
            onClick={handleBackToLibrary}
          >
            <svg
              viewBox="0 0 20 20"
              className="hs-wt-hud-icon"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M12.5 4.5 7 10l5.5 5.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="hs-wt-hud-label">Library</span>
          </button>

          <span className="hs-wt-mode-pill">{modeTitle}</span>
          {state.hardMode ? <span className="hs-wt-hard-pill">Hard</span> : null}
        </div>

        <div className="hs-wt-hud-group">
          <span className="hs-wt-timer" aria-label="Elapsed time">
            {formatMMSS(state.elapsedMs)}
          </span>
          {state.playType === 'standard' ? (
            <button
              type="button"
              className="hs-wt-hud-btn"
              aria-label="New Word"
              disabled={submitting}
              onClick={() => void handleNewGame()}
            >
              <svg
                viewBox="0 0 20 20"
                className="hs-wt-hud-icon"
                aria-hidden="true"
                focusable="false"
              >
                <path
                  d="M16 10a6 6 0 1 1-1.76-4.24M16 4v3.5h-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="hs-wt-hud-label">New Word</span>
            </button>
          ) : null}
          <button
            type="button"
            className="hs-wt-hud-btn"
            aria-label="Wordtiles Stats"
            onClick={() => setSummaryOpen(true)}
          >
            <svg
              viewBox="0 0 20 20"
              className="hs-wt-hud-icon"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M4 16V9.5m6 6.5V4m6 12v-4.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
            </svg>
            <span className="hs-wt-hud-label">Stats</span>
          </button>
        </div>
      </header>

      <div className="hs-wt-stage">
        {state.mode === 'quordle' ? (
          <QuordleBoard
            boards={state.boards}
            maxGuesses={state.maxGuesses}
            currentInput={state.currentInput}
            status={state.status}
            shakeNonce={state.errorNonce}
            lastCommittedRow={state.lastCommittedRow}
          />
        ) : (
          <WordtilesBoard
            wordLength={state.wordLength}
            maxGuesses={state.maxGuesses}
            guesses={state.guesses}
            currentInput={state.currentInput}
            status={state.status}
            shakeNonce={state.errorNonce}
            lastCommittedRow={state.lastCommittedRow}
          />
        )}

        <div className="hs-wt-status-rail" data-tone={railTone} role="status" aria-live="polite">
          {railText}
        </div>

        {state.status !== 'playing' || isCreatorView ? (
          <div className="hs-wt-postgame-bar" role="group" aria-label="Completed puzzle actions">
            <button
              type="button"
              className="hs-btn hs-btn-secondary hs-wt-postgame-btn"
              onClick={() => setSummaryOpen(true)}
            >
              {isCreatorView ? 'View Results' : 'View Summary'}
            </button>
            {state.playType === 'standard' ? (
              <button
                type="button"
                className="hs-btn hs-btn-primary hs-wt-postgame-btn"
                disabled={submitting}
                onClick={() => void handleNewGame()}
              >
                New Word
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <WordtilesKeyboard
        keyStates={state.keyboardStates}
        quordleKeyStates={state.quordleKeyStates}
        disabled={state.status !== 'playing' || submitting || isCreatorView}
        onLetter={handleLetter}
        onBackspace={handleBackspace}
        onEnter={() => void handleEnter()}
      />

      <WordtilesSummaryModal
        open={summaryOpen}
        mode={state.mode}
        playType={state.playType}
        dailyDate={state.dailyDate}
        hardMode={state.hardMode}
        status={state.status}
        target={state.target}
        targets={state.targets}
        guessCount={state.guesses.length}
        maxGuesses={state.maxGuesses}
        elapsedMs={state.elapsedMs}
        isNewPersonalBest={isNewBest}
        stats={stats}
        leaderboardStatus={leaderboardStatus}
        challengeCreatorName={challengeDetail?.creator.profileName}
        challengeResults={challengeDetail?.results}
        activeProfileId={services.activeProfile.remoteProfileId ?? services.activeProfile.id}
        onOpenLeaderboard={
          state.playType === 'daily' && state.dailyDate && services.leaderboards
            ? () => {
                setSummaryOpen(false);
                services.leaderboards?.openLeaderboard({
                  kind: 'daily',
                  gameId: 'wordtiles',
                  date: state.dailyDate,
                  difficulty: state.mode,
                });
              }
            : undefined
        }
        onPlayAgain={state.playType === 'standard' ? () => void handleNewGame() : undefined}
        onClose={() => setSummaryOpen(false)}
        onExitToLibrary={handleBackToLibrary}
      />
    </section>
  );
}
