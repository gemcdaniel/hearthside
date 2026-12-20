import { CharacterPortrait } from '@hearthside/card-table';
import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';
import type { HeartsPublicSeat } from '../types';

export interface HandSummaryModalProps {
  readonly open: boolean;
  readonly handNumber: number;
  readonly targetScore: number;
  readonly moonShooterSeat: number;
  readonly seats: readonly HeartsPublicSeat[];
  readonly viewerSeat: number;
  readonly onNextHand: () => void;
}

export function HandSummaryModal({
  open,
  handNumber,
  targetScore,
  moonShooterSeat,
  seats,
  viewerSeat,
  onNextHand,
}: HandSummaryModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { active: open, onEscape: onNextHand });

  if (!open) {
    return null;
  }

  const shooter = moonShooterSeat >= 0 ? seats[moonShooterSeat] : undefined;

  return (
    <div className="hs-ht-modal-backdrop">
      <div
        ref={ref}
        className="hs-ht-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Hand ${handNumber} summary`}
      >
        <h2 className="hs-ht-modal-title">Hand {handNumber} Complete</h2>
        {shooter ? (
          <p className="hs-ht-moon-banner" role="status">
            {shooter.index === viewerSeat
              ? 'You Shot the Moon!'
              : `${shooter.displayName} Shot the Moon!`}{' '}
            (0 pts, +26 to everyone else)
          </p>
        ) : (
          <p className="hs-ht-modal-subtitle">
            First to {targetScore} pts ends the match (lowest wins)
          </p>
        )}

        <ul className="hs-ht-score-list" aria-label="Hand scores">
          {[...seats]
            .sort((a, b) => a.totalScore - b.totalScore || a.index - b.index)
            .map((seat) => (
              <li
                key={seat.index}
                className={`hs-ht-score-row ${seat.index === moonShooterSeat ? 'hs-ht-score-winner' : ''}`}
              >
                <CharacterPortrait
                  size="sm"
                  seat={{
                    seatIndex: seat.index,
                    kind: seat.kind,
                    displayName: seat.displayName,
                    characterId: seat.characterId,
                    difficulty: seat.difficulty,
                    cardCount: seat.handCount,
                    expression: seat.index === moonShooterSeat ? 'celebrating' : 'idle',
                  }}
                />
                <span className="hs-ht-score-pts">
                  +
                  {seat.index === moonShooterSeat ? 0 : moonShooterSeat >= 0 ? 26 : seat.handPoints}{' '}
                  · {seat.totalScore} pts
                </span>
              </li>
            ))}
        </ul>

        <div className="hs-ht-modal-actions">
          <button type="button" className="hs-ht-btn-primary" onClick={onNextHand}>
            Next Hand
          </button>
        </div>
      </div>
    </div>
  );
}
