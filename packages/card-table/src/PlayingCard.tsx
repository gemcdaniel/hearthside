import { isCardBackId, type CardBackId, type CardFaceStyleId } from '@hearthside/ui';
import type { CSSProperties, KeyboardEvent, Ref } from 'react';
import { renderCardBackPattern, resolveCardDeck } from './decks/registry';
import type { CardDeckId } from './decks/types';
import {
  formatCardCode,
  formatCardLabel,
  isRedSuit,
  RANK_LABELS,
  type Card,
  type CardSize,
  type Suit,
} from './types';

function resolvePattern(explicit?: CardBackId, fallback: CardBackId = 'botanical'): CardBackId {
  if (explicit) {
    return explicit;
  }
  if (typeof document !== 'undefined') {
    const val = document.documentElement.dataset.cardBack;
    if (isCardBackId(val)) {
      return val;
    }
  }
  return fallback;
}

function resolveActiveDeckId(explicit?: CardFaceStyleId | CardDeckId): string | undefined {
  if (explicit) {
    return explicit;
  }
  if (typeof document !== 'undefined') {
    return document.documentElement.dataset.cardFace;
  }
  return undefined;
}

function resolveFourColor(explicit?: boolean): boolean {
  if (explicit !== undefined) {
    return explicit;
  }
  if (typeof document !== 'undefined') {
    return document.documentElement.dataset.fourColorDeck === 'true';
  }
  return false;
}

function suitColorFor(
  suit: Suit,
  deck: ReturnType<typeof resolveCardDeck>,
  fourColor: boolean,
): string {
  if (fourColor) {
    if (suit === 'D') {
      return deck.palette.fourColorDiamond ?? '#1d4ed8';
    }
    if (suit === 'C') {
      return deck.palette.fourColorClub ?? '#15803d';
    }
    return isRedSuit(suit) ? deck.palette.redSuit : deck.palette.blackSuit;
  }
  if (suit === 'D' && deck.palette.diamondSuit) {
    return deck.palette.diamondSuit;
  }
  if (suit === 'C' && deck.palette.clubSuit) {
    return deck.palette.clubSuit;
  }
  return isRedSuit(suit) ? deck.palette.redSuit : deck.palette.blackSuit;
}

function deckStyleVars(
  deck: ReturnType<typeof resolveCardDeck>,
  suit?: Suit,
  fourColor = false,
): CSSProperties {
  const vars: Record<string, string> = {
    '--hs-ct-card-bg': deck.palette.faceBg,
    '--hs-ct-card-border': deck.palette.faceBorder,
    '--hs-ct-suit-red': deck.palette.redSuit,
    '--hs-ct-suit-black': deck.palette.blackSuit,
    '--hs-ct-court-gold': deck.palette.goldAccent,
    '--hs-ct-court-gold-soft': deck.palette.goldSoft,
    '--hs-ct-court-frame': deck.palette.frameStroke,
    '--hs-ct-corner-font': deck.palette.cornerFont,
  };
  if (suit) {
    vars['color'] = suitColorFor(suit, deck, fourColor);
  }
  return vars as CSSProperties;
}

export interface CardBackProps {
  readonly size?: CardSize;
  readonly pattern?: CardBackId;
  readonly deckId?: CardFaceStyleId | CardDeckId;
  readonly className?: string;
  readonly label?: string;
}

export function CardBack({ size = 'md', pattern, deckId, className, label }: CardBackProps) {
  const deck = resolveCardDeck(resolveActiveDeckId(deckId));
  const activePattern = resolvePattern(pattern, deck.defaultBack);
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
      {renderCardBackPattern(activePattern, deck)}
    </div>
  );
}

