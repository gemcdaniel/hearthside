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

function CourtCardSvg({ rank, suit }: { readonly rank: 11 | 12 | 13; readonly suit: Suit }) {
  const suitPath =
    suit === 'H'
      ? 'M0 4.2C-.4 3.9-3.8 1.2-3.8-1.3c0-1.3 1-2.3 2.2-2.3.7 0 1.2.4 1.6.9.4-.5.9-.9 1.6-.9 1.2 0 2.2 1 2.2 2.3C3.8 1.2.4 3.9 0 4.2z'
      : suit === 'D'
        ? 'M0-4.2L3.6 0 0 4.2-3.6 0z'
        : suit === 'C'
          ? 'M0-4.2a1.8 1.8 0 0 1 1.6 2.5 1.8 1.8 0 1 1-.8 3.1c.1.8.3 1.5.9 2.3H-1.7c.6-.8.8-1.5.9-2.3a1.8 1.8 0 1 1-.8-3.1A1.8 1.8 0 0 1 0-4.2z'
          : 'M0-4.2C-.5-3.6-3.5-1.2-3.5.8a1.8 1.8 0 0 0 2.8 1.5c-.1.7-.4 1.3-.9 2h3.2c-.5-.7-.8-1.3-.9-2A1.8 1.8 0 0 0 3.5.8c0-2-3-4.4-3.5-5z';

  return (
    <svg
      viewBox="0 0 48 64"
      className="hs-ct-court-svg"
      data-court-rank={rank}
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="2" width="44" height="60" rx="4" className="hs-ct-court-frame" />
      <rect x="5" y="5" width="38" height="54" rx="2.5" className="hs-ct-court-inner-frame" />
      <path d="M5 32h38" className="hs-ct-court-divider" />

      {rank === 11 && (
        <g className="hs-ct-court-figure">
          {/* Plumed cap & crest (Jack) */}
          <path d="M14 23l3-11 7 4 7-4 3 11z" fill="currentColor" opacity="0.92" />
          <path
            d="M32 14c4-3 7-1 8 3-3 0-5 2-7 4"
            fill="var(--hs-ct-court-gold)"
            stroke="currentColor"
            strokeWidth="1"
          />
          <rect x="13" y="22" width="22" height="3.5" rx="1.5" fill="var(--hs-ct-court-gold)" />
          {/* Bust silhouette */}
          <circle
            cx="24"
            cy="29.5"
            r="5"
            fill="var(--hs-ct-court-gold-soft)"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <path d="M11 54c1-11 6-16 13-16s12 5 13 16z" fill="currentColor" opacity="0.9" />
          <path
            d="M17 40l7 10 7-10"
            fill="var(--hs-ct-court-gold)"
            stroke="currentColor"
            strokeWidth="1"
          />
          {/* Halberd */}
          <path
            d="M36 16v38"
            stroke="var(--hs-ct-court-gold)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path d="M36 19l5 3-5 4z" fill="currentColor" />
        </g>
      )}

      {rank === 12 && (
        <g className="hs-ct-court-figure">
          {/* Jeweled coronet (Queen) */}
          <path
            d="M13 23l3.5-9 4.5 5 3-7 3 7 4.5-5L35 23z"
            fill="var(--hs-ct-court-gold)"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <circle cx="24" cy="10.5" r="1.8" fill="currentColor" />
          <circle cx="16.5" cy="13" r="1.3" fill="currentColor" />
          <circle cx="31.5" cy="13" r="1.3" fill="currentColor" />
          {/* Draped veil & face */}
          <path d="M14 23c-3 4-3 11 0 15h20c3-4 3-11 0-15z" fill="currentColor" opacity="0.22" />
          <circle
            cx="24"
            cy="29"
            r="5.2"
            fill="var(--hs-ct-court-gold-soft)"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          {/* Royal gown collar */}
          <path d="M10 54c1.5-11 6.5-16 14-16s12.5 5 14 16z" fill="currentColor" opacity="0.92" />
          <path
            d="M18 39c2 4 10 4 12 0l-6 9z"
            fill="var(--hs-ct-court-gold)"
            stroke="currentColor"
            strokeWidth="1"
          />
          {/* Scepter rose */}
          <path
            d="M13 54V37"
            stroke="var(--hs-ct-court-gold)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle
            cx="13"
            cy="35.5"
            r="2.8"
            fill="var(--hs-ct-court-gold)"
            stroke="currentColor"
            strokeWidth="1"
          />
        </g>
      )}

      {rank === 13 && (
        <g className="hs-ct-court-figure">
          {/* Sovereign crown (King) */}
          <path
            d="M12 23l2-10 5.5 5L24 9l4.5 9 5.5-5 2 10z"
            fill="var(--hs-ct-court-gold)"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path
            d="M24 5.5v4M22 7.5h4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <rect x="11.5" y="21.5" width="25" height="3.5" rx="1.2" fill="currentColor" />
          {/* Bearded royal bust */}
          <circle
            cx="24"
            cy="29.5"
            r="5.3"
            fill="var(--hs-ct-court-gold-soft)"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <path
            d="M19 31.5c1.5 3.5 8.5 3.5 10 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          {/* Mantle */}
          <path
            d="M9 54c1.2-11.5 6.5-16.5 15-16.5s13.8 5 15 16.5z"
            fill="currentColor"
            opacity="0.95"
          />
          <path d="M21 38h6l-1.5 16h-3z" fill="var(--hs-ct-court-gold)" />
          {/* Crossed sword */}
          <path
            d="M12 48l10-10"
            stroke="var(--hs-ct-court-gold)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M35 45a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0z"
            fill="var(--hs-ct-court-gold)"
            stroke="currentColor"
            strokeWidth="1"
          />
        </g>
      )}

      {/* Suit emblem medallion */}
      <g transform="translate(24 47)">
        <circle cx="0" cy="0" r="6.2" className="hs-ct-court-medallion" />
        <path d={suitPath} fill="currentColor" />
      </g>
    </svg>
  );
}

