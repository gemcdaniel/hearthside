import {
  formatCardCode,
  parseCardCode,
  SUIT_NAMES,
  type BanterMessage,
  type Card,
  type CharacterId,
  type CpuDifficulty,
  type Expression,
  type Suit,
} from '@hearthside/card-table';

export type EuchrePhase =
  'bid_round_1' | 'dealer_discard' | 'bid_round_2' | 'playing' | 'hand_summary' | 'finished';

export type ActionKind =
  'pass' | 'order_up' | 'call_trump' | 'call_farmers_hand' | 'discard' | 'play_card' | 'next_hand';

export type BanterEvent =
  | 'game_start'
  | 'big_play'
  | 'got_blocked'
  | 'bad_draw'
  | 'win_trick'
  | 'win_round'
  | 'lose_round'
  | 'human_hesitating';

export interface EuchreSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly characterId?: CharacterId;
  readonly displayName: string;
  readonly difficulty?: CpuDifficulty;
  readonly connected: boolean;
  readonly expression: Expression;
}

export interface EuchreAction {
  readonly kind: ActionKind;
  readonly suit?: Suit;
  readonly alone?: boolean;
  readonly card?: string;
}

export interface EuchreTrickPlay {
  readonly seat: number;
  readonly card: string;
}

export interface EuchreTrick {
  readonly leadSeat: number;
  readonly leadSuit?: Suit;
  readonly cards: readonly EuchreTrickPlay[];
  readonly winnerSeat: number;
}

export interface EuchreHandResult {
  readonly makerTeam: number;
  readonly goingAlone: boolean;
  readonly tricksWon: readonly [number, number];
  readonly scoringTeam: number;
  readonly pointsAwarded: number;
  readonly euchred: boolean;
  readonly march: boolean;
}

export interface EuchreGameState {
  readonly seed: number;
  readonly seats: readonly EuchreSeat[];
  readonly phase: EuchrePhase;
  readonly handNumber: number;
  readonly dealerSeat: number;
  readonly turnedCard: string;
  readonly kitty: readonly string[];
  readonly trumpSuit?: Suit;
  readonly makerSeat: number;
  readonly makerTeam: number;
  readonly goingAlone: boolean;
  readonly sittingOutSeat: number;
  readonly hands: readonly (readonly string[])[];
  readonly currentTrick: EuchreTrick;
  readonly lastTrick?: EuchreTrick;
  readonly trickNumber: number;
  readonly playedCards: readonly string[];
  readonly tricksWon: readonly [number, number];
  readonly teamScores: readonly [number, number];
  readonly lastHandResult?: EuchreHandResult;
  readonly targetScore: number;
  readonly stickTheDealer: boolean;
  readonly farmersHand?: boolean;
  readonly farmersHandUsed?: boolean;
  readonly bidPasses: number;
  readonly activeSeat: number;
  readonly winnerTeam: number;
  readonly turnCount: number;
  readonly rngState: number;
}

export interface EuchrePublicSeat {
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
  readonly sittingOut: boolean;
}

export interface EuchreSeatSnapshot {
  readonly phase: EuchrePhase;
  readonly handNumber: number;
  readonly dealerSeat: number;
  readonly viewerSeat: number;
  readonly activeSeat: number;
  readonly turnedCard: string;
  readonly trumpSuit?: Suit;
  readonly makerSeat: number;
  readonly makerTeam: number;
  readonly goingAlone: boolean;
  readonly sittingOutSeat: number;
  readonly myHand: readonly string[];
  readonly legalCards: readonly string[];
  readonly legalCallSuits: readonly Suit[];
  readonly canPass: boolean;
  readonly canOrderUp: boolean;
  readonly canCallFarmersHand?: boolean;
  readonly farmersHand?: boolean;
  readonly canNextHand: boolean;
  readonly currentTrick: EuchreTrick;
  readonly lastTrick?: EuchreTrick;
  readonly trickNumber: number;
  readonly tricksWon: readonly [number, number];
  readonly teamScores: readonly [number, number];
  readonly lastHandResult?: EuchreHandResult;
  readonly targetScore: number;
  readonly stickTheDealer: boolean;
  readonly seats: readonly EuchrePublicSeat[];
  readonly winnerTeam: number;
  readonly turnCount: number;
}

