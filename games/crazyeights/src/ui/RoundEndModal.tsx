import { CharacterPortrait } from '@hearthside/card-table';
import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';
import type { CrazyEightsPublicSeat } from '../types';

export interface RoundEndModalProps {
  readonly open: boolean;
  readonly winnerSeat: number;
  readonly finishReason?: string;
  readonly seats: readonly CrazyEightsPublicSeat[];
  readonly viewerSeat: number;
  readonly isHost?: boolean;
  readonly isOnline?: boolean;
  readonly isHandSummary?: boolean;
  readonly handNumber?: number;
  readonly handPointsAwarded?: number;
  readonly targetScore?: number;
  readonly onNextHand?: () => void;
  readonly onPlayAgain: () => void;
  readonly onBackToPlay: () => void;
}

export function RoundEndModal({
  open,
  winnerSeat,
  finishReason,
  seats,
  viewerSeat,
  isHost = true,
  isOnline = false,
  isHandSummary = false,
  handNumber = 1,
  handPointsAwarded = 0,
  targetScore = 0,
  onNextHand,
  onPlayAgain,
  onBackToPlay,
}: RoundEndModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { active: open, onEscape: onBackToPlay });

  if (!open) {
    return null;
  }

  const winner = seats[winnerSeat];
  const viewerWon = winnerSeat === viewerSeat;
  const isMultiRound = targetScore > 0;
  const reasonLabel = isHandSummary
    ? `Hand ${handNumber} complete · +${handPointsAwarded} pts to ${winner?.displayName ?? 'winner'} (first to ${targetScore})`
    : finishReason === 'blocked_lowest_points'
      ? 'Lowest remaining points (deck blocked)'
      : isMultiRound
        ? `Reached ${targetScore} points across ${handNumber} hand${handNumber === 1 ? '' : 's'}`
        : 'First to empty their hand';

  return (
    <div className="hs-ce-modal-backdrop">
      <div
        ref={ref}
        className="hs-ce-modal hs-ce-round-end"
        role="dialog"
        aria-modal="true"
        aria-label={isHandSummary ? 'Hand summary' : 'Round complete'}
      >
        <h2 className="hs-ce-modal-title">
          {isHandSummary
            ? viewerWon
              ? `Hand ${handNumber}: You Won!`
              : `Hand ${handNumber}: ${winner?.displayName ?? 'Player'} Won!`
            : viewerWon
              ? 'You Won!'
              : `${winner?.displayName ?? 'Player'} Won!`}
        </h2>
        <p className="hs-ce-modal-subtitle">{reasonLabel}</p>

        <ul
          className="hs-ce-score-list"
          aria-label={isMultiRound ? 'Match scores' : 'Round scores'}
        >
          {seats.map((seat) => (
            <li
              key={seat.index}
              className={`hs-ce-score-row ${seat.index === winnerSeat ? 'hs-ce-score-winner' : ''}`}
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
                  expression: seat.index === winnerSeat ? 'celebrating' : 'shocked',
                }}
              />
              <span className="hs-ce-score-pts">
                {isMultiRound
                  ? `${seat.totalScore ?? 0} total pts`
                  : seat.index === winnerSeat
                    ? 'Winner · 0 pts'
                    : `${seat.score} pts`}
              </span>
            </li>
          ))}
        </ul>

        <div className="hs-ce-modal-actions">
          <button type="button" className="hs-ce-btn-secondary" onClick={onBackToPlay}>
            Back to Play
          </button>
          {isHandSummary && onNextHand ? (
            <button type="button" className="hs-ce-btn-primary" onClick={onNextHand}>
              Next Hand
            </button>
          ) : !isOnline || isHost ? (
            <button type="button" className="hs-ce-btn-primary" onClick={onPlayAgain}>
              {isOnline ? 'Rematch' : 'Play Again'}
            </button>
          ) : (
            <span className="hs-ce-modal-subtitle">Waiting for host to start rematch...</span>
          )}
        </div>
      </div>
    </div>
  );
}
