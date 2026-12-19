import { useEffect, useRef } from 'react';
import { formatCrownsDifficultyLabel } from '../engine/daily';
import type { CrownsDifficulty } from '../engine/types';

export interface CrownsVictoryModalProps {
  readonly open: boolean;
  readonly difficulty: CrownsDifficulty;
  readonly isDaily: boolean;
  readonly elapsedMs: number;
  readonly currentDailyStreak: number;
  readonly bestDailyStreak: number;
  readonly onPlayAgain: () => void;
  readonly onBackToPlay: () => void;
  readonly onClose: () => void;
}

function formatMMSS(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function CrownsVictoryModal({
  open,
  difficulty,
  isDaily,
  elapsedMs,
  currentDailyStreak,
  bestDailyStreak,
  onPlayAgain,
  onBackToPlay,
  onClose,
}: CrownsVictoryModalProps) {
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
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

  if (!open) return null;

  const modeLabel = `${isDaily ? 'Daily ' : ''}${formatCrownsDifficultyLabel(difficulty)}`;

  return (
    <div
      className="hs-cr-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="hs-cr-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hs-cr-victory-title"
      >
        <div>
          <h2 id="hs-cr-victory-title" className="hs-cr-modal-title">
            All Crowns Placed!
          </h2>
          <p className="hs-cr-modal-subtitle">{modeLabel} solved cleanly.</p>
        </div>

        <div className="hs-cr-modal-stats">
          <div className="hs-cr-stat-box">
            <span className="hs-cr-stat-label">Time</span>
            <span className="hs-cr-stat-value">{formatMMSS(elapsedMs)}</span>
          </div>
          <div className="hs-cr-stat-box">
            <span className="hs-cr-stat-label">Daily Streak</span>
            <span className="hs-cr-stat-value">
              {currentDailyStreak} (best {bestDailyStreak})
            </span>
          </div>
        </div>

        <div className="hs-cr-modal-actions">
          <button
            ref={primaryBtnRef}
            type="button"
            className="hs-cr-btn-primary"
            onClick={onPlayAgain}
          >
            {isDaily ? 'Play Practice Board' : 'Play Again'}
          </button>
          <button type="button" className="hs-cr-btn-secondary" onClick={onBackToPlay}>
            Back to Play
          </button>
          <button type="button" className="hs-cr-btn-secondary" onClick={onClose}>
            Inspect Board
          </button>
        </div>
      </div>
    </div>
  );
}
