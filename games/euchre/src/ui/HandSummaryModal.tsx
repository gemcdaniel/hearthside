import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';
import { formatHandOutcome, type EuchreHandResult } from '../types';

export interface HandSummaryModalProps {
  readonly open: boolean;
  readonly handNumber: number;
  readonly targetScore: number;
  readonly viewerTeam: number;
  readonly teamScores: readonly [number, number];
  readonly lastHandResult?: EuchreHandResult;
  readonly onNextHand: () => void;
}

export function HandSummaryModal({
  open,
  handNumber,
  targetScore,
  viewerTeam,
  teamScores,
  lastHandResult,
  onNextHand,
}: HandSummaryModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { active: open, onEscape: onNextHand });

  if (!open) {
    return null;
  }

  const ourScore = teamScores[viewerTeam] ?? 0;
  const theirScore = teamScores[1 - viewerTeam] ?? 0;
  const ourTricks = lastHandResult ? (lastHandResult.tricksWon[viewerTeam] ?? 0) : 0;
  const theirTricks = lastHandResult ? (lastHandResult.tricksWon[1 - viewerTeam] ?? 0) : 0;
  const outcome = lastHandResult ? formatHandOutcome(lastHandResult, viewerTeam) : 'Hand Complete';

  return (
    <div className="hs-eu-modal-backdrop">
      <div
        ref={ref}
        className="hs-eu-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Hand ${handNumber} summary`}
      >
        <h2 className="hs-eu-modal-title">Hand {handNumber} Complete</h2>
        <p className="hs-eu-outcome-banner" role="status">
          {outcome}
        </p>
        <p className="hs-eu-modal-subtitle">First team to {targetScore} pts wins</p>

        <ul className="hs-eu-score-list" aria-label="Team scores">
          <li
            className={`hs-eu-score-row ${lastHandResult?.scoringTeam === viewerTeam ? 'hs-eu-score-winner' : ''}`}
          >
            <span className="hs-eu-score-pts">Us ({ourTricks} tricks)</span>
            <span className="hs-eu-score-pts">{ourScore} pts</span>
          </li>
          <li
            className={`hs-eu-score-row ${lastHandResult?.scoringTeam === 1 - viewerTeam ? 'hs-eu-score-winner' : ''}`}
          >
            <span className="hs-eu-score-pts">Them ({theirTricks} tricks)</span>
            <span className="hs-eu-score-pts">{theirScore} pts</span>
          </li>
        </ul>

        <div className="hs-eu-modal-actions">
          <button type="button" className="hs-eu-btn-primary" onClick={onNextHand}>
            Next Hand
          </button>
        </div>
      </div>
    </div>
  );
}
