import { PlayingCard } from '@hearthside/card-table';
import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';
import { codeToCard, formatOutcomeLabel, type GinRummyPublicSeat, type HandResult } from '../types';

export interface HandSummaryModalProps {
  readonly open: boolean;
  readonly handNumber: number;
  readonly targetScore: number;
  readonly viewerSeat: number;
  readonly scores: readonly [number, number];
  readonly seats: readonly GinRummyPublicSeat[];
  readonly result?: HandResult;
  readonly onNextHand: () => void;
}

export function HandSummaryModal({
  open,
  handNumber,
  targetScore,
  viewerSeat,
  scores,
  seats,
  result,
  onNextHand,
}: HandSummaryModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { active: open, onEscape: onNextHand });

  if (!open) {
    return null;
  }

  const oppSeat = 1 - viewerSeat;
  const myName = seats[viewerSeat]?.displayName ?? 'You';
  const oppName = seats[oppSeat]?.displayName ?? 'Opponent';
  const outcomeTitle = result ? formatOutcomeLabel(result.outcome) : `Hand ${handNumber} Complete`;
  const scorerName =
    result && result.outcome !== 'wall_draw'
      ? (seats[result.scoringSeat]?.displayName ?? 'Player')
      : null;

  return (
    <div className="hs-gr-modal-backdrop">
      <div
        ref={ref}
        className="hs-gr-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Hand ${handNumber} summary`}
      >
        <h2 className="hs-gr-modal-title">
          Hand {handNumber}: {outcomeTitle}
        </h2>
        <p className="hs-gr-modal-subtitle">
          {scorerName && result
            ? `${scorerName} scores +${result.pointsAwarded} pts · First to ${targetScore}`
            : `No points awarded · First to ${targetScore}`}
        </p>

        {result && result.outcome !== 'wall_draw' ? (
          <div className="hs-gr-summary-hands">
            <div className="hs-gr-summary-section">
              <div className="hs-gr-score-header">
                <span className="hs-gr-score-pts">
                  {seats[result.knockerSeat]?.displayName ?? 'Knocker'} (Knocker)
                </span>
                <span className="hs-gr-score-pts">{result.knockerDWPoints} deadwood</span>
              </div>
              {(result.knockerMelds ?? []).length > 0 ? (
                <div className="hs-gr-mini-row" aria-label="Knocker melds">
                  {(result.knockerMelds ?? []).map((meld, mi) => (
                    <span key={mi} className="hs-gr-meld-group">
                      {meld.map((code) => (
                        <PlayingCard key={code} card={codeToCard(code)} size="sm" />
                      ))}
                    </span>
                  ))}
                </div>
              ) : null}
              {(result.knockerDeadwood ?? []).length > 0 ? (
                <div className="hs-gr-mini-row" aria-label="Knocker deadwood">
                  {(result.knockerDeadwood ?? []).map((code) => (
                    <PlayingCard key={code} card={codeToCard(code)} size="sm" />
                  ))}
                </div>
              ) : null}
            </div>

            <div className="hs-gr-summary-section">
              <div className="hs-gr-score-header">
                <span className="hs-gr-score-pts">
                  {seats[1 - result.knockerSeat]?.displayName ?? 'Defender'} (Defender)
                </span>
                <span className="hs-gr-score-pts">{result.defenderDWPoints} deadwood</span>
              </div>
              {(result.defenderMelds ?? []).length > 0 ? (
                <div className="hs-gr-mini-row" aria-label="Defender melds">
                  {(result.defenderMelds ?? []).map((meld, mi) => (
                    <span key={mi} className="hs-gr-meld-group">
                      {meld.map((code) => (
                        <PlayingCard key={code} card={codeToCard(code)} size="sm" />
                      ))}
                    </span>
                  ))}
                </div>
              ) : null}
              {result.laidOff && result.laidOff.length > 0 ? (
                <p className="hs-gr-modal-subtitle">Laid off: {result.laidOff.join(', ')}</p>
              ) : null}
              {(result.defenderDeadwood ?? []).length > 0 ? (
                <div className="hs-gr-mini-row" aria-label="Defender deadwood">
                  {(result.defenderDeadwood ?? []).map((code) => (
                    <PlayingCard key={code} card={codeToCard(code)} size="sm" />
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        <ul className="hs-gr-score-list" aria-label="Cumulative match scores">
          <li className="hs-gr-score-row">
            <span className="hs-gr-score-pts">{myName}</span>
            <span className="hs-gr-score-pts">{scores[viewerSeat] ?? 0} pts</span>
          </li>
          <li className="hs-gr-score-row">
            <span className="hs-gr-score-pts">{oppName}</span>
            <span className="hs-gr-score-pts">{scores[oppSeat] ?? 0} pts</span>
          </li>
        </ul>

        <div className="hs-gr-modal-actions">
          <button
            type="button"
            className="hs-gr-btn-primary"
            data-testid="ginrummy-next-hand-btn"
            onClick={onNextHand}
          >
            Deal Hand {handNumber + 1}
          </button>
        </div>
      </div>
    </div>
  );
}
