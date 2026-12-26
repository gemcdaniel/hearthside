import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';
import type { TeamHandBreakdown } from '../types';

export interface HandSummaryModalProps {
  readonly open: boolean;
  readonly handNumber: number;
  readonly targetScore: number;
  readonly viewerTeam: number;
  readonly teamScores: readonly [number, number];
  readonly teamBags: readonly [number, number];
  readonly breakdown?: readonly TeamHandBreakdown[];
  readonly onNextHand: () => void;
}

function formatBreakdownRow(
  label: string,
  b: TeamHandBreakdown | undefined,
  score: number,
  bags: number,
) {
  if (!b) {
    return (
      <li className="hs-sp-score-row">
        <span className="hs-sp-score-pts">{label}</span>
        <span className="hs-sp-score-pts">
          {score} pts · {bags} bags
        </span>
      </li>
    );
  }
  const parts: string[] = [];
  if (b.contractBid > 0) {
    parts.push(
      b.set
        ? `Set (${b.contractTricks}/${b.contractBid}, ${b.contractPoints})`
        : `Contract ${b.contractTricks}/${b.contractBid} (+${b.contractPoints})`,
    );
  }
  if (b.nilBonus !== 0) {
    parts.push(b.nilBonus > 0 ? `Nil Made (+${b.nilBonus})` : `Nil Failed (${b.nilBonus})`);
  } else if (b.contractBid === 0) {
    parts.push('Double Nil (Split)');
  }
  if (b.bagsGained > 0) {
    parts.push(`+${b.bagsGained} bag${b.bagsGained === 1 ? '' : 's'}`);
  }
  if (b.bagPenalty !== 0) {
    parts.push(`Sandbag Penalty (${b.bagPenalty})`);
  }
  return (
    <li
      className={`hs-sp-score-row hs-sp-score-col ${b.totalDelta > 0 ? 'hs-sp-score-winner' : ''}`}
    >
      <div className="hs-sp-score-header">
        <span className="hs-sp-score-pts">{label}</span>
        <span className="hs-sp-score-pts">
          {b.totalDelta >= 0 ? `+${b.totalDelta}` : b.totalDelta} → {score} pts ({bags} bags)
        </span>
      </div>
      <span className="hs-sp-modal-subtitle">{parts.join(' · ') || 'No contract'}</span>
    </li>
  );
}

export function HandSummaryModal({
  open,
  handNumber,
  targetScore,
  viewerTeam,
  teamScores,
  teamBags,
  breakdown,
  onNextHand,
}: HandSummaryModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { active: open, onEscape: onNextHand });

  if (!open) {
    return null;
  }

  const ourB = breakdown?.find((b) => b.team === viewerTeam);
  const theirB = breakdown?.find((b) => b.team === 1 - viewerTeam);

  return (
    <div className="hs-sp-modal-backdrop">
      <div
        ref={ref}
        className="hs-sp-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Hand ${handNumber} summary`}
      >
        <h2 className="hs-sp-modal-title">Hand {handNumber} Complete</h2>
        <p className="hs-sp-modal-subtitle">First team to {targetScore} pts wins (no ties)</p>

        <ul className="hs-sp-score-list" aria-label="Hand scoring breakdown">
          {formatBreakdownRow('Us', ourB, teamScores[viewerTeam] ?? 0, teamBags[viewerTeam] ?? 0)}
          {formatBreakdownRow(
            'Them',
            theirB,
            teamScores[1 - viewerTeam] ?? 0,
            teamBags[1 - viewerTeam] ?? 0,
          )}
        </ul>

        <div className="hs-sp-modal-actions">
          <button type="button" className="hs-sp-btn-primary" onClick={onNextHand}>
            Next Hand
          </button>
        </div>
      </div>
    </div>
  );
}
