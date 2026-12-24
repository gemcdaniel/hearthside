import type { CSSProperties } from 'react';
import { CardBack, PlayingCard } from '../PlayingCard';
import type { CardFlightItem } from './types';

export interface CardFlightLayerProps {
  readonly flights: readonly CardFlightItem[];
  readonly isShuffling?: boolean;
  readonly className?: string;
}

/**
 * Pure GPU-accelerated (`transform` / `opacity`) choreography overlay anchored
 * above the tabletop. Strictly decorative (`aria-hidden`, `pointer-events: none`).
 */
export function CardFlightLayer({ flights, isShuffling = false, className }: CardFlightLayerProps) {
  if (flights.length === 0 && !isShuffling) {
    return null;
  }
  const classes = ['hs-ct-flight-layer', className].filter(Boolean).join(' ');

  return (
    <div className={classes} aria-hidden="true" data-shuffling={isShuffling ? 'true' : undefined}>
      {isShuffling ? (
        <div className="hs-ct-shuffle-pulse">
          <CardBack size="sm" />
        </div>
      ) : null}
      {flights.map((flight) => {
        const style = {
          '--hs-flight-from-x': `${flight.fromX}px`,
          '--hs-flight-from-y': `${flight.fromY}px`,
          '--hs-flight-to-x': `${flight.toX}px`,
          '--hs-flight-to-y': `${flight.toY}px`,
          '--hs-flight-rot': `${flight.rotationDeg}deg`,
          '--hs-flight-dur': `${flight.durationMs}ms`,
          '--hs-flight-delay': `${flight.delayMs}ms`,
        } as CSSProperties;

        return (
          <div
            key={flight.id}
            className={`hs-ct-flight-card hs-ct-flight-${flight.kind}`}
            style={style}
            data-flight-kind={flight.kind}
          >
            {flight.faceUp && flight.card ? (
              <PlayingCard card={flight.card} size="sm" />
            ) : (
              <CardBack size="sm" pattern={flight.cardBack} />
            )}
          </div>
        );
      })}
    </div>
  );
}
