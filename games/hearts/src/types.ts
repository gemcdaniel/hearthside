import {
  formatCardCode,
  parseCardCode,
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
  readonly moonShots?: readonly number[];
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
  readonly moonShots?: readonly number[];
  readonly jackWinnerSeat?: number;
  readonly jackOfDiamonds?: boolean;
  readonly moonMode?: HeartsMoonMode;
  readonly targetScore: number;
  readonly seats: readonly HeartsPublicSeat[];
  readonly winnerSeats: readonly number[];
  readonly isTie?: boolean;
  readonly turnCount: number;
}

export interface HeartsRoundSummary {
  readonly winnerSeats: readonly number[];
  readonly isTie?: boolean;
  readonly totalScores: readonly number[];
  readonly handNumber: number;
  readonly targetScore: number;
  readonly moonShooterSeat: number;
  readonly moonShots?: readonly number[];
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

export { createOfflineBanter } from '@hearthside/card-table';
