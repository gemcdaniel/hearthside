import type { FamilyWordChallengeResultRow } from '@hearthside/game-core';
import { useFocusTrap } from '@hearthside/ui';
import { useId, useRef } from 'react';
import { formatWordtilesModeLabel } from '../engine/daily';
import type { WordtilesProfileStats } from '../engine/stats';
import type { WordtilesGameStatus, WordtilesMode, WordtilesPlayType } from '../engine/types';

export type WordtilesLeaderboardStatus =
  | { readonly kind: 'submitting' }
  | {
      readonly kind: 'ranked';
      readonly householdRank: number;
      readonly totalHouseholdEntries: number;
    }
  | { readonly kind: 'queued' }
  | null;

export interface WordtilesSummaryModalProps {
  readonly open: boolean;
  readonly mode: WordtilesMode;
  readonly playType: WordtilesPlayType;
  readonly dailyDate?: string;
  readonly hardMode: boolean;
  readonly status: WordtilesGameStatus;
  readonly target: string;
  readonly targets?: readonly string[];
  readonly guessCount: number;
  readonly maxGuesses: number;
  readonly elapsedMs: number;
  readonly isNewPersonalBest: boolean;
  readonly stats: WordtilesProfileStats;
  readonly leaderboardStatus?: WordtilesLeaderboardStatus;
  readonly challengeCreatorName?: string;
  readonly challengeResults?: readonly FamilyWordChallengeResultRow[];
  readonly activeProfileId?: string;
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

export function WordtilesSummaryModal({
  open,
  mode,
  playType,
  dailyDate,
  hardMode,
  status,
  target,
  targets,
  guessCount,
  maxGuesses,
  elapsedMs,
  isNewPersonalBest,
  stats,
  leaderboardStatus,
  challengeCreatorName,
  challengeResults,
  activeProfileId,
  onOpenLeaderboard,
  onPlayAgain,
  onClose,
  onExitToLibrary,
}: WordtilesSummaryModalProps) {
  const modalRef = useRef<HTMLElement>(null);
  const titleId = useId();

  useFocusTrap(modalRef, {
    active: open,
    onEscape: onClose,
  });

  if (!open) {
    return null;
  }

  const modeStats = stats.byMode[mode];
  const winPct =
    stats.gamesStarted > 0
      ? Math.min(100, Math.round((stats.gamesWon / stats.gamesStarted) * 100))
      : 0;
  const maxDist = Math.max(1, ...modeStats.guessDistribution);

  const heading =
    status === 'won'
      ? 'Word Solved!'
      : status === 'lost'
        ? 'Out of Guesses'
        : `${formatWordtilesModeLabel(mode)} Stats`;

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
      <section
        ref={modalRef}
        className="hs-modal hs-wt-summary-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="hs-wt-summary-body">
          <h2 id={titleId} className="hs-section-title">
            {heading}
          </h2>
          <p className="hs-library-caption">
            {playType === 'challenge'
              ? `Family Challenge${challengeCreatorName ? ` by ${challengeCreatorName}` : ''} · `
              : playType === 'daily' && dailyDate
                ? `Daily (${dailyDate}) · `
                : ''}
            {formatWordtilesModeLabel(mode)}
            {hardMode ? ' · Hard Mode' : ''}
          </p>

          {isNewPersonalBest && status === 'won' && playType !== 'challenge' ? (
            <span className="hs-badge" data-tone="success">
              New Personal Best!
            </span>
          ) : null}

          {status === 'lost' || (playType === 'challenge' && target) ? (
            <div className="hs-wt-answer-reveal">
              <span className="hs-wt-answer-label">
                {targets && targets.length > 1
                  ? 'The words were'
                  : playType === 'challenge'
                    ? 'Challenge word'
                    : 'The word was'}
              </span>
              {targets && targets.length > 1 ? (
                <div className="hs-wt-answer-grid">
                  {targets.map((word, idx) => (
                    <span key={`${word}-${idx}`} className="hs-wt-answer-word">
                      {word}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="hs-wt-answer-word">{target}</span>
              )}
            </div>
          ) : null}

          {status === 'won' && leaderboardStatus ? (
            <div className="hs-wt-lb-snippet" role="status">
              {leaderboardStatus.kind === 'submitting' ? (
                <span className="hs-library-caption">Posting result to leaderboard…</span>
              ) : leaderboardStatus.kind === 'ranked' ? (
                <span className="hs-badge" data-tone="accent">
                  #{leaderboardStatus.householdRank} of {leaderboardStatus.totalHouseholdEntries} in
                  Household
                </span>
              ) : (
                <span className="hs-library-caption">
                  Saved — will post to leaderboard when online
                </span>
              )}
            </div>
          ) : null}

          <div className="hs-wt-summary-metrics">
            <div className="hs-wt-metric-card">
              <span className="hs-wt-metric-value">
                {status === 'won'
                  ? `${guessCount}/${maxGuesses}`
                  : status === 'lost'
                    ? `X/${maxGuesses}`
                    : `${stats.gamesWon}`}
              </span>
              <span className="hs-wt-metric-label">
                {status === 'playing' ? 'Wins' : 'Guesses'}
              </span>
            </div>
            <div className="hs-wt-metric-card">
              <span className="hs-wt-metric-value">{formatMMSS(elapsedMs)}</span>
              <span className="hs-wt-metric-label">Time</span>
            </div>
            <div className="hs-wt-metric-card">
              <span className="hs-wt-metric-value">{winPct}%</span>
              <span className="hs-wt-metric-label">Win Rate</span>
            </div>
            <div className="hs-wt-metric-card">
              <span className="hs-wt-metric-value">{stats.currentDailyStreak}d</span>
              <span className="hs-wt-metric-label">Best {stats.bestDailyStreak}d</span>
            </div>
          </div>

          {playType === 'challenge' ? (
            <div className="hs-wt-challenge-results">
              <h3 className="hs-wt-dist-title">Household Results</h3>
              {challengeResults && challengeResults.length > 0 ? (
                <ol
                  className="hs-wt-challenge-results-list"
                  aria-label="Household Challenge Results"
                >
                  {challengeResults.map((row, idx) => {
                    const isSelf = activeProfileId === row.profileId;
                    return (
                      <li
                        key={row.profileId}
                        className="hs-wt-challenge-result-row"
                        data-self={isSelf ? 'true' : 'false'}
                      >
                        <span className="hs-wt-challenge-rank">#{idx + 1}</span>
                        <span className="hs-wt-challenge-name">{row.profileName}</span>
                        <span className="hs-wt-challenge-score">
                          {row.status === 'won' ? `${row.guessesUsed}/${maxGuesses}` : 'Missed'}
                        </span>
                        <span className="hs-wt-challenge-time">{formatMMSS(row.elapsedMs)}</span>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="hs-library-caption">No other household members have finished yet.</p>
              )}
            </div>
          ) : (
            <div className="hs-wt-dist-wrap">
              <h3 className="hs-wt-dist-title">
                Guess Distribution ({formatWordtilesModeLabel(mode)})
              </h3>
              <div className="hs-wt-dist-list">
                {modeStats.guessDistribution.map((count, index) => {
                  const rowNum = index + 1;
                  const widthPct = Math.max(8, Math.round((count / maxDist) * 100));
                  const isWinningRow = status === 'won' && guessCount === rowNum;
                  return (
                    <div key={rowNum} className="hs-wt-dist-row">
                      <span>{rowNum}</span>
                      <div className="hs-wt-dist-bar-track">
                        <div
                          className="hs-wt-dist-bar"
                          data-highlight={isWinningRow ? 'true' : 'false'}
                          style={{ width: `${widthPct}%` }}
                        >
                          {count}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="hs-btn-group hs-wt-summary-actions">
            {onOpenLeaderboard ? (
              <button type="button" className="hs-btn hs-btn-primary" onClick={onOpenLeaderboard}>
                View Leaderboard
              </button>
            ) : null}
            {onPlayAgain ? (
              <button
                type="button"
                className={onOpenLeaderboard ? 'hs-btn hs-btn-secondary' : 'hs-btn hs-btn-primary'}
                onClick={onPlayAgain}
              >
                Play Again
              </button>
            ) : null}
            <button type="button" className="hs-btn hs-btn-secondary" onClick={onClose}>
              View Board
            </button>
            <button type="button" className="hs-btn hs-btn-secondary" onClick={onExitToLibrary}>
              Back to Play
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
