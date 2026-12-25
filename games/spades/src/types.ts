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

export type SpadesPhase = 'bidding' | 'playing' | 'hand_summary' | 'finished';
export type ActionKind = 'bid' | 'bid_blind_nil' | 'play_card' | 'next_hand';

export type BanterEvent =
  | 'game_start'
  | 'big_play'
  | 'got_blocked'
  | 'bad_draw'
  | 'win_trick'
  | 'win_round'
  | 'lose_round'
  | 'human_hesitating';

export interface SpadesSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly characterId?: CharacterId;
  readonly displayName: string;
  readonly difficulty?: CpuDifficulty;
  readonly connected: boolean;
  readonly expression: Expression;
}

export interface SpadesAction {
  readonly kind: ActionKind;
  readonly bid?: number;
  readonly blindNil?: boolean;
  readonly card?: string;
}

export interface SpadesTrickPlay {
  readonly seat: number;
  readonly card: string;
}

export interface SpadesTrick {
  readonly leadSeat: number;
  readonly leadSuit?: Suit;
  readonly cards: readonly SpadesTrickPlay[];
  readonly winnerSeat: number;
}

export interface TeamHandBreakdown {
  readonly team: number;
  readonly contractBid: number;
  readonly contractTricks: number;
  readonly contractPoints: number;
  readonly nilBonus: number;
  readonly bagsGained: number;
  readonly bagPenalty: number;
  readonly totalDelta: number;
  readonly set: boolean;
}

export interface SpadesGameState {
  readonly seed: number;
  readonly seats: readonly SpadesSeat[];
  readonly phase: SpadesPhase;
  readonly handNumber: number;
  readonly dealerSeat: number;
  readonly bids: readonly [number, number, number, number];
  readonly hands: readonly (readonly string[])[];
  readonly currentTrick: SpadesTrick;
  readonly lastTrick?: SpadesTrick;
  readonly trickNumber: number;
  readonly spadesBroken: boolean;
  readonly playedCards: readonly string[];
  readonly tricksWon: readonly [number, number, number, number];
  readonly teamScores: readonly [number, number];
  readonly teamBags: readonly [number, number];
  readonly bagPenaltyEnabled?: boolean;
  readonly blindNilEnabled?: boolean;
  readonly blindNilSeats?: readonly [boolean, boolean, boolean, boolean];
  readonly lastHandBreakdown?: readonly TeamHandBreakdown[];
  readonly targetScore: number;
  readonly activeSeat: number;
  readonly winnerTeam: number;
  readonly turnCount: number;
  readonly rngState: number;
}

export interface SpadesPublicSeat {
  readonly index: number;
  readonly team: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly characterId?: CharacterId;
  readonly displayName: string;
  readonly difficulty?: CpuDifficulty;
  readonly connected: boolean;
  readonly expression: Expression;
  readonly handCount: number;
  readonly bid: number;
  readonly tricksWon: number;
}

export interface SpadesSeatSnapshot {
  readonly phase: SpadesPhase;
  readonly handNumber: number;
  readonly dealerSeat: number;
  readonly viewerSeat: number;
  readonly activeSeat: number;
  readonly bids: readonly [number, number, number, number];
  readonly myHand: readonly string[];
  readonly legalCards: readonly string[];
  readonly canBid: boolean;
  readonly canBidBlindNil?: boolean;
  readonly canNextHand: boolean;
  readonly currentTrick: SpadesTrick;
  readonly lastTrick?: SpadesTrick;
  readonly trickNumber: number;
  readonly spadesBroken: boolean;
  readonly tricksWon: readonly [number, number, number, number];
  readonly teamScores: readonly [number, number];
  readonly teamBags: readonly [number, number];
  readonly bagPenaltyEnabled?: boolean;
  readonly blindNilEnabled?: boolean;
  readonly blindNilSeats?: readonly [boolean, boolean, boolean, boolean];
  readonly lastHandBreakdown?: readonly TeamHandBreakdown[];
  readonly targetScore: number;
  readonly seats: readonly SpadesPublicSeat[];
  readonly winnerTeam: number;
  readonly turnCount: number;
}

export interface SpadesRoundSummary {
  readonly winnerTeam: number;
  readonly teamScores: readonly [number, number];
  readonly teamBags: readonly [number, number];
  readonly handNumber: number;
  readonly targetScore: number;
  readonly seats: readonly SpadesPublicSeat[];
}

export interface SpadesSaveState {
  readonly gameId: 'spades';
  readonly schemaVersion: 1;
  readonly state: SpadesGameState;
  readonly elapsedMs: number;
}

export interface SpadesLaunchMode {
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

export function sortSpadesHandCodes(codes: readonly string[]): string[] {
  return [...codes].sort((a, b) => {
    const ca = codeToCard(a);
    const cb = codeToCard(b);
    if (ca.suit !== cb.suit) {
      return SUIT_ORDER[ca.suit] - SUIT_ORDER[cb.suit];
    }
    return ca.rank - cb.rank;
  });
}

export function formatBidLabel(bid: number): string {
  if (bid < 0) {
    return '—';
  }
  if (bid === 0) {
    return 'Nil';
  }
  return String(bid);
}

const OFFLINE_BANTER_LINES: Readonly<Record<BanterEvent, readonly string[]>> = {
  game_start: ['Time to bid smart and watch the bags!', 'Partners ready for Spades?'],
  big_play: ['Bold move!', 'Boom — what a play!'],
  got_blocked: ['Oof, tough break!', 'Watch those bags!'],
  bad_draw: ['Hmm, tricky hand!', 'Playing this one carefully!'],
  win_trick: ['That trick is ours!', 'Nice teamwork!'],
  win_round: ['What a match! Great teamwork!', 'Victory! Well played!'],
  lose_round: ['Good game! Rematch?', 'Well played!'],
  human_hesitating: ['Take your time, partner!', 'Bid whenever you’re ready!'],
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
    id: `solo-sp-b-${seq}`,
    seatIndex,
    characterId,
    expression: BANTER_EXPR[event],
    line,
  };
}
