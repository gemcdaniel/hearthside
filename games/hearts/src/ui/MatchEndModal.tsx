import { CharacterPortrait } from '@hearthside/card-table';
import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';
import type { HeartsPublicSeat } from '../types';

export interface MatchEndModalProps {
  readonly open: boolean;
  readonly winnerSeats: readonly number[];
  readonly seats: readonly HeartsPublicSeat[];
  readonly viewerSeat: number;
  readonly isHost?: boolean;
  readonly isOnline?: boolean;
  readonly onPlayAgain: () => void;
  readonly onBackToPlay: () => void;
}

export function MatchEndModal({
  open,
  winnerSeats,
  seats,
  viewerSeat,
  isHost = true,
  isOnline = false,
  onPlayAgain,
  onBackToPlay,
}: MatchEndModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { active: open, onEscape: onBackToPlay });

  if (!open) {
    return null;
  }

  const winnerSet = new Set(winnerSeats);
  const viewerWon = winnerSet.has(viewerSeat);
  const isTie = winnerSeats.length > 1;
  const winnerNames = winnerSeats
    .map((idx) => (idx === viewerSeat ? 'You' : (seats[idx]?.displayName ?? 'Player')))
    .join(' & ');

  const title = isTie
    ? `Tie Game: ${winnerNames}!`
    : viewerWon
      ? 'You Won!'
      : `${winnerNames || 'Player'} Won!`;

  return (
    <div className="hs-ht-modal-backdrop">
      <div
        ref={ref}
        className="hs-ht-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Match complete"
      >
        <h2 className="hs-ht-modal-title">{title}</h2>
        <p className="hs-ht-modal-subtitle">
          {isTie ? 'Shared the lowest cumulative score!' : 'Lowest cumulative score wins'}
        </p>

        <ul className="hs-ht-score-list" aria-label="Final standings">
          {[...seats]
            .sort((a, b) => a.totalScore - b.totalScore || a.index - b.index)
            .map((seat) => {
              const isWinner = winnerSet.has(seat.index);
              return (
                <li
                  key={seat.index}
                  className={`hs-ht-score-row ${isWinner ? 'hs-ht-score-winner' : ''}`}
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
                      expression: isWinner ? 'celebrating' : 'shocked',
                    }}
                  />
                  <span className="hs-ht-score-pts">
                    {isWinner ? (isTie ? 'Tied for 1st · ' : 'Winner · ') : ''}
                    {seat.totalScore} pts
                  </span>
                </li>
              );
            })}
        </ul>

        <div className="hs-ht-modal-actions">
          <button type="button" className="hs-ht-btn-secondary" onClick={onBackToPlay}>
            Back to Play
          </button>
          {!isOnline || isHost ? (
            <button type="button" className="hs-ht-btn-primary" onClick={onPlayAgain}>
              {isOnline ? 'Rematch' : 'Play Again'}
            </button>
          ) : (
            <span className="hs-ht-modal-subtitle">Waiting for host to start rematch...</span>
          )}
        </div>
      </div>
    </div>
  );
}
