import type { KeyboardEvent, Ref } from 'react';
import {
  formatCardCode,
  formatCardLabel,
  isRedSuit,
  RANK_LABELS,
  type Card,
  type CardSize,
  type Suit,
} from './types';

function SuitGlyph({ suit, className }: { readonly suit: Suit; readonly className?: string }) {
  switch (suit) {
    case 'H':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M12 21.1C11.4 20.6 3.5 14.3 3.5 8.5 3.5 5.4 5.9 3 8.8 3c1.6 0 2.7.8 3.2 1.7C12.5 3.8 13.6 3 15.2 3c2.9 0 5.3 2.4 5.3 5.5 0 5.8-7.9 12.1-8.5 12.6z"
          />
        </svg>
      );
    case 'D':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
          <path fill="currentColor" d="M12 2.2L20.5 12 12 21.8 3.5 12z" />
        </svg>
      );
    case 'C':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M12 2.6a4.1 4.1 0 0 1 3.7 5.8 4.2 4.2 0 1 1-1.9 7.2c.2 1.9.8 3.5 2 5.4H8.2c1.2-1.9 1.8-3.5 2-5.4a4.2 4.2 0 1 1-1.9-7.2A4.1 4.1 0 0 1 12 2.6z"
          />
        </svg>
      );
    case 'S':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M12 2.2C10.9 3.6 4 9.1 4 13.7A4.2 4.2 0 0 0 10.6 17c-.2 1.5-.9 3-2.2 4.6h7.2c-1.3-1.6-2-3.1-2.2-4.6A4.2 4.2 0 0 0 20 13.7c0-4.6-6.9-10.1-8-11.5z"
          />
        </svg>
      );
  }
}

export interface CardBackProps {
  readonly size?: CardSize;
  readonly className?: string;
  readonly label?: string;
}

export function CardBack({ size = 'md', className, label }: CardBackProps) {
  const classes = ['hs-ct-card', 'hs-ct-card-back', `hs-ct-card-${size}`, className]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      className={classes}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <svg viewBox="0 0 64 90" className="hs-ct-card-back-svg" aria-hidden="true" focusable="false">
        <rect x="4" y="4" width="56" height="82" rx="6" className="hs-ct-back-inner" />
        <rect x="8" y="8" width="48" height="74" rx="4" className="hs-ct-back-frame" />
        <g className="hs-ct-back-motif">
          <path d="M32 18L44 45 32 72 20 45z" />
          <circle cx="32" cy="45" r="7" />
          <circle cx="32" cy="24" r="2.2" />
          <circle cx="32" cy="66" r="2.2" />
          <circle cx="19" cy="45" r="2.2" />
          <circle cx="45" cy="45" r="2.2" />
        </g>
      </svg>
    </div>
  );
}

export interface PlayingCardProps {
  readonly card: Card;
  readonly faceDown?: boolean;
  readonly playable?: boolean;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly size?: CardSize;
  readonly className?: string;
  readonly onClick?: () => void;
  readonly onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  readonly tabIndex?: number;
  readonly buttonRef?: Ref<HTMLButtonElement>;
  readonly ariaLabel?: string;
}

export function PlayingCard({
  card,
  faceDown = false,
  playable = false,
  selected = false,
  disabled = false,
  size = 'md',
  className,
  onClick,
  onKeyDown,
  tabIndex,
  buttonRef,
  ariaLabel,
}: PlayingCardProps) {
  const isInteractive = Boolean(onClick);
  const red = isRedSuit(card.suit);
  const rankLabel = RANK_LABELS[card.rank];
  const cardCode = formatCardCode(card);

  const stateParts: string[] = [];
  if (selected) stateParts.push('selected');
  if (playable && !disabled) stateParts.push('playable');
  if (disabled) stateParts.push('disabled');

  const computedLabel =
    ariaLabel ??
    (faceDown
      ? 'Face-down card'
      : stateParts.length > 0
        ? `${formatCardLabel(card)}, ${stateParts.join(', ')}`
        : formatCardLabel(card));

  const classes = [
    'hs-ct-card',
    `hs-ct-card-${size}`,
    faceDown ? 'hs-ct-card-back' : 'hs-ct-card-face',
    !faceDown && (red ? 'hs-ct-suit-red' : 'hs-ct-suit-black'),
    playable && !disabled && 'hs-ct-card-playable',
    selected && 'hs-ct-card-selected',
    disabled && 'hs-ct-card-disabled',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const content = faceDown ? (
    <svg viewBox="0 0 64 90" className="hs-ct-card-back-svg" aria-hidden="true" focusable="false">
      <rect x="4" y="4" width="56" height="82" rx="6" className="hs-ct-back-inner" />
      <rect x="8" y="8" width="48" height="74" rx="4" className="hs-ct-back-frame" />
      <g className="hs-ct-back-motif">
        <path d="M32 18L44 45 32 72 20 45z" />
        <circle cx="32" cy="45" r="7" />
        <circle cx="32" cy="24" r="2.2" />
        <circle cx="32" cy="66" r="2.2" />
        <circle cx="19" cy="45" r="2.2" />
        <circle cx="45" cy="45" r="2.2" />
      </g>
    </svg>
  ) : (
    <>
      <span className="hs-ct-card-corner hs-ct-card-corner-top" aria-hidden="true">
        <span className="hs-ct-card-rank" data-rank={rankLabel} />
        <SuitGlyph suit={card.suit} className="hs-ct-card-suit-sm" />
      </span>
      <span className="hs-ct-card-center" aria-hidden="true">
        {card.rank >= 11 && card.rank <= 13 ? (
          <span className="hs-ct-card-face-glyph">
            <span className="hs-ct-card-face-letter" data-rank={rankLabel} />
            <SuitGlyph suit={card.suit} className="hs-ct-card-suit-lg" />
          </span>
        ) : (
          <SuitGlyph suit={card.suit} className="hs-ct-card-suit-lg" />
        )}
      </span>
      <span className="hs-ct-card-corner hs-ct-card-corner-bottom" aria-hidden="true">
        <span className="hs-ct-card-rank" data-rank={rankLabel} />
        <SuitGlyph suit={card.suit} className="hs-ct-card-suit-sm" />
      </span>
    </>
  );

  if (isInteractive) {
    return (
      <button
        ref={buttonRef}
        type="button"
        className={classes}
        disabled={disabled}
        aria-label={computedLabel}
        aria-pressed={selected}
        data-card={faceDown ? 'back' : cardCode}
        data-playable={playable && !disabled ? 'true' : undefined}
        data-selected={selected ? 'true' : undefined}
        tabIndex={tabIndex}
        onClick={onClick}
        onKeyDown={onKeyDown}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className={classes}
      role="img"
      aria-label={computedLabel}
      data-card={faceDown ? 'back' : cardCode}
      data-playable={playable && !disabled ? 'true' : undefined}
      data-selected={selected ? 'true' : undefined}
    >
      {content}
    </div>
  );
}
