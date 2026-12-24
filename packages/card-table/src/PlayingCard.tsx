import type { CardBackId, CardFaceStyleId } from '@hearthside/ui';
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

function resolvePattern(explicit?: CardBackId): CardBackId {
  if (explicit) {
    return explicit;
  }
  if (typeof document !== 'undefined') {
    const val = document.documentElement.dataset.cardBack;
    if (
      val === 'botanical' ||
      val === 'geometric_quilt' ||
      val === 'midnight_star' ||
      val === 'holiday_seasonal'
    ) {
      return val;
    }
  }
  return 'botanical';
}

function CardBackSvg({ pattern }: { readonly pattern: CardBackId }) {
  return (
    <svg
      viewBox="0 0 64 90"
      className="hs-ct-card-back-svg"
      data-back-pattern={pattern}
      aria-hidden="true"
      focusable="false"
    >
      <rect x="4" y="4" width="56" height="82" rx="6" className="hs-ct-back-inner" />
      <rect x="8" y="8" width="48" height="74" rx="4" className="hs-ct-back-frame" />
      {pattern === 'geometric_quilt' ? (
        <g className="hs-ct-back-motif">
          <path d="M12 24L32 10 52 24 32 38z" />
          <path d="M12 45L32 31 52 45 32 59z" />
          <path d="M12 66L32 52 52 66 32 80z" />
          <path d="M32 10v70M12 45h40" strokeWidth="1.2" opacity="0.7" />
        </g>
      ) : pattern === 'midnight_star' ? (
        <g className="hs-ct-back-motif">
          <path d="M32 22l4 15 15 4-15 4-4 15-4-15-15-4 15-4z" />
          <circle cx="32" cy="41" r="4" />
          <circle cx="17" cy="18" r="2" />
          <circle cx="47" cy="18" r="2" />
          <circle cx="17" cy="72" r="2" />
          <circle cx="47" cy="72" r="2" />
          <path d="M17 18l15 4M47 18l-15 4" strokeWidth="1" opacity="0.55" />
        </g>
      ) : pattern === 'holiday_seasonal' ? (
        <g className="hs-ct-back-motif">
          <circle cx="32" cy="45" r="16" strokeWidth="1.6" />
          <path d="M32 21v48M16 45h32M21 34l22 22M43 34L21 56" strokeWidth="1.5" />
          <circle cx="32" cy="45" r="5" />
          <path d="M32 15l2.2 4.5-2.2 1.5-2.2-1.5zM32 75l2.2-4.5-2.2-1.5-2.2 1.5z" />
        </g>
      ) : (
        <g className="hs-ct-back-motif">
          <path d="M32 18L44 45 32 72 20 45z" />
          <circle cx="32" cy="45" r="7" />
          <circle cx="32" cy="24" r="2.2" />
          <circle cx="32" cy="66" r="2.2" />
          <circle cx="19" cy="45" r="2.2" />
          <circle cx="45" cy="45" r="2.2" />
        </g>
      )}
    </svg>
  );
}

export interface CardBackProps {
  readonly size?: CardSize;
  readonly pattern?: CardBackId;
  readonly className?: string;
  readonly label?: string;
}

export function CardBack({ size = 'md', pattern, className, label }: CardBackProps) {
  const activePattern = resolvePattern(pattern);
  const classes = ['hs-ct-card', 'hs-ct-card-back', `hs-ct-card-${size}`, className]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      className={classes}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-card-back={activePattern}
    >
      <CardBackSvg pattern={activePattern} />
    </div>
  );
}

export interface PlayingCardProps {
  readonly card: Card;
  readonly faceDown?: boolean;
  readonly backPattern?: CardBackId;
  readonly faceStyle?: CardFaceStyleId;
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
  backPattern,
  faceStyle,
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
  const activePattern = resolvePattern(backPattern);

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
    <CardBackSvg pattern={activePattern} />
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
        data-card-back={faceDown ? activePattern : undefined}
        data-card-face={!faceDown && faceStyle ? faceStyle : undefined}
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
      data-card-back={faceDown ? activePattern : undefined}
      data-card-face={!faceDown && faceStyle ? faceStyle : undefined}
      data-playable={playable && !disabled ? 'true' : undefined}
      data-selected={selected ? 'true' : undefined}
    >
      {content}
    </div>
  );
}
