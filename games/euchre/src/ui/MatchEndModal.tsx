import { CharacterPortrait } from '@hearthside/card-table';
import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';
import type { EuchrePublicSeat } from '../types';

export interface MatchEndModalProps {
  readonly open: boolean;
  readonly winnerTeam: number;
  readonly teamScores: readonly [number, number];
  readonly seats: readonly EuchrePublicSeat[];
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

  return (
    <div className="hs-eu-modal-backdrop">
      <div
        ref={ref}
        className="hs-eu-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Match complete"
      >
        <h2 className="hs-eu-modal-title">{weWon ? 'Your Team Won!' : 'Opponents Won!'}</h2>
        <p className="hs-eu-modal-subtitle">
          Final Score — Us: {ourScore} pts · Them: {theirScore} pts
        </p>

        <ul className="hs-eu-score-list" aria-label="Final partnership standings">
          {seats.map((seat) => {
            const won = seat.team === winnerTeam;
            return (
              <li key={seat.index} className={`hs-eu-score-row ${won ? 'hs-eu-score-winner' : ''}`}>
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
                <span className="hs-eu-score-pts">
                  {seat.team === viewerTeam ? 'Us' : 'Them'} · {teamScores[seat.team] ?? 0} pts
                </span>
              </li>
            );
          })}
        </ul>

        <div className="hs-eu-modal-actions">
          <button type="button" className="hs-eu-btn-secondary" onClick={onBackToPlay}>
            Back to Play
          </button>
          {!isOnline || isHost ? (
            <button type="button" className="hs-eu-btn-primary" onClick={onPlayAgain}>
              {isOnline ? 'Rematch' : 'Play Again'}
            </button>
          ) : (
            <span className="hs-eu-modal-subtitle">Waiting for host to start rematch...</span>
          )}
        </div>
      </div>
    </div>
  );
}
