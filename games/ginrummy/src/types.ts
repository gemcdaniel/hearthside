import {
  formatCardCode,
  parseCardCode,
  type BanterMessage,
  type Card,
  type CharacterId,
  type CpuDifficulty,
  type Expression,
  type Suit,
} from '@hearthside/card-table';

export type GinRummyPhase = 'first_draw' | 'draw' | 'discard' | 'hand_summary' | 'finished';
export type ActionKind =
  'pass_upcard' | 'draw_stock' | 'draw_discard' | 'discard' | 'knock' | 'next_hand';
export type GinRummyOutcome = 'gin' | 'big_gin' | 'knock' | 'undercut' | 'wall_draw';
export type GinRummyVariant = 'standard' | 'straight_gin' | 'oklahoma';
export type HandSortMode = 'melds' | 'rank' | 'suit';

export type BanterEvent =
  | 'game_start'
  | 'big_play'
  | 'got_blocked'
  | 'bad_draw'
  | 'win_trick'
  | 'win_round'
  | 'lose_round'
  | 'human_hesitating';

export interface GinRummySeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly characterId?: CharacterId;
  readonly displayName: string;
  readonly difficulty?: CpuDifficulty;
  readonly connected: boolean;
  readonly expression: Expression;
}

export interface GinRummyAction {
  readonly kind: ActionKind;
  readonly card?: string;
}

export interface HandEval {
  readonly melds: readonly (readonly string[])[];
  readonly deadwood: readonly string[];
  readonly deadwoodPoints: number;
}

export interface HandResult {
  readonly outcome: GinRummyOutcome;
  readonly knockerSeat: number;
  readonly scoringSeat: number;
  readonly pointsAwarded: number;
  readonly knockerMelds: readonly (readonly string[])[];
  readonly knockerDeadwood: readonly string[];
  readonly knockerDWPoints: number;
  readonly defenderMelds: readonly (readonly string[])[];
  readonly defenderDeadwood: readonly string[];
  readonly defenderDWPoints: number;
  readonly laidOff?: readonly string[];
}

export interface GinRummyGameState {
  readonly seed: number;
  readonly seats: readonly GinRummySeat[];
  readonly phase: GinRummyPhase;
  readonly handNumber: number;
  readonly dealerSeat: number;
  readonly hands: readonly (readonly string[])[];
  readonly stock: readonly string[];
  readonly discard: readonly string[];
  readonly drawnFromDiscard?: string;
  readonly firstDrawPasses: number;
  readonly mustDrawStock: boolean;
  readonly oppPickups: readonly (readonly string[])[];
  readonly oppDiscards: readonly (readonly string[])[];
  readonly activeSeat: number;
  readonly scores: readonly [number, number];
  readonly targetScore: number;
  readonly variant?: GinRummyVariant;
  readonly maxKnockDeadwood?: number;
  readonly doublePoints?: boolean;
  readonly lastHandResult?: HandResult;
  readonly winnerSeat: number;
  readonly turnCount: number;
  readonly rngState: number;
}

export interface GinRummyPublicSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly characterId?: CharacterId;
  readonly displayName: string;
  readonly difficulty?: CpuDifficulty;
  readonly connected: boolean;
  readonly expression: Expression;
  readonly handCount: number;
  readonly score: number;
}

export interface GinRummySeatSnapshot {
  readonly phase: GinRummyPhase;
  readonly handNumber: number;
  readonly dealerSeat: number;
  readonly viewerSeat: number;
  readonly activeSeat: number;
  readonly myHand: readonly string[];
  readonly selfEval: HandEval;
  readonly canPassUpcard: boolean;
  readonly canDrawStock: boolean;
  readonly canDrawDiscard: boolean;
  readonly legalDiscards: readonly string[];
  readonly canKnock: boolean;
  readonly canGin: boolean;
  readonly canBigGin: boolean;
  readonly knockDiscards: readonly string[];
  readonly discardTop?: string;
  readonly discardCount: number;
  readonly stockCount: number;
  readonly scores: readonly [number, number];
  readonly targetScore: number;
  readonly variant?: GinRummyVariant;
  readonly maxKnockDeadwood?: number;
  readonly doublePoints?: boolean;
  readonly canNextHand: boolean;
  readonly lastHandResult?: HandResult;
  readonly seats: readonly GinRummyPublicSeat[];
  readonly winnerSeat: number;
  readonly turnCount: number;
}

export interface GinRummyRoundSummary {
  readonly winnerSeat: number;
  readonly scores: readonly [number, number];
  readonly handNumber: number;
  readonly targetScore: number;
  readonly seats: readonly GinRummyPublicSeat[];
}

