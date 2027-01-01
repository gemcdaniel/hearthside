import type { CardFaceStyleId } from '@hearthside/ui';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { PlayingCard } from './PlayingCard';
import {
  formatCardCode,
  formatCardLabel,
  type Card,
  type CardSize,
  type TapToConfirmMode,
} from './types';

export interface PlayerHandProps {
  readonly cards: readonly Card[];
  readonly playableIndices?: ReadonlySet<number>;
  readonly selectedIndices?: ReadonlySet<number>;
  readonly selectionMode?: 'single' | 'multi';
  readonly disabled?: boolean;
  readonly size?: CardSize;
  readonly faceStyle?: CardFaceStyleId;
  readonly tapToConfirmMode?: TapToConfirmMode;
  readonly confirmActionLabel?: string;
  readonly ariaLabel?: string;
  readonly onCardActivate?: (card: Card, index: number) => void;
  readonly className?: string;
}

function resolveTapToConfirm(mode: TapToConfirmMode): boolean {
  if (mode === 'on') {
    return true;
  }
  if (mode === 'off') {
    return false;
  }
  if (typeof window === 'undefined') {
    return false;
  }
  if (window.innerWidth > 0 && window.innerWidth < 640) {
    return true;
  }
  try {
    return Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  } catch {
    return false;
  }
}

export function PlayerHand({
  cards,
  playableIndices,
  selectedIndices,
  selectionMode = 'single',
  disabled = false,
  size = 'md',
  faceStyle,
  tapToConfirmMode = 'off',
  confirmActionLabel = 'Play',
  ariaLabel = 'Your hand',
  onCardActivate,
  className,
}: PlayerHandProps) {
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [pendingConfirmIndex, setPendingConfirmIndex] = useState<number | null>(null);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const safeFocusIndex = cards.length === 0 ? 0 : Math.min(focusedIndex, cards.length - 1);
  const useTwoStep =
    !disabled && selectedIndices === undefined && resolveTapToConfirm(tapToConfirmMode);

  useEffect(() => {
    setPendingConfirmIndex(null);
  }, [disabled, cards.length, useTwoStep]);

  function activateCard(card: Card, index: number, isPlayable: boolean) {
    if (disabled || !onCardActivate || !isPlayable) {
      return;
    }
    if (!useTwoStep) {
      onCardActivate(card, index);
      return;
    }
    if (pendingConfirmIndex === index) {
      setPendingConfirmIndex(null);
      onCardActivate(card, index);
      return;
    }
    setPendingConfirmIndex(index);
  }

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
      case 'Escape':
        if (pendingConfirmIndex !== null) {
          event.preventDefault();
          setPendingConfirmIndex(null);
        }
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (!disabled && cards[index] && onCardActivate) {
          const isPlayable = playableIndices ? playableIndices.has(index) : true;
          activateCard(cards[index], index, isPlayable);
        }
        break;
    }
  }

  const pendingCard =
    useTwoStep && pendingConfirmIndex !== null ? (cards[pendingConfirmIndex] ?? null) : null;
  const pendingIsPlayable =
    pendingConfirmIndex !== null && (!playableIndices || playableIndices.has(pendingConfirmIndex));

  const isMultiSelect = selectionMode === 'multi';
  const classes = ['hs-ct-hand', isMultiSelect ? 'hs-ct-hand-multiselect' : null, className]
    .filter(Boolean)
    .join(' ');
  const containerClasses = [
    'hs-ct-hand-container',
    isMultiSelect ? 'hs-ct-hand-container-multiselect' : null,
  ]
    .filter(Boolean)
    .join(' ');
  const mid = (cards.length - 1) / 2;

  return (
    <div className={containerClasses}>
      {pendingCard && pendingConfirmIndex !== null && pendingIsPlayable && onCardActivate ? (
        <div className="hs-ct-tap-confirm-bar">
          <button
            type="button"
            className="hs-ct-tap-confirm-btn"
            data-tap-confirm-btn="true"
            onClick={() => {
              const card = pendingCard;
              const idx = pendingConfirmIndex;
              setPendingConfirmIndex(null);
              onCardActivate(card, idx);
            }}
          >
            {confirmActionLabel} {formatCardLabel(pendingCard)}
          </button>
        </div>
      ) : null}
      <div
        className={classes}
        role="group"
        aria-label={ariaLabel}
        data-selection-mode={isMultiSelect ? 'multi' : undefined}
        style={{ '--hs-ct-hand-count': Math.max(1, cards.length) } as CSSProperties}
      >
        {cards.map((card, index) => {
          const isPlayable = playableIndices ? playableIndices.has(index) : true;
          const isSelected = selectedIndices
            ? selectedIndices.has(index)
            : useTwoStep && pendingConfirmIndex === index;
          const offsetFromCenter = index - mid;
          const fanAngle = isMultiSelect
            ? 0
            : Math.max(-10, Math.min(10, offsetFromCenter * (cards.length > 7 ? 1.4 : 2.1)));
          const fanDrop = isMultiSelect
            ? 0
            : Math.min(14, Math.abs(offsetFromCenter) * Math.abs(offsetFromCenter) * 0.45);
          const slotStyle = {
            '--hs-ct-fan-angle': `${fanAngle.toFixed(2)}deg`,
            '--hs-ct-fan-drop': `${fanDrop.toFixed(2)}px`,
            zIndex: isMultiSelect ? index + 1 : isSelected ? 50 : index + 1,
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
                        activateCard(card, index, isPlayable);
                      }
                    : undefined
                }
                onKeyDown={(event) => handleKeyDown(index, event)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
