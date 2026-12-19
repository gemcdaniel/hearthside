import { useFocusTrap } from '@hearthside/ui';
import { useId, useMemo, useRef, useState } from 'react';
import { formatLettergridDifficultyLabel } from '../engine/daily';
import type { LettergridProfileStats } from '../engine/stats';
import type {
  FoundLettergridWord,
  LettergridDifficulty,
  LettergridStatus,
  SolvedWord,
} from '../engine/types';

export type LettergridLeaderboardStatus = 'idle' | 'submitting' | 'queued' | 'submitted';

export interface LettergridSummaryModalProps {
  readonly open: boolean;
  readonly difficulty: LettergridDifficulty;
  readonly isDaily: boolean;
  readonly dailyDate?: string;
  readonly status: LettergridStatus;
  readonly score: number;
  readonly totalPossibleWords: number;
  readonly maxScore: number;
  readonly foundWords: readonly FoundLettergridWord[];
  readonly solvedWords: readonly SolvedWord[] | null;
  readonly loadingSolvedWords: boolean;
  readonly isNewHighScore: boolean;
  readonly stats: LettergridProfileStats;
  readonly leaderboardStatus?: LettergridLeaderboardStatus;
  readonly householdRank?: number;
  readonly totalHouseholdEntries?: number;
  readonly onViewLeaderboard?: () => void;
  readonly onPlayAgain?: () => void;
  readonly onClose: () => void;
  readonly onExitToLibrary: () => void;
}