export interface JokerCardProps {
  readonly color?: 'red' | 'black';
  readonly faceStyle?: CardFaceStyleId | CardDeckId;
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

export function JokerCard({
  color = 'red',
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
  ariaLabel = 'Joker',
}: JokerCardProps) {
  const deck = resolveCardDeck(resolveActiveDeckId(faceStyle));
  const styleVars = deckStyleVars(deck, color === 'red' ? 'H' : 'S');
  const classes = [
    'hs-ct-card',
    `hs-ct-card-${size}`,
    'hs-ct-card-face',
    color === 'red' ? 'hs-ct-suit-red' : 'hs-ct-suit-black',
    deck.ornateCorners && 'hs-ct-card-ornate',
    deck.boldIndices && 'hs-ct-card-bold-idx',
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
        <span className="hs-ct-card-rank" data-rank="JK" />
      </span>
      <span className="hs-ct-card-center" aria-hidden="true">
        {deck.renderJokerArt()}
      </span>
      <span className="hs-ct-card-corner hs-ct-card-corner-bottom" aria-hidden="true">
        <span className="hs-ct-card-rank" data-rank="JK" />
      </span>
    </>
  );

  if (onClick) {
    return (
      <button
        ref={buttonRef}
        type="button"
        className={classes}
        style={styleVars}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-pressed={selected}
        data-card={`JOKER-${color.toUpperCase()}`}
        data-card-face={deck.id}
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
      style={styleVars}
      role="img"
      aria-label={ariaLabel}
      data-card={`JOKER-${color.toUpperCase()}`}
      data-card-face={deck.id}
    >
      {content}
    </div>
  );
}

export interface PlayingCardProps {
  readonly card: Card;
  readonly faceDown?: boolean;
  readonly backPattern?: CardBackId;
  readonly faceStyle?: CardFaceStyleId | CardDeckId;
  readonly indexLayout?: 'corner' | 'top-bar';
  readonly fourColor?: boolean;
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
  indexLayout = 'corner',
  fourColor,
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
  if (!faceDown && card.joker) {
    return (
      <JokerCard
        color={card.joker}
        faceStyle={faceStyle}
        playable={playable}
        selected={selected}
        disabled={disabled}
        size={size}
        className={className}
        onClick={onClick}
        onKeyDown={onKeyDown}
        tabIndex={tabIndex}
        buttonRef={buttonRef}
        ariaLabel={ariaLabel}
      />
    );
  }
  const isInteractive = Boolean(onClick);
  const red = isRedSuit(card.suit);
  const rankLabel = RANK_LABELS[card.rank];
  const cardCode = formatCardCode(card);
  const deck = resolveCardDeck(resolveActiveDeckId(faceStyle));
  const activePattern = resolvePattern(backPattern, deck.defaultBack);
  const effectiveFourColor = resolveFourColor(fourColor);
  const styleVars = faceDown ? undefined : deckStyleVars(deck, card.suit, effectiveFourColor);
  const isTopBar = !faceDown && indexLayout === 'top-bar';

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
    !faceDown && `hs-ct-suit-${card.suit.toLowerCase()}`,
    !faceDown && effectiveFourColor && 'hs-ct-card-four-color',
    isTopBar && 'hs-ct-card-topbar-layout',
    !faceDown && deck.ornateCorners && 'hs-ct-card-ornate',
    !faceDown && deck.boldIndices && 'hs-ct-card-bold-idx',
    playable && !disabled && 'hs-ct-card-playable',
    selected && 'hs-ct-card-selected',
    disabled && 'hs-ct-card-disabled',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const content = faceDown ? (
    renderCardBackPattern(activePattern, deck)
  ) : isTopBar ? (
    <>
      <span className="hs-ct-card-topbar" data-card-topbar="true" aria-hidden="true">
        <span className="hs-ct-card-rank" data-rank={rankLabel} />
        {deck.renderSuitPip(card.suit, 'hs-ct-card-suit-topbar')}
      </span>
      <span className="hs-ct-card-center hs-ct-card-center-topbar" aria-hidden="true">
        {card.rank === 11 || card.rank === 12 || card.rank === 13
          ? deck.renderCourtArt(card.rank, card.suit)
          : deck.renderSuitPip(card.suit, 'hs-ct-card-suit-lg')}
      </span>
    </>
  ) : (
    <>
      <span className="hs-ct-card-corner hs-ct-card-corner-top" aria-hidden="true">
        <span className="hs-ct-card-rank" data-rank={rankLabel} />
        {deck.renderSuitPip(card.suit, 'hs-ct-card-suit-sm')}
      </span>
      <span className="hs-ct-card-center" aria-hidden="true">
        {card.rank === 11 || card.rank === 12 || card.rank === 13
          ? deck.renderCourtArt(card.rank, card.suit)
          : deck.renderSuitPip(card.suit, 'hs-ct-card-suit-lg')}
      </span>
      <span className="hs-ct-card-corner hs-ct-card-corner-bottom" aria-hidden="true">
        <span className="hs-ct-card-rank" data-rank={rankLabel} />
        {deck.renderSuitPip(card.suit, 'hs-ct-card-suit-sm')}
      </span>
    </>
  );

  if (isInteractive) {
    return (
      <button
        ref={buttonRef}
        type="button"
        className={classes}
        style={styleVars}
        disabled={disabled}
        aria-label={computedLabel}
        aria-pressed={selected}
        data-card={faceDown ? 'back' : cardCode}
        data-card-back={faceDown ? activePattern : undefined}
        data-card-face={!faceDown ? deck.id : undefined}
        data-suit={!faceDown ? card.suit : undefined}
        data-index-layout={!faceDown ? indexLayout : undefined}
        data-four-color={!faceDown ? (effectiveFourColor ? 'true' : 'false') : undefined}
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
      style={styleVars}
      role="img"
      aria-label={computedLabel}
      data-card={faceDown ? 'back' : cardCode}
      data-card-back={faceDown ? activePattern : undefined}
      data-card-face={!faceDown ? deck.id : undefined}
      data-suit={!faceDown ? card.suit : undefined}
      data-index-layout={!faceDown ? indexLayout : undefined}
      data-four-color={!faceDown ? (effectiveFourColor ? 'true' : 'false') : undefined}
      data-playable={playable && !disabled ? 'true' : undefined}
      data-selected={selected ? 'true' : undefined}
    >
      {content}
    </div>
  );
}
