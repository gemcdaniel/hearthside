import { useFocusTrap } from '@hearthside/ui';
import { useId, useRef } from 'react';
import { formatNonogramsDifficultyLabel } from '../engine/daily';
import type { NonogramsProfileStats } from '../engine/stats';
import { CELL_FILLED, type NonogramsCell, type NonogramsDifficulty } from '../engine/types';

export type NonogramsLeaderboardStatus =
  | null
  | { readonly kind: 'submitting' }
  | {
      readonly kind: 'ranked';
      readonly householdRank: number;
      readonly totalHouseholdEntries: number;
    }
  | { readonly kind: 'queued' };

export interface NonogramsVictoryModalProps {
  readonly open: boolean;
  readonly difficulty: NonogramsDifficulty;
  readonly size: number;
  readonly isDaily: boolean;
  readonly dailyDate?: string;
  readonly title?: string;
  readonly cells: readonly NonogramsCell[];
  readonly elapsedMs: number;
  readonly isNewPersonalBest: boolean;
  readonly stats: NonogramsProfileStats;
  readonly leaderboardStatus?: NonogramsLeaderboardStatus;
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

export function NonogramsVictoryModal({
  open,
  difficulty,
  size,
  isDaily,
  dailyDate,
  title,
  cells,
  elapsedMs,
  isNewPersonalBest,
  stats,
  leaderboardStatus = null,
  onOpenLeaderboard,
  onPlayAgain,
  onClose,
  onExitToLibrary,
}: NonogramsVictoryModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(dialogRef, {
    active: open,
    onEscape: onClose,
  });

  if (!open) {
    return null;
  }

  const modeLabel = isDaily
    ? `Daily ${formatNonogramsDifficultyLabel(difficulty)} · ${dailyDate ?? ''}`
    : formatNonogramsDifficultyLabel(difficulty);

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
        className="hs-modal hs-ng-summary-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="hs-ng-summary-body">
          <div className="hs-ng-summary-head">
            <div>
              <p className="hs-eyebrow">{modeLabel}</p>
              <h2 id={titleId} className="hs-modal-title">
                {title ? title : 'Picture Complete!'}
              </h2>
            </div>
            <button
              type="button"
              className="hs-btn hs-btn-secondary hs-ng-close-btn"
              onClick={onClose}
              aria-label="Close summary"
            >
              Close
            </button>
          </div>

          <div
            className="hs-ng-reveal-frame"
            role="img"
            aria-label={
              title ? `Completed pixel art picture: ${title}` : 'Completed pixel art picture'
            }
          >
            <svg
              viewBox={`0 0 ${size} ${size}`}
              className="hs-ng-reveal-svg"
              shapeRendering="crispEdges"
            >
              {cells.map((cell, idx) => {
                if (cell !== CELL_FILLED) {
                  return null;
                }
                const r = Math.floor(idx / size);
                const c = idx % size;
                return (
                  <rect key={idx} x={c} y={r} width={1} height={1} className="hs-ng-reveal-pixel" />
                );
              })}
            </svg>
          </div>

          {isNewPersonalBest ? (
            <div className="hs-ng-pb-banner" role="status">
              <strong>New Personal Best!</strong> Solved in{' '}
              <span className="hs-tabular">{formatMMSS(elapsedMs)}</span>.
            </div>
          ) : null}

          {isDaily && leaderboardStatus ? (
            <div className="hs-ng-lb-snippet" role="status" aria-live="polite">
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

          <dl className="hs-ng-stat-grid">
            <div className="hs-ng-stat-card">
              <dt>Time</dt>
              <dd className="hs-tabular">{formatMMSS(elapsedMs)}</dd>
            </div>
            <div className="hs-ng-stat-card">
              <dt>Board</dt>
              <dd className="hs-tabular">
                {size}×{size}
              </dd>
            </div>
            <div className="hs-ng-stat-card">
              <dt>Streak</dt>
              <dd className="hs-tabular">{stats.currentDailyStreak}</dd>
            </div>
            <div className="hs-ng-stat-card">
              <dt>Best Streak</dt>
              <dd className="hs-tabular">{stats.bestDailyStreak}</dd>
            </div>
          </dl>

          <div className="hs-ng-summary-actions">
            {isDaily && onOpenLeaderboard ? (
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
                (!isDaily && onPlayAgain) || (isDaily && onOpenLeaderboard)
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
