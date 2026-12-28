import type { CardFaceStyleId } from '@hearthside/ui';
import { useState } from 'react';
import { PlayingCard } from './PlayingCard';
import { formatCardCode, formatCardLabel, type Card } from './types';

export interface FannedDiscardPileProps {
  readonly cards: readonly Card[];
  readonly canPickup: boolean;
  readonly faceStyle?: CardFaceStyleId;
  readonly onPickupFromIndex?: (index: number) => void;
  readonly className?: string;
}

export function FannedDiscardPile({
  cards,
  canPickup,
  faceStyle,
  onPickupFromIndex,
  className,
}: FannedDiscardPileProps) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const classes = ['hs-ct-fanned-discard', className].filter(Boolean).join(' ');

  if (cards.length === 0) {
    return (
      <div className={classes} role="region" aria-label="Discard pile (empty)">
        <span className="hs-ct-fanned-empty">Empty</span>
      </div>
    );
  }

  return (
    <div
      className={classes}
      role="region"
      aria-label={`Fanned discard pile, ${cards.length} card${cards.length === 1 ? '' : 's'}`}
      data-testid="fanned-discard-pile"
      onMouseLeave={() => setHoverIndex(null)}
    >
      <div className="hs-ct-fanned-track">
        {cards.map((card, index) => {
          const isTop = index === cards.length - 1;
          const willTakeCount = cards.length - index;
          const isHighlighted = canPickup && hoverIndex !== null && index >= hoverIndex;
          const isAnchor = canPickup && hoverIndex === index;
          const label = isTop
            ? `Pick up top discard ${formatCardLabel(card)}`
            : `Pick up ${formatCardLabel(card)} and ${willTakeCount - 1} card${willTakeCount - 1 === 1 ? '' : 's'} above it (must meld ${formatCardLabel(card)})`;

          return (
            <button
              key={`${formatCardCode(card)}-${index}`}
              type="button"
              className="hs-ct-fanned-slot"
              data-pickup-highlight={isHighlighted ? 'true' : undefined}
              data-pickup-anchor={isAnchor ? 'true' : undefined}
              data-discard-index={index}
              disabled={!canPickup}
              aria-label={label}
              onMouseEnter={() => canPickup && setHoverIndex(index)}
              onFocus={() => canPickup && setHoverIndex(index)}
              onBlur={() => setHoverIndex(null)}
              onClick={() => {
                if (canPickup && onPickupFromIndex) {
                  onPickupFromIndex(index);
                }
              }}
            >
              <PlayingCard
                card={card}
                size="sm"
                faceStyle={faceStyle}
                playable={isHighlighted}
                selected={isAnchor}
              />
            </button>
          );
        })}
      </div>
      <span
        className="hs-ct-fanned-hint"
        data-visible={canPickup && hoverIndex !== null ? 'true' : 'false'}
        aria-live="polite"
      >
        {canPickup && hoverIndex !== null
          ? `Take ${cards.length - hoverIndex} card${cards.length - hoverIndex === 1 ? '' : 's'}${
              hoverIndex < cards.length - 1
                ? ` · must meld ${formatCardCode(cards[hoverIndex]!)}`
                : ''
            }`
          : '\u00A0'}
      </span>
    </div>
  );
}