export function LettergridSummaryModal({
  open,
  difficulty,
  isDaily,
  dailyDate,
  status,
  score,
  totalPossibleWords,
  maxScore,
  foundWords,
  solvedWords,
  loadingSolvedWords,
  isNewHighScore,
  stats,
  leaderboardStatus = 'idle',
  householdRank,
  totalHouseholdEntries,
  onViewLeaderboard,
  onPlayAgain,
  onClose,
  onExitToLibrary,
}: LettergridSummaryModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [filterMode, setFilterMode] = useState<'missed' | 'all'>('missed');

  useFocusTrap(dialogRef, {
    active: open,
    onEscape: onClose,
  });

  const foundSet = useMemo(() => new Set(foundWords.map((w) => w.word)), [foundWords]);

  const longestWord = useMemo(() => {
    let best = '';
    for (const w of foundWords) {
      if (w.word.length > best.length) {
        best = w.word;
      }
    }
    return best;
  }, [foundWords]);

  const visibleSolved = useMemo(() => {
    if (!solvedWords) {
      return [];
    }
    const list =
      filterMode === 'missed' ? solvedWords.filter((sw) => !foundSet.has(sw.word)) : solvedWords;
    return list;
  }, [filterMode, foundSet, solvedWords]);

  if (!open) {
    return null;
  }

  const isFinished = status === 'finished';
  const headline = isFinished ? 'Round Complete!' : 'Lettergrid Stats';
  const modeLabel = isDaily
    ? `Daily ${formatLettergridDifficultyLabel(difficulty)} · ${dailyDate ?? ''}`
    : formatLettergridDifficultyLabel(difficulty);
  const missedCount = solvedWords
    ? solvedWords.filter((sw) => !foundSet.has(sw.word)).length
    : Math.max(0, totalPossibleWords - foundWords.length);

  return (
    <div
      className="hs-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="hs-modal hs-lg-summary-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="hs-lg-summary-body">
          <div className="hs-lg-summary-head">
            <div>
              <p className="hs-eyebrow">{modeLabel}</p>
              <h2 id={titleId} className="hs-modal-title">
                {headline}
              </h2>
            </div>
            <button
              type="button"
              className="hs-btn hs-btn-secondary hs-lg-close-btn"
              onClick={onClose}
              aria-label="Close summary"
            >
              Close
            </button>
          </div>

          {isFinished && isNewHighScore ? (
            <div className="hs-lg-highscore-banner" data-tone="success">
              <strong>New High Score!</strong> You scored{' '}
              <span className="hs-tabular">{score}</span> points.
            </div>
          ) : null}

          <dl className="hs-lg-stat-grid">
            <div className="hs-lg-stat-card">
              <dt>Score</dt>
              <dd className="hs-tabular">{score}</dd>
            </div>
            <div className="hs-lg-stat-card">
              <dt>Words</dt>
              <dd className="hs-tabular">
                {foundWords.length}
                {totalPossibleWords > 0 ? ` / ${totalPossibleWords}` : ''}
              </dd>
            </div>
            <div className="hs-lg-stat-card">
              <dt>Longest</dt>
              <dd>{longestWord || '—'}</dd>
            </div>
            <div className="hs-lg-stat-card">
              <dt>Streak</dt>
              <dd className="hs-tabular">{stats.currentDailyStreak}</dd>
            </div>
          </dl>

          <p className="hs-lg-meta-note">
            Best streak: <strong className="hs-tabular">{stats.bestDailyStreak}</strong> · Board max
            score: <strong className="hs-tabular">{maxScore}</strong>
          </p>

          {isFinished && isDaily && leaderboardStatus !== 'idle' ? (
            <div className="hs-lg-leaderboard-banner" role="status" data-status={leaderboardStatus}>
              {leaderboardStatus === 'submitted' &&
              householdRank !== undefined &&
              totalHouseholdEntries !== undefined ? (
                <span>
                  Ranked{' '}
                  <strong className="hs-tabular">
                    #{householdRank} of {totalHouseholdEntries}
                  </strong>{' '}
                  in Household
                </span>
              ) : leaderboardStatus === 'queued' ? (
                <span>Queued for sync when online</span>
              ) : (
                <span>Submitting Daily score…</span>
              )}
            </div>
          ) : null}

          {isFinished ? (
            <section className="hs-lg-missed-section" aria-label="Words You Missed">
              <div className="hs-lg-missed-head">
                <h3 className="hs-eyebrow">Words You Missed ({missedCount})</h3>
                <div className="hs-lg-filter-pills" role="group" aria-label="Word breakdown filter">
                  <button
                    type="button"
                    className={
                      filterMode === 'missed'
                        ? 'hs-btn hs-btn-primary hs-lg-filter-btn'
                        : 'hs-btn hs-btn-secondary hs-lg-filter-btn'
                    }
                    aria-pressed={filterMode === 'missed'}
                    onClick={() => setFilterMode('missed')}
                  >
                    Missed
                  </button>
                  <button
                    type="button"
                    className={
                      filterMode === 'all'
                        ? 'hs-btn hs-btn-primary hs-lg-filter-btn'
                        : 'hs-btn hs-btn-secondary hs-lg-filter-btn'
                    }
                    aria-pressed={filterMode === 'all'}
                    onClick={() => setFilterMode('all')}
                  >
                    All Possible
                  </button>
                </div>
              </div>

              {loadingSolvedWords ? (
                <p className="hs-lg-meta-note">Finding all words on this board…</p>
              ) : visibleSolved.length === 0 ? (
                <p className="hs-lg-meta-note">
                  {filterMode === 'missed'
                    ? 'Incredible — you found every word on this board!'
                    : 'Word breakdown is unavailable for this board.'}
                </p>
              ) : (
                <ul
                  className="hs-lg-breakdown-list"
                  role="list"
                  tabIndex={0}
                  aria-label={
                    filterMode === 'missed' ? 'Missed words list' : 'All possible words list'
                  }
                >
                  {visibleSolved.map((sw) => {
                    const wasFound = foundSet.has(sw.word);
                    return (
                      <li
                        key={sw.word}
                        className="hs-lg-breakdown-pill"
                        data-found={wasFound ? 'true' : 'false'}
                        aria-label={`${sw.word}, ${sw.score} ${sw.score === 1 ? 'point' : 'points'}${wasFound ? ', found' : ', missed'}`}
                      >
                        {wasFound ? (
                          <span aria-hidden="true" className="hs-lg-pill-check">
                            ✓
                          </span>
                        ) : null}
                        <span>{sw.word}</span>
                        <span className="hs-lg-pill-pts hs-tabular">+{sw.score}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}

          <div className="hs-lg-summary-actions">
            {isFinished && isDaily && onViewLeaderboard ? (
              <button type="button" className="hs-btn hs-btn-secondary" onClick={onViewLeaderboard}>
                View Leaderboard
              </button>
            ) : null}
            {!isDaily && onPlayAgain ? (
              <button type="button" className="hs-btn hs-btn-primary" onClick={onPlayAgain}>
                Play Again
              </button>
            ) : null}
            <button
              type="button"
              className={
                !isDaily && onPlayAgain ? 'hs-btn hs-btn-secondary' : 'hs-btn hs-btn-primary'
              }
              onClick={onExitToLibrary}
            >
              Back to Play
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