function JokerSvg() {
  return (
    <svg
      viewBox="0 0 48 64"
      className="hs-ct-court-svg hs-ct-joker-svg"
      data-court-rank="joker"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="2" width="44" height="60" rx="4" className="hs-ct-court-frame" />
      <rect x="5" y="5" width="38" height="54" rx="2.5" className="hs-ct-court-inner-frame" />
      {/* Jester cap */}
      <path
        d="M11 26c-2-9 5-16 11-11l2 6 2-6c6-5 13 2 11 11z"
        fill="var(--hs-ct-court-gold)"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M14 26c0-5 4-8 10-8s10 3 10 8z" fill="currentColor" opacity="0.9" />
      {/* Jester bells */}
      <circle cx="10.5" cy="14.5" r="2.6" fill="currentColor" />
      <circle
        cx="24"
        cy="11"
        r="2.6"
        fill="var(--hs-ct-court-gold)"
        stroke="currentColor"
        strokeWidth="1"
      />
      <circle cx="37.5" cy="14.5" r="2.6" fill="currentColor" />
      {/* Face */}
      <circle
        cx="24"
        cy="31"
        r="5.5"
        fill="var(--hs-ct-court-gold-soft)"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M21 32.5c1.5 1.8 4.5 1.8 6 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      {/* Starry collar */}
      <path d="M10 49l5-10 4.5 5 4.5-6 4.5 6 4.5-5 5 10z" fill="currentColor" opacity="0.92" />
      <path
        d="M12 49h24l-2 5H14z"
        fill="var(--hs-ct-court-gold)"
        stroke="currentColor"
        strokeWidth="1"
      />
    </svg>
  );
}

export interface JokerCardProps {
  readonly color?: 'red' | 'black';
  readonly faceStyle?: CardFaceStyleId;
  readonly playable?: boolean;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly size?: CardSize;
  readonly className?: string;
  readonly onClick?: () => void;
  readonly ariaLabel?: string;
}

export function JokerCard({
  color = 'red',
  faceStyle,
  playable = false,
  selected = false,
  disabled = false,
  size = 'md',
  className,
  onClick,
  ariaLabel = 'Joker',
}: JokerCardProps) {
  const classes = [
    'hs-ct-card',
    `hs-ct-card-${size}`,
    'hs-ct-card-face',
    color === 'red' ? 'hs-ct-suit-red' : 'hs-ct-suit-black',
    playable && !disabled && 'hs-ct-card-playable',
    selected && 'hs-ct-card-selected',
    disabled && 'hs-ct-card-disabled',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      <span className="hs-ct-card-corner hs-ct-card-corner-top" aria-hidden="true">
        <span className="hs-ct-joker-index">J</span>
      </span>
      <span className="hs-ct-card-center" aria-hidden="true">
        <JokerSvg />
      </span>
      <span className="hs-ct-card-corner hs-ct-card-corner-bottom" aria-hidden="true">
        <span className="hs-ct-joker-index">J</span>
      </span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-pressed={selected}
        data-card={`JOKER-${color.toUpperCase()}`}
        data-card-face={faceStyle}
        onClick={onClick}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className={classes}
      role="img"
      aria-label={ariaLabel}
      data-card={`JOKER-${color.toUpperCase()}`}
      data-card-face={faceStyle}
    >
      {content}
    </div>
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
        {card.rank === 11 || card.rank === 12 || card.rank === 13 ? (
          <CourtCardSvg rank={card.rank} suit={card.suit} />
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
