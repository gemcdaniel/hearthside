import { CharacterPortrait } from '@hearthside/card-table';
import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';
import type { GoFishPublicSeat } from '../types';

export interface RoundEndModalProps {
  readonly open: boolean;
  readonly winnerSeats: readonly number[];
  readonly seats: readonly GoFishPublicSeat[];
  readonly viewerSeat: number;
  readonly isHost?: boolean;
  readonly isOnline?: boolean;
  readonly onPlayAgain: () => void;
  readonly onBackToPlay: () => void;
}

export function RoundEndModal({
  open,
  winnerSeats,
  seats,
  viewerSeat,
  isHost = true,
  isOnline = false,
  onPlayAgain,
  onBackToPlay,
}: RoundEndModalProps) {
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
    <div className="hs-gf-modal-backdrop">
      <div
        ref={ref}
        className="hs-gf-modal hs-gf-round-end"
        role="dialog"
        aria-modal="true"
        aria-label="Game complete"
      >
        <h2 className="hs-gf-modal-title">{title}</h2>
        <p className="hs-gf-modal-subtitle">
          {isTie ? 'Shared the highest book count!' : 'Most completed 4-of-a-kind books'}
        </p>

        <ul className="hs-gf-score-list" aria-label="Final books">
          {[...seats]
            .sort((a, b) => b.books.length - a.books.length || a.index - b.index)
            .map((seat) => {
              const isWinner = winnerSet.has(seat.index);
              const bookCount = seat.books.length;
              return (
                <li
                  key={seat.index}
                  className={`hs-gf-score-row ${isWinner ? 'hs-gf-score-winner' : ''}`}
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
                  <span className="hs-gf-score-pts">
                    {isWinner ? (isTie ? 'Tied for 1st · ' : 'Winner · ') : ''}
                    {bookCount === 1 ? '1 book' : `${bookCount} books`}
                  </span>
                </li>
              );
            })}
        </ul>

        <div className="hs-gf-modal-actions">
          <button type="button" className="hs-gf-btn-secondary" onClick={onBackToPlay}>
            Back to Play
          </button>
          {!isOnline || isHost ? (
            <button type="button" className="hs-gf-btn-primary" onClick={onPlayAgain}>
              {isOnline ? 'Rematch' : 'Play Again'}
            </button>
          ) : (
            <span className="hs-gf-modal-subtitle">Waiting for host to start rematch...</span>
          )}
        </div>
      </div>
    </div>
  );
}
