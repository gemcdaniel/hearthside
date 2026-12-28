import type { CardFaceStyleId } from '@hearthside/ui';
import { useEffect, useState } from 'react';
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
  useEffect(() => {
    setHoverIndex(null);
  }, [cards.length, canPickup]);

  const safeHoverIndex =
    hoverIndex !== null && hoverIndex >= 0 && hoverIndex < cards.length ? hoverIndex : null;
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
          const isHighlighted = canPickup && safeHoverIndex !== null && index >= safeHoverIndex;
          const isAnchor = canPickup && safeHoverIndex === index;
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
                setHoverIndex(null);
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
        data-visible={canPickup && safeHoverIndex !== null ? 'true' : 'false'}
        aria-live="polite"
      >
        {canPickup && safeHoverIndex !== null
          ? `Take ${cards.length - safeHoverIndex} card${cards.length - safeHoverIndex === 1 ? '' : 's'}${
              safeHoverIndex < cards.length - 1
                ? ` · must meld ${formatCardCode(cards[safeHoverIndex]!)}`
                : ''
            }`
          : '\u00A0'}
      </span>
    </div>
  );
}
