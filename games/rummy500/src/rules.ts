import { parseCardCode, RANK_LABELS, type Card, type Suit } from '@hearthside/card-table';

const SUIT_GLYPHS: Readonly<Record<Suit, string>> = {
  C: '♣',
  D: '♦',
  H: '♥',
  S: '♠',
};

const SUIT_ORDER: Readonly<Record<Suit, number>> = {
  C: 0,
  D: 1,
  H: 2,
  S: 3,
};

export interface MeldLike {
  readonly kind: 'set' | 'run';
  readonly cards: readonly Card[];
}

export type MeldValidationResult =
  | { readonly valid: true; readonly kind: 'set' | 'run'; readonly points: number }
  | { readonly valid: false; readonly reason: string };

export function cardPoints(card: Card, aceValue: 10 | 15): number {
  if (card.joker) return 25;
  if (card.rank === 14) return aceValue;
  if (card.rank >= 10) return 10;
  return 5;
}

export function formatShortCardLabel(card: Card): string {
  if (card.joker) return 'JK';
  return `${RANK_LABELS[card.rank]}${SUIT_GLYPHS[card.suit]}`;
}

export function formatShortCodeLabel(code: string): string {
  const parsed = parseCardCode(code);
  return parsed ? formatShortCardLabel(parsed) : code;
}

export function sortRummyHand(codes: readonly string[], mode: 'rank' | 'suit'): string[] {
  return [...codes].sort((a, b) => {
    const ca = parseCardCode(a);
    const cb = parseCardCode(b);
    if (!ca && !cb) return a.localeCompare(b);
    if (!ca) return 1;
    if (!cb) return -1;
    const ja = ca.joker ? 1 : 0;
    const jb = cb.joker ? 1 : 0;
    if (ja !== jb) return ja - jb;
    if (ja === 1) return a.localeCompare(b);
    if (mode === 'rank') {
      if (ca.rank !== cb.rank) return ca.rank - cb.rank;
      return SUIT_ORDER[ca.suit] - SUIT_ORDER[cb.suit];
    }
    if (SUIT_ORDER[ca.suit] !== SUIT_ORDER[cb.suit]) {
      return SUIT_ORDER[ca.suit] - SUIT_ORDER[cb.suit];
    }
    return ca.rank - cb.rank;
  });
}

function isValidSet(cards: readonly Card[]): boolean {
  if (cards.length < 3 || cards.length > 4) return false;
  const naturals = cards.filter((c) => !c.joker);
  if (naturals.length === 0) return false;
  const rank = naturals[0]!.rank;
  const seenSuits = new Set<Suit>();
  for (const c of naturals) {
    if (c.rank !== rank) return false;
    if (seenSuits.has(c.suit)) return false;
    seenSuits.add(c.suit);
  }
  return true;
}

function tryRunSequence(naturals: readonly Card[], jokerCount: number, aceLow: boolean): boolean {
  const suit = naturals[0]!.suit;
  const vals: number[] = [];
  for (const c of naturals) {
    if (c.suit !== suit) return false;
    vals.push(aceLow && c.rank === 14 ? 1 : c.rank);
  }
  vals.sort((a, b) => a - b);
  for (let i = 1; i < vals.length; i++) {
    if (vals[i] === vals[i - 1]) return false;
  }
  let gaps = 0;
  for (let i = 1; i < vals.length; i++) {
    gaps += vals[i]! - vals[i - 1]! - 1;
  }
  if (gaps > jokerCount) return false;
  const span = vals[vals.length - 1]! - vals[0]! + 1;
  const extraJokers = jokerCount - gaps;
  const totalLen = span + extraJokers;
  return totalLen >= 3 && totalLen <= 13;
}

function isValidRun(cards: readonly Card[]): boolean {
  if (cards.length < 3) return false;
  const naturals = cards.filter((c) => !c.joker);
  const jokerCount = cards.length - naturals.length;
  if (naturals.length === 0) return false;
  if (tryRunSequence(naturals, jokerCount, false)) return true;
  if (naturals.some((c) => c.rank === 14)) {
    return tryRunSequence(naturals, jokerCount, true);
  }
  return false;
}

export function validateMeldSelection(
  cards: readonly Card[],
  aceValue: 10 | 15,
): MeldValidationResult {
  if (cards.length < 3) {
    return { valid: false, reason: 'Select 3+ cards for a set or run' };
  }
  const points = cards.reduce((sum, c) => sum + cardPoints(c, aceValue), 0);
  if (isValidSet(cards)) {
    return { valid: true, kind: 'set', points };
  }
  if (isValidRun(cards)) {
    return { valid: true, kind: 'run', points };
  }
  return { valid: false, reason: 'Not a valid set or run' };
}

export function canLayoffOnMeld(card: Card, meld: MeldLike): boolean {
  const candidate = [...meld.cards, card];
  if (meld.kind === 'set') return isValidSet(candidate);
  return isValidRun(candidate);
}

/**
 * Mirrors engine/cards/rummy500's canCardBeMeldedOrLaidOff:
 * checks whether `picked` can lay off onto an existing table meld OR form a valid
 * 3+ card set/run using cards from `available`.
 */
export function findPlayableDiscardPickup(
  picked: Card,
  cardsAbove: readonly Card[],
  hand: readonly Card[],
  tableMelds: readonly MeldLike[],
): boolean {
  for (const m of tableMelds) {
    if (canLayoffOnMeld(picked, m)) return true;
  }

  const pool = [...hand, ...cardsAbove];
  const jokers = pool.filter((c) => Boolean(c.joker));

  if (picked.joker) {
    return pool.length >= 2;
  }

  // Check potential sets containing `picked`.
  const sameRank = pool.filter((c) => !c.joker && c.rank === picked.rank && c.suit !== picked.suit);
  const uniqueSuits = new Set(sameRank.map((c) => c.suit));
  if (1 + uniqueSuits.size + jokers.length >= 3) {
    return true;
  }

  // Check potential runs containing `picked`.
  const sameSuitRanks = pool.filter((c) => !c.joker && c.suit === picked.suit);
  const byValue = (aceLow: boolean) => {
    const target = aceLow && picked.rank === 14 ? 1 : picked.rank;
    const rankSet = new Set<number>([target]);
    for (const c of sameSuitRanks) {
      rankSet.add(aceLow && c.rank === 14 ? 1 : c.rank);
    }
    for (let start = Math.max(1, target - 12); start <= target; start++) {
      for (let len = 3; len <= 13 - start + 1; len++) {
        const end = start + len - 1;
        if (end < target || end > (aceLow ? 13 : 14)) continue;
        let present = 0;
        for (let r = start; r <= end; r++) {
          if (rankSet.has(r)) present++;
        }
        if (present + jokers.length >= len) return true;
      }
    }
    return false;
  };

  return byValue(false) || byValue(true);
}
