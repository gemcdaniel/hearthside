import { CharacterPortrait } from '@hearthside/card-table';
import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';
import type { GinRummyPublicSeat } from '../types';

export interface MatchEndModalProps {
  readonly open: boolean;
  readonly winnerSeat: number;
  readonly scores: readonly [number, number];
  readonly seats: readonly GinRummyPublicSeat[];
  readonly viewerSeat: number;
  readonly isHost?: boolean;
  readonly isOnline?: boolean;
  readonly onPlayAgain: () => void;
  readonly onBackToPlay: () => void;
}

export function MatchEndModal({
  open,
  winnerSeat,
  scores,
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

  const iWon = winnerSeat === viewerSeat;
  const oppSeat = 1 - viewerSeat;
  const myScore = scores[viewerSeat] ?? 0;
  const oppScore = scores[oppSeat] ?? 0;

  return (
    <div className="hs-gr-modal-backdrop">
      <div
        ref={ref}
        className="hs-gr-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Match complete"
      >
        <h2 className="hs-gr-modal-title">{iWon ? 'You Won!' : 'Opponent Won!'}</h2>
        <p className="hs-gr-modal-subtitle">
          Final Score: {myScore} – {oppScore}
        </p>

        <ul className="hs-gr-score-list" aria-label="Final standings">
          {seats.map((seat) => {
            const won = seat.index === winnerSeat;
            return (
              <li key={seat.index} className={`hs-gr-score-row ${won ? 'hs-gr-score-winner' : ''}`}>
                <CharacterPortrait
                  size="sm"
                  seat={{
                    seatIndex: seat.index,
                    kind: seat.kind,
                    displayName: seat.displayName,
                    characterId: seat.characterId,
                    difficulty: seat.difficulty,
                    cardCount: seat.handCount,
                    expression: won ? 'celebrating' : 'shocked',
                  }}
                />
                <span className="hs-gr-score-pts">{scores[seat.index] ?? 0} pts</span>
              </li>
            );
          })}
        </ul>

        <div className="hs-gr-modal-actions">
          <button type="button" className="hs-gr-btn-secondary" onClick={onBackToPlay}>
            Back to Play
          </button>
          {!isOnline || isHost ? (
            <button type="button" className="hs-gr-btn-primary" onClick={onPlayAgain}>
              {isOnline ? 'Rematch' : 'Play Again'}
            </button>
          ) : (
            <span className="hs-gr-modal-subtitle">Waiting for host to start rematch...</span>
          )}
        </div>
      </div>
    </div>
  );
}
