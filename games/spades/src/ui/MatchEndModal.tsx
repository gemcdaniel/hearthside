import { CharacterPortrait } from '@hearthside/card-table';
import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';
import type { SpadesPublicSeat } from '../types';

export interface MatchEndModalProps {
  readonly open: boolean;
  readonly winnerTeam: number;
  readonly teamScores: readonly [number, number];
  readonly teamBags: readonly [number, number];
  readonly seats: readonly SpadesPublicSeat[];
  readonly viewerTeam: number;
  readonly isHost?: boolean;
  readonly isOnline?: boolean;
  readonly onPlayAgain: () => void;
  readonly onBackToPlay: () => void;
}

export function MatchEndModal({
  open,
  winnerTeam,
  teamScores,
  teamBags,
  seats,
  viewerTeam,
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

  const weWon = winnerTeam === viewerTeam;
  const ourScore = teamScores[viewerTeam] ?? 0;
  const theirScore = teamScores[1 - viewerTeam] ?? 0;
  const ourBags = teamBags[viewerTeam] ?? 0;
  const theirBags = teamBags[1 - viewerTeam] ?? 0;

  return (
    <div className="hs-sp-modal-backdrop">
      <div
        ref={ref}
        className="hs-sp-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Match complete"
      >
        <h2 className="hs-sp-modal-title">{weWon ? 'Your Team Won!' : 'Opponents Won!'}</h2>
        <p className="hs-sp-modal-subtitle">
          Us: {ourScore} pts ({ourBags} bags) · Them: {theirScore} pts ({theirBags} bags)
        </p>

        <ul className="hs-sp-score-list" aria-label="Final partnership standings">
          {seats.map((seat) => {
            const won = seat.team === winnerTeam;
            return (
              <li key={seat.index} className={`hs-sp-score-row ${won ? 'hs-sp-score-winner' : ''}`}>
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
                <span className="hs-sp-score-pts">
                  {seat.team === viewerTeam ? 'Us' : 'Them'} · {teamScores[seat.team] ?? 0} pts
                </span>
              </li>
            );
          })}
        </ul>

        <div className="hs-sp-modal-actions">
          <button type="button" className="hs-sp-btn-secondary" onClick={onBackToPlay}>
            Back to Play
          </button>
          {!isOnline || isHost ? (
            <button type="button" className="hs-sp-btn-primary" onClick={onPlayAgain}>
              {isOnline ? 'Rematch' : 'Play Again'}
            </button>
          ) : (
            <span className="hs-sp-modal-subtitle">Waiting for host to start rematch...</span>
          )}
        </div>
      </div>
    </div>
  );
}
