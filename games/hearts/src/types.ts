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

export type HeartsPhase = 'passing' | 'playing' | 'hand_summary' | 'finished';
export type PassDirection = 'left' | 'right' | 'across' | 'hold';
export type HeartsMoonMode = 'add_others' | 'subtract_self';
export type ActionKind = 'submit_pass' | 'play_card' | 'next_hand';

export type BanterEvent =
  | 'game_start'
  | 'big_play'
  | 'got_blocked'
  | 'bad_draw'
  | 'win_trick'
  | 'win_round'
  | 'lose_round'
  | 'human_hesitating';

export interface HeartsSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly characterId?: CharacterId;
  readonly displayName: string;
  readonly difficulty?: CpuDifficulty;
  readonly connected: boolean;
  readonly expression: Expression;
}

export interface HeartsAction {
  readonly kind: ActionKind;
  readonly cards?: readonly string[];
  readonly card?: string;
}

export interface HeartsTrickPlay {
  readonly seat: number;
  readonly card: string;
}

export interface HeartsTrick {
  readonly leadSeat: number;
  readonly leadSuit?: Suit;
  readonly cards: readonly HeartsTrickPlay[];
  readonly winnerSeat: number;
  readonly points: number;
}

export interface HeartsGameState {
  readonly seed: number;
  readonly seats: readonly HeartsSeat[];
  readonly phase: HeartsPhase;
  readonly handNumber: number;
  readonly passDirection: PassDirection;
  readonly pendingPasses: readonly (readonly string[])[];
  readonly passSubmitted: readonly boolean[];
  readonly receivedPasses: readonly (readonly string[])[];
  readonly hands: readonly (readonly string[])[];
  readonly currentTrick: HeartsTrick;
  readonly lastTrick?: HeartsTrick;
  readonly trickNumber: number;
  readonly heartsBroken: boolean;
  readonly playedCards: readonly string[];
  readonly handPoints: readonly number[];
  readonly totalScores: readonly number[];
  readonly moonShooterSeat: number;
  readonly jackWinnerSeat?: number;
  readonly jackOfDiamonds?: boolean;
  readonly moonMode?: HeartsMoonMode;
  readonly targetScore: number;
  readonly activeSeat: number;
  readonly winnerSeats: readonly number[];
  readonly turnCount: number;
  readonly rngState: number;
}

export interface HeartsPublicSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly characterId?: CharacterId;
  readonly displayName: string;
  readonly difficulty?: CpuDifficulty;
  readonly connected: boolean;
  readonly expression: Expression;
  readonly handCount: number;
  readonly handPoints: number;
  readonly totalScore: number;
  readonly hasSubmittedPass: boolean;
}

export interface HeartsSeatSnapshot {
  readonly phase: HeartsPhase;
  readonly handNumber: number;
  readonly passDirection: PassDirection;
  readonly viewerSeat: number;
  readonly activeSeat: number;
  readonly myHand: readonly string[];
  readonly receivedPass?: readonly string[];
  readonly hasSubmittedPass: boolean;
  readonly legalCards: readonly string[];
  readonly canNextHand: boolean;
  readonly currentTrick: HeartsTrick;
  readonly lastTrick?: HeartsTrick;
  readonly trickNumber: number;
  readonly heartsBroken: boolean;
  readonly handPoints: readonly number[];
  readonly totalScores: readonly number[];
  readonly moonShooterSeat: number;
  readonly jackWinnerSeat?: number;
  readonly jackOfDiamonds?: boolean;
  readonly moonMode?: HeartsMoonMode;
  readonly targetScore: number;
  readonly seats: readonly HeartsPublicSeat[];
  readonly winnerSeats: readonly number[];
  readonly turnCount: number;
}

export interface HeartsRoundSummary {
  readonly winnerSeats: readonly number[];
  readonly totalScores: readonly number[];
  readonly handNumber: number;
  readonly targetScore: number;
  readonly moonShooterSeat: number;
  readonly seats: readonly HeartsPublicSeat[];
}

export interface HeartsSaveState {
  readonly gameId: 'hearts';
  readonly schemaVersion: 1;
  readonly state: HeartsGameState;
  readonly elapsedMs: number;
}

export interface HeartsLaunchMode {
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

const SUIT_ORDER: Readonly<Record<string, number>> = {
  C: 0,
  D: 1,
  S: 2,
  H: 3,
};

export function sortHeartsHandCodes(codes: readonly string[]): string[] {
  return [...codes].sort((a, b) => {
    const ca = codeToCard(a);
    const cb = codeToCard(b);
    const sa = SUIT_ORDER[ca.suit] ?? 0;
    const sb = SUIT_ORDER[cb.suit] ?? 0;
    if (sa !== sb) {
      return sa - sb;
    }
    return ca.rank - cb.rank;
  });
}

export function formatPassDirection(dir: PassDirection): string {
  switch (dir) {
    case 'left':
      return 'Pass 3 Left';
    case 'right':
      return 'Pass 3 Right';
    case 'across':
      return 'Pass 3 Across';
    default:
      return 'No Pass (Hold)';
  }
}

const OFFLINE_BANTER_LINES: Readonly<Record<BanterEvent, readonly string[]>> = {
  game_start: ['Watch out for the Queen of Spades!', 'Good luck — keep those hearts low!'],
  big_play: ['Whoa, what a drop!', 'Now that shakes up the table!'],
  got_blocked: ['Ouch! Those hearts sting!', 'Not the trick I wanted to win!'],
  bad_draw: ['Oof, tough hand!', 'Gotta dodge that Queen!'],
  win_trick: ['Clean trick!', 'Nice play!'],
  win_round: ['What a match! Good game!', 'Keeping it low pays off!'],
  lose_round: ['Well played! Ready for another?', 'Nice win!'],
  human_hesitating: ['Take your time!', 'Pick carefully!'],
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
    id: `solo-ht-b-${seq}`,
    seatIndex,
    characterId,
    expression: BANTER_EXPR[event],
    line,
  };
}
