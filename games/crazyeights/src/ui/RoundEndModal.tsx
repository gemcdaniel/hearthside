import { CharacterPortrait } from '@hearthside/card-table';
import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';
import type { CrazyEightsPublicSeat } from '../types';

export interface RoundEndModalProps {
  readonly open: boolean;
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly totalScores?: readonly number[];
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
  winnerSeats,
  totalScores,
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

  const effectiveWinners =
    winnerSeats && winnerSeats.length > 0 ? winnerSeats : winnerSeat >= 0 ? [winnerSeat] : [];
  const winnerSet = new Set(effectiveWinners);
  const isTie = effectiveWinners.length > 1;
  const winner = winnerSeat >= 0 ? seats[winnerSeat] : undefined;
  const viewerWon = winnerSet.has(viewerSeat);
  const winnerNames = effectiveWinners
    .map((idx) => (idx === viewerSeat ? 'You' : (seats[idx]?.displayName ?? 'Player')))
    .join(' & ');
  const isMultiRound = targetScore > 0;
  const reasonLabel = isHandSummary
    ? isTie
      ? `Hand ${handNumber} tied · 0 pts awarded (first to ${targetScore})`
      : `Hand ${handNumber} complete · +${handPointsAwarded} pts to ${winner?.displayName ?? 'winner'} (first to ${targetScore})`
    : finishReason === 'blocked_tie'
      ? 'Tied for lowest remaining points (deck blocked)'
      : finishReason === 'blocked_lowest_points'
        ? 'Lowest remaining points (deck blocked)'
        : isMultiRound
          ? `Reached ${targetScore} points across ${handNumber} hand${handNumber === 1 ? '' : 's'}`
          : 'First to empty their hand';

  const title = isTie
    ? isHandSummary
      ? `Hand ${handNumber}: Tie!`
      : `Tie Game: ${winnerNames}!`
    : isHandSummary
      ? viewerWon
        ? `Hand ${handNumber}: You Won!`
        : `Hand ${handNumber}: ${winner?.displayName ?? 'Player'} Won!`
      : viewerWon
        ? 'You Won!'
        : `${winner?.displayName ?? 'Player'} Won!`;

  return (
    <div className="hs-ce-modal-backdrop">
      <div
        ref={ref}
        className="hs-ce-modal hs-ce-round-end"
        role="dialog"
        aria-modal="true"
        aria-label={isHandSummary ? 'Hand summary' : 'Round complete'}
      >
        <h2 className="hs-ce-modal-title">{title}</h2>
        <p className="hs-ce-modal-subtitle">{reasonLabel}</p>

        <ul
          className="hs-ce-score-list"
          aria-label={isMultiRound ? 'Match scores' : 'Round scores'}
        >
          {seats.map((seat) => {
            const isSeatWinner = winnerSet.has(seat.index);
            const total = seat.totalScore ?? totalScores?.[seat.index] ?? 0;
            return (
              <li
                key={seat.index}
                className={`hs-ce-score-row ${isSeatWinner ? 'hs-ce-score-winner' : ''}`}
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
                    expression: isSeatWinner ? 'celebrating' : 'shocked',
                  }}
                />
                <span className="hs-ce-score-pts">
                  {isMultiRound
                    ? `${!isHandSummary && isSeatWinner ? `${isTie ? 'Tied for 1st' : 'Winner'} · ` : ''}${total} total pts`
                    : isSeatWinner
                      ? `${isTie ? 'Tied for 1st' : 'Winner'} · ${seat.score} pts`
                      : `${seat.score} pts`}
                </span>
              </li>
            );
          })}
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