export interface GinRummySaveState {
  readonly gameId: 'ginrummy';
  readonly schemaVersion: 1;
  readonly state: GinRummyGameState;
  readonly elapsedMs: number;
}

export interface GinRummyLaunchMode {
  readonly mode: 'solo' | 'online';
  readonly slot: string;
  readonly roomCode?: string;
}

export function cardToCode(card: Card): string {
  return formatCardCode(card);
}

export function codeToCard(code: string): Card {
  return parseCardCode(code) ?? { rank: 2, suit: 'C' };
}

const SUIT_ORDER: Readonly<Record<Suit, number>> = {
  C: 0,
  D: 1,
  H: 2,
  S: 3,
};

function compareByRank(a: string, b: string): number {
  const ca = codeToCard(a);
  const cb = codeToCard(b);
  if (ca.rank !== cb.rank) {
    return ca.rank - cb.rank;
  }
  return SUIT_ORDER[ca.suit] - SUIT_ORDER[cb.suit];
}

function compareBySuit(a: string, b: string): number {
  const ca = codeToCard(a);
  const cb = codeToCard(b);
  if (ca.suit !== cb.suit) {
    return SUIT_ORDER[ca.suit] - SUIT_ORDER[cb.suit];
  }
  return ca.rank - cb.rank;
}

export function sortGinRummyHand(
  myHand: readonly string[],
  selfEval: HandEval,
  mode: HandSortMode,
): { codes: string[]; meldCardSet: Set<string> } {
  const meldCardSet = new Set<string>();
  for (const meld of selfEval.melds) {
    for (const c of meld) {
      meldCardSet.add(c);
    }
  }
  if (mode === 'rank') {
    return { codes: [...myHand].sort(compareByRank), meldCardSet };
  }
  if (mode === 'suit') {
    return { codes: [...myHand].sort(compareBySuit), meldCardSet };
  }
  // Auto-grouped melds first, then deadwood sorted by suit+rank.
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const meld of selfEval.melds) {
    for (const c of meld) {
      if (!seen.has(c)) {
        seen.add(c);
        ordered.push(c);
      }
    }
  }
  const deadwood = [...selfEval.deadwood].sort(compareByRank);
  for (const c of deadwood) {
    if (!seen.has(c)) {
      seen.add(c);
      ordered.push(c);
    }
  }
  for (const c of myHand) {
    if (!seen.has(c)) {
      seen.add(c);
      ordered.push(c);
    }
  }
  return { codes: ordered, meldCardSet };
}

export function formatOutcomeLabel(outcome: GinRummyOutcome): string {
  switch (outcome) {
    case 'big_gin':
      return 'Big Gin!';
    case 'gin':
      return 'Gin!';
    case 'undercut':
      return 'Undercut!';
    case 'wall_draw':
      return 'Wall Draw';
    case 'knock':
      return 'Knock';
  }
}

const OFFLINE_BANTER_LINES: Readonly<Record<BanterEvent, readonly string[]>> = {
  game_start: ['Ready for some Gin Rummy!', 'Let’s build those melds!'],
  big_play: ['Clean meld! Getting close!', 'What a sharp knock!'],
  got_blocked: ['Oof, undercut!', 'Caught me holding deadwood!'],
  bad_draw: ['Not quite the card I hoped for!', 'Hmm, trimming deadwood...'],
  win_trick: ['Ooh, nice draw!', 'That fits right in!'],
  win_round: ['What a match! Gin!', 'Great game! Rematch?'],
  lose_round: ['Well played! Nice melds!', 'Good game!'],
  human_hesitating: ['Take your time checking your melds!', 'Stock or discard?'],
};

const BANTER_EXPR: Readonly<Record<BanterEvent, Expression>> = {
  game_start: 'happy',
  big_play: 'happy',
  got_blocked: 'shocked',
  bad_draw: 'shocked',
  win_trick: 'happy',
  win_round: 'celebrating',
  lose_round: 'idle',
  human_hesitating: 'thinking',
};

export function createOfflineBanter(
  seatIndex: number,
  characterId: CharacterId,
  event: BanterEvent,
  seq: number,
): BanterMessage {
  const pool = OFFLINE_BANTER_LINES[event];
  const line = pool[seq % pool.length] ?? pool[0] ?? 'Good game!';
  return {
    id: `solo-gr-b-${seq}`,
    seatIndex,
    characterId,
    expression: BANTER_EXPR[event],
    line,
  };
}