export interface EuchreRoundSummary {
  readonly winnerTeam: number;
  readonly teamScores: readonly [number, number];
  readonly handNumber: number;
  readonly targetScore: number;
  readonly seats: readonly EuchrePublicSeat[];
}

export interface EuchreSaveState {
  readonly gameId: 'euchre';
  readonly schemaVersion: 1;
  readonly state: EuchreGameState;
  readonly elapsedMs: number;
}

export interface EuchreLaunchMode {
  readonly mode: 'solo' | 'online';
  readonly slot: string;
  readonly roomCode?: string;
}

export function cardToCode(card: Card): string {
  return formatCardCode(card);
}

export function codeToCard(code: string): Card {
  return parseCardCode(code) ?? { rank: 9, suit: 'C' };
}

export function sameColorSuit(s: Suit): Suit {
  switch (s) {
    case 'S':
      return 'C';
    case 'C':
      return 'S';
    case 'H':
      return 'D';
    case 'D':
      return 'H';
  }
}

export function isRightBower(card: Card, trump?: Suit): boolean {
  return Boolean(trump) && card.rank === 11 && card.suit === trump;
}

export function isLeftBower(card: Card, trump?: Suit): boolean {
  return Boolean(trump) && card.rank === 11 && card.suit === sameColorSuit(trump!);
}

export function effectiveSuit(card: Card, trump?: Suit): Suit {
  return isLeftBower(card, trump) && trump ? trump : card.suit;
}

function cardStrength(card: Card, trump?: Suit): number {
  if (isRightBower(card, trump)) {
    return 100;
  }
  if (isLeftBower(card, trump)) {
    return 99;
  }
  if (trump && effectiveSuit(card, trump) === trump) {
    return 50 + card.rank;
  }
  return card.rank;
}

const SUIT_ORDER: Readonly<Record<Suit, number>> = {
  C: 0,
  D: 1,
  S: 2,
  H: 3,
};

export function sortEuchreHandCodes(codes: readonly string[], trump?: Suit): string[] {
  return [...codes].sort((a, b) => {
    const ca = codeToCard(a);
    const cb = codeToCard(b);
    const sa = effectiveSuit(ca, trump);
    const sb = effectiveSuit(cb, trump);
    if (sa !== sb) {
      if (trump && sa === trump) {
        return -1;
      }
      if (trump && sb === trump) {
        return 1;
      }
      return SUIT_ORDER[sa] - SUIT_ORDER[sb];
    }
    if (trump && sa === trump) {
      return cardStrength(cb, trump) - cardStrength(ca, trump);
    }
    return ca.rank - cb.rank;
  });
}

export const SUIT_SYMBOLS: Readonly<Record<Suit, string>> = {
  C: '♣',
  D: '♦',
  H: '♥',
  S: '♠',
};

export function formatSuitLabel(suit: Suit): string {
  return `${SUIT_SYMBOLS[suit]} ${SUIT_NAMES[suit]}`;
}

export function formatHandOutcome(res: EuchreHandResult, viewerTeam: number): string {
  const weScored = res.scoringTeam === viewerTeam;
  const who = weScored ? 'We' : 'Opponents';
  if (res.euchred) {
    return `Euchred! ${who} +${res.pointsAwarded} pts`;
  }
  if (res.march && res.goingAlone) {
    return `Lone March! ${who} +${res.pointsAwarded} pts`;
  }
  if (res.march) {
    return `March! ${who} +${res.pointsAwarded} pts`;
  }
  return `${who} +${res.pointsAwarded} pt`;
}

const OFFLINE_BANTER_LINES: Readonly<Record<BanterEvent, readonly string[]>> = {
  game_start: ['Partners ready? Let’s play Euchre!', 'Watch out for those Bowers!'],
  big_play: ['Going big!', 'What a bower play!'],
  got_blocked: ['Oof, Euchred!', 'Nice trump!'],
  bad_draw: ['Tough kitty!', 'Passing this one!'],
  win_trick: ['That trick is ours!', 'Nice teamwork!'],
  win_round: ['What a match! Great teamwork!', 'Game over — well played!'],
  lose_round: ['Good game! Rematch?', 'Well played!'],
  human_hesitating: ['Take your time, partner!', 'Call it when you’re ready!'],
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
    id: `solo-eu-b-${seq}`,
    seatIndex,
    characterId,
    expression: BANTER_EXPR[event],
    line,
  };
}
