import { useEffect, useRef } from 'react';
import { formatClearingsDifficultyLabel } from '../engine/daily';
import type { ClearingsDifficulty, ClearingsStatus } from '../engine/types';

export type ClearingsLeaderboardStatus =
  | { readonly kind: 'submitting' }
  | {
      readonly kind: 'ranked';
      readonly householdRank: number;
      readonly totalHouseholdEntries: number;
    }
  | { readonly kind: 'queued' };

export interface ClearingsSummaryModalProps {
  readonly open: boolean;
  readonly status: ClearingsStatus;
  readonly difficulty: ClearingsDifficulty;
  readonly isDaily: boolean;
  readonly elapsedMs: number;
  readonly bestTimeMs?: number;
  readonly leaderboardStatus?: ClearingsLeaderboardStatus | null;
  readonly onViewLeaderboard?: () => void;
  readonly onPlayAgain: () => void;
  readonly onBackToLibrary: () => void;
  readonly onClose: () => void;
}

function formatMMSS(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function ClearingsSummaryModal({
  open,
  status,
  difficulty,
  isDaily,
  elapsedMs,
  bestTimeMs,
  leaderboardStatus,
  onViewLeaderboard,
  onPlayAgain,
  onBackToLibrary,
  onClose,
}: ClearingsSummaryModalProps) {
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    primaryBtnRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      prevFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open || status === 'playing') {
    return null;
  }

  const won = status === 'won';
  const modeLabel = `${isDaily ? 'Daily ' : ''}${formatClearingsDifficultyLabel(difficulty)}`;

  return (
    <div
      className="hs-cl-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="hs-cl-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hs-cl-modal-title"
      >
        <div>
          <h2 id="hs-cl-modal-title" className="hs-cl-modal-title">
            {won ? 'Clearing Complete!' : 'Oops — Hit a Mine'}
          </h2>
          <p className="hs-cl-modal-subtitle">
            {won
              ? `${modeLabel} solved cleanly.`
              : `${modeLabel} ended early. Try another clearing!`}
          </p>
        </div>

        <div className="hs-cl-modal-stats">
          <div className="hs-cl-stat-box">
            <span className="hs-cl-stat-label">Time</span>
            <span className="hs-cl-stat-value">{formatMMSS(elapsedMs)}</span>
          </div>
          <div className="hs-cl-stat-box">
            <span className="hs-cl-stat-label">Best ({difficulty})</span>
            <span className="hs-cl-stat-value">
              {bestTimeMs !== undefined ? formatMMSS(bestTimeMs) : '—'}
            </span>
          </div>
        </div>

        <div className="hs-cl-modal-actions">
          {won && isDaily && leaderboardStatus ? (
            <p className="hs-cl-modal-subtitle" role="status" aria-live="polite">
              {leaderboardStatus.kind === 'submitting'
                ? 'Submitting to Household leaderboard…'
                : leaderboardStatus.kind === 'queued'
                  ? 'Saved offline — will rank when back online.'
                  : `#${leaderboardStatus.householdRank} of ${leaderboardStatus.totalHouseholdEntries} in Household`}
            </p>
          ) : null}
          {won && isDaily && onViewLeaderboard ? (
            <button type="button" className="hs-cl-btn-secondary" onClick={onViewLeaderboard}>
              View Leaderboard
            </button>
          ) : null}
          <button
            ref={primaryBtnRef}
            type="button"
            className="hs-cl-btn-primary"
            onClick={onPlayAgain}
          >
            {isDaily && won ? 'Play Practice Meadow' : 'Play Again'}
          </button>
          <button type="button" className="hs-cl-btn-secondary" onClick={onBackToLibrary}>
            Back to Library
          </button>
          <button type="button" className="hs-cl-btn-secondary" onClick={onClose}>
            Inspect Board
          </button>
        </div>
      </div>
    </div>
  );
}
