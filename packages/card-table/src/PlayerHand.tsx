import type { CardFaceStyleId } from '@hearthside/ui';
import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { PlayingCard } from './PlayingCard';
import { formatCardCode, type Card, type CardSize } from './types';

export interface PlayerHandProps {
  readonly cards: readonly Card[];
  readonly playableIndices?: ReadonlySet<number>;
  readonly selectedIndices?: ReadonlySet<number>;
  readonly disabled?: boolean;
  readonly size?: CardSize;
  readonly faceStyle?: CardFaceStyleId;
  readonly ariaLabel?: string;
  readonly onCardActivate?: (card: Card, index: number) => void;
  readonly className?: string;
}

export function PlayerHand({
  cards,
  playableIndices,
  selectedIndices,
  disabled = false,
  size = 'md',
  faceStyle,
  ariaLabel = 'Your hand',
  onCardActivate,
  className,
}: PlayerHandProps) {
  const [focusedIndex, setFocusedIndex] = useState(0);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const safeFocusIndex = cards.length === 0 ? 0 : Math.min(focusedIndex, cards.length - 1);

  function moveFocus(nextIndex: number) {
    if (cards.length === 0) {
      return;
    }
    const clamped = Math.max(0, Math.min(cards.length - 1, nextIndex));
    setFocusedIndex(clamped);
    buttonRefs.current[clamped]?.focus();
  }

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLButtonElement>) {
    switch (event.key) {
      case 'ArrowRight':
        event.preventDefault();
        moveFocus(index + 1);
        break;
      case 'ArrowLeft':
        event.preventDefault();
        moveFocus(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        moveFocus(0);
        break;
      case 'End':
        event.preventDefault();
        moveFocus(cards.length - 1);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (!disabled && cards[index] && onCardActivate) {
          onCardActivate(cards[index], index);
        }
        break;
    }
  }

  const classes = ['hs-ct-hand', className].filter(Boolean).join(' ');
  const mid = (cards.length - 1) / 2;

  return (
    <div
      className={classes}
      role="group"
      aria-label={ariaLabel}
      style={{ '--hs-ct-hand-count': Math.max(1, cards.length) } as CSSProperties}
    >
      {cards.map((card, index) => {
        const isPlayable = playableIndices ? playableIndices.has(index) : true;
        const isSelected = selectedIndices ? selectedIndices.has(index) : false;
        const offsetFromCenter = index - mid;
        const fanAngle = Math.max(
          -10,
          Math.min(10, offsetFromCenter * (cards.length > 7 ? 1.4 : 2.1)),
        );
        const fanDrop = Math.min(
          14,
          Math.abs(offsetFromCenter) * Math.abs(offsetFromCenter) * 0.45,
        );
        const slotStyle = {
          '--hs-ct-fan-angle': `${fanAngle.toFixed(2)}deg`,
          '--hs-ct-fan-drop': `${fanDrop.toFixed(2)}px`,
          zIndex: isSelected ? 50 : index + 1,
        } as CSSProperties;

        return (
          <div
            key={`${formatCardCode(card)}-${index}`}
            className="hs-ct-hand-slot"
            style={slotStyle}
          >
            <PlayingCard
              card={card}
              faceStyle={faceStyle}
              playable={isPlayable}
              selected={isSelected}
              disabled={disabled}
              size={size}
              tabIndex={index === safeFocusIndex ? 0 : -1}
              buttonRef={(el) => {
                buttonRefs.current[index] = el;
              }}
              onClick={
                onCardActivate
                  ? () => {
                      setFocusedIndex(index);
                      onCardActivate(card, index);
                    }
                  : undefined
              }
              onKeyDown={(event) => handleKeyDown(index, event)}
            />
          </div>
        );
      })}
    </div>
  );
}
