import { useFocusTrap } from '@hearthside/ui';
import { useId, useRef } from 'react';
import {
  formatWordsearchDifficultyLabel,
  formatWordsearchShortDifficultyLabel,
} from '../engine/daily';
import type { WordsearchProfileStats } from '../engine/stats';
import type { WordsearchDifficulty, WordsearchGameStatus } from '../engine/types';

export type WordsearchLeaderboardStatus =
  | null
  | { readonly kind: 'submitting' }
  | {
      readonly kind: 'ranked';
      readonly householdRank: number;
      readonly totalHouseholdEntries: number;
    }
  | { readonly kind: 'queued' };

export interface WordsearchSummaryModalProps {
  readonly open: boolean;
  readonly difficulty: WordsearchDifficulty;
  readonly themeName: string;
  readonly isDaily: boolean;
  readonly dailyDate?: string;
  readonly status: WordsearchGameStatus;
  readonly foundCount: number;
  readonly totalWords: number;
  readonly elapsedMs: number;
  readonly isNewPersonalBest: boolean;
  readonly stats: WordsearchProfileStats;
  readonly leaderboardStatus?: WordsearchLeaderboardStatus;
  readonly onOpenLeaderboard?: () => void;
  readonly onPlayAgain?: () => void;
  readonly onClose: () => void;
  readonly onExitToLibrary: () => void;
}

function formatMMSS(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function WordsearchSummaryModal({
  open,
  difficulty,
  themeName,
  isDaily,
  dailyDate,
  status,
  foundCount,
  totalWords,
  elapsedMs,
  isNewPersonalBest,
  stats,
  leaderboardStatus = null,
  onOpenLeaderboard,
  onPlayAgain,
  onClose,
  onExitToLibrary,
}: WordsearchSummaryModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(dialogRef, {
    active: open,
    onEscape: onClose,
  });

  if (!open) {
    return null;
  }

  const isWon = status === 'won';
  const headline = isWon ? 'All Words Found!' : 'Word Search Stats';
  const modeLabel = isDaily
    ? `Daily ${formatWordsearchShortDifficultyLabel(difficulty)} · ${dailyDate ?? ''}`
    : `${formatWordsearchDifficultyLabel(difficulty)} · ${themeName}`;

  const diffStats = stats.byDifficulty[difficulty];
  const winRate =
    stats.gamesStarted > 0 ? Math.round((stats.gamesWon / stats.gamesStarted) * 100) : 0;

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
        className="hs-modal hs-ws-summary-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="hs-ws-summary-body">
          <div className="hs-ws-summary-head">
            <div>
              <p className="hs-eyebrow">{modeLabel}</p>
              <h2 id={titleId} className="hs-modal-title">
                {headline}
              </h2>
            </div>
            <button
              type="button"
              className="hs-btn hs-btn-secondary hs-ws-close-btn"
              onClick={onClose}
              aria-label="Close summary"
            >
              Close
            </button>
          </div>

          {isWon ? (
            <div className="hs-ws-victory-banner" data-tone="success">
              <div>
                <strong>{themeName}</strong> — {foundCount}/{totalWords} words found in{' '}
                <span className="hs-tabular">{formatMMSS(elapsedMs)}</span>.
              </div>
              {isNewPersonalBest ? (
                <span className="hs-badge" data-tone="success">
                  Personal Best!
                </span>
              ) : null}
            </div>
          ) : (
            <p className="hs-ws-summary-progress">
              Current board:{' '}
              <strong>
                {foundCount}/{totalWords}
              </strong>{' '}
              words found · <span className="hs-tabular">{formatMMSS(elapsedMs)}</span>
            </p>
          )}

          {isWon && isDaily && leaderboardStatus ? (
            <div className="hs-ws-lb-snippet" role="status" aria-live="polite">
              {leaderboardStatus.kind === 'submitting' ? (
                <span>Posting to Household leaderboard…</span>
              ) : leaderboardStatus.kind === 'ranked' ? (
                <span>
                  #{leaderboardStatus.householdRank} of {leaderboardStatus.totalHouseholdEntries} in
                  Household
                </span>
              ) : (
                <span>Saved — will post to leaderboard when online</span>
              )}
            </div>
          ) : null}

          <dl className="hs-ws-stat-grid">
            <div className="hs-ws-stat-card">
              <dt>Played</dt>
              <dd className="hs-tabular">{stats.gamesStarted}</dd>
            </div>
            <div className="hs-ws-stat-card">
              <dt>Solved</dt>
              <dd className="hs-tabular">{winRate}%</dd>
            </div>
            <div className="hs-ws-stat-card">
              <dt>Daily Streak</dt>
              <dd className="hs-tabular">{stats.currentDailyStreak}</dd>
            </div>
            <div className="hs-ws-stat-card">
              <dt>Best Streak</dt>
              <dd className="hs-tabular">{stats.bestDailyStreak}</dd>
            </div>
          </dl>

          <div className="hs-ws-best-times">
            <p className="hs-eyebrow">Best Times</p>
            <div className="hs-ws-best-row">
              {(['easy', 'medium', 'hard'] as const).map((tier) => {
                const best = stats.byDifficulty[tier].bestTimeMs;
                return (
                  <div key={tier} className="hs-ws-best-pill" data-active={tier === difficulty}>
                    <span>{formatWordsearchShortDifficultyLabel(tier)}</span>
                    <strong className="hs-tabular">{best !== null ? formatMMSS(best) : '—'}</strong>
                  </div>
                );
              })}
            </div>
            {diffStats.gamesWon > 0 ? (
              <p className="hs-ws-avg-note">
                {formatWordsearchShortDifficultyLabel(difficulty)} average:{' '}
                <span className="hs-tabular">
                  {formatMMSS(Math.round(diffStats.totalTimeMs / diffStats.gamesWon))}
                </span>
              </p>
            ) : null}
          </div>

          <div className="hs-ws-summary-actions">
            {isDaily && isWon && onOpenLeaderboard ? (
              <button type="button" className="hs-btn hs-btn-primary" onClick={onOpenLeaderboard}>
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
                (!isDaily && onPlayAgain) || (isDaily && isWon && onOpenLeaderboard)
                  ? 'hs-btn hs-btn-secondary'
                  : 'hs-btn hs-btn-primary'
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
