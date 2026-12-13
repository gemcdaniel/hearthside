import { useFocusTrap } from '@hearthside/ui';
import { useId, useRef } from 'react';
import { formatWordtilesModeLabel } from '../engine/daily';
import type { WordtilesProfileStats } from '../engine/stats';
import type { WordtilesGameStatus, WordtilesMode, WordtilesPlayType } from '../engine/types';

export interface WordtilesSummaryModalProps {
  readonly open: boolean;
  readonly mode: WordtilesMode;
  readonly playType: WordtilesPlayType;
  readonly dailyDate?: string;
  readonly hardMode: boolean;
  readonly status: WordtilesGameStatus;
  readonly target: string;
  readonly guessCount: number;
  readonly maxGuesses: number;
  readonly elapsedMs: number;
  readonly isNewPersonalBest: boolean;
  readonly stats: WordtilesProfileStats;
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
  guessCount,
  maxGuesses,
  elapsedMs,
  isNewPersonalBest,
  stats,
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
            {playType === 'daily' && dailyDate ? `Daily (${dailyDate}) · ` : ''}
            {formatWordtilesModeLabel(mode)}
            {hardMode ? ' · Hard Mode' : ''}
          </p>

          {isNewPersonalBest && status === 'won' ? (
            <span className="hs-badge" data-tone="success">
              New Personal Best!
            </span>
          ) : null}

          {status === 'lost' ? (
            <div className="hs-wt-answer-reveal">
              <span className="hs-wt-answer-label">The word was</span>
              <span className="hs-wt-answer-word">{target}</span>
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

          <div className="hs-btn-group hs-wt-summary-actions">
            {onPlayAgain ? (
              <button type="button" className="hs-btn hs-btn-primary" onClick={onPlayAgain}>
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
