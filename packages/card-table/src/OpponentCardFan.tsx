import type { CardBackId } from '@hearthside/ui';
import type { CSSProperties } from 'react';
import { CardBack } from './PlayingCard';

export interface OpponentCardFanProps {
  readonly count: number;
  readonly orientation: 'north' | 'west' | 'east';
  readonly cardBack?: CardBackId;
  readonly className?: string;
}

const MAX_VISIBLE_CARDS = 7;

/**
 * Compact overlapping fan of face-down cards reflecting only an opponent's public
 * `handCount`. Strictly never receives or renders private card faces.
 */
export function OpponentCardFan({ count, orientation, cardBack, className }: OpponentCardFanProps) {
  const safeCount = Math.max(0, Math.floor(count));
  const visible = Math.min(safeCount, MAX_VISIBLE_CARDS);
  const mid = (visible - 1) / 2;
  const classes = ['hs-ct-opp-fan', `hs-ct-opp-fan-${orientation}`, className]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      role="img"
      data-hand-count={safeCount}
      data-orientation={orientation}
      aria-label={`${safeCount} face-down ${safeCount === 1 ? 'card' : 'cards'}`}
    >
      {visible > 0 ? (
        <div className="hs-ct-opp-fan-cards" aria-hidden="true">
          {Array.from({ length: visible }, (_, idx) => {
            const offset = idx - mid;
            const spreadDeg = orientation === 'north' ? 5.5 : 4.2;
            const angle = offset * spreadDeg;
            const drop = Math.abs(offset) * (orientation === 'north' ? 1.4 : 0.8);
            const style = {
              '--hs-ct-opp-angle': `${angle.toFixed(1)}deg`,
              '--hs-ct-opp-drop': `${drop.toFixed(1)}px`,
              zIndex: idx + 1,
            } as CSSProperties;
            return (
              <span key={idx} className="hs-ct-opp-fan-slot" style={style}>
                <CardBack size="sm" pattern={cardBack} className="hs-ct-opp-mini-card" />
              </span>
            );
          })}
        </div>
      ) : null}
      {safeCount > 0 ? (
        <span className="hs-ct-opp-fan-count" aria-hidden="true">
          {safeCount}
        </span>
      ) : null}
    </div>
  );
}
