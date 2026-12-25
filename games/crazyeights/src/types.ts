import type {
  BanterMessage,
  Card,
  CharacterId,
  CpuDifficulty,
  Expression,
  Suit,
} from '@hearthside/card-table';
import { formatCardCode, parseCardCode } from '@hearthside/card-table';

export type DrawRule = 'draw_one_then_pass' | 'draw_until_playable';
export type RoundStatus = 'playing' | 'finished';
export type CrazyEightsPhase = 'playing' | 'hand_summary' | 'finished';
export type ActionKind = 'play_card' | 'draw_card' | 'pass_turn' | 'next_hand';
export type BanterEvent =
  | 'game_start'
  | 'big_play'
  | 'got_blocked'
  | 'bad_draw'
  | 'win_trick'
  | 'win_round'
  | 'lose_round'
  | 'human_hesitating';

export interface CrazyEightsSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly characterId?: CharacterId;
  readonly displayName: string;
  readonly difficulty?: CpuDifficulty;
  readonly connected: boolean;
  readonly expression: Expression;
}

export interface CrazyEightsAction {
  readonly kind: ActionKind;
  readonly card?: string;
  readonly declaredSuit?: Suit;
}

export interface CrazyEightsLegalMoves {
  readonly playableCards: readonly string[];
  readonly canDraw: boolean;
  readonly canPass: boolean;
}

export interface CrazyEightsGameState {
  readonly seed: number;
  readonly seats: readonly CrazyEightsSeat[];
  readonly hands: readonly (readonly string[])[];
  readonly stock: readonly string[];
  readonly discard: readonly string[];
  readonly activeSuit: Suit;
  readonly activeSeat: number;
  readonly drawRule: DrawRule;
  readonly drawnThisTurn: boolean;
  readonly consecutivePasses: number;
  readonly voidSuits?: Readonly<Record<string, readonly Suit[]>>;
  readonly winnerSeat: number;
  readonly scores: readonly number[];
  readonly totalScores?: readonly number[];
  readonly targetScore?: number;
  readonly handNumber?: number;
  readonly handPointsAwarded?: number;
  readonly lastHandWinnerSeat?: number;
  readonly phase?: CrazyEightsPhase;
  readonly turnCount: number;
  readonly status: RoundStatus;
  readonly rngState: number;
  readonly finishReason?: string;
}

export interface CrazyEightsPublicSeat {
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
  readonly totalScore?: number;
}

export interface CrazyEightsSeatSnapshot {
  readonly status: RoundStatus;
  readonly phase?: CrazyEightsPhase;
  readonly viewerSeat: number;
  readonly activeSeat: number;
  readonly activeSuit: Suit;
  readonly topDiscard: string;
  readonly stockCount: number;
  readonly discardCount: number;
  readonly drawRule: DrawRule;
  readonly drawnThisTurn: boolean;
  readonly myHand: readonly string[];
  readonly legalMoves: CrazyEightsLegalMoves;
  readonly seats: readonly CrazyEightsPublicSeat[];
  readonly winnerSeat: number;
  readonly targetScore?: number;
  readonly handNumber?: number;
  readonly handPointsAwarded?: number;
  readonly lastHandWinnerSeat?: number;
  readonly totalScores?: readonly number[];
  readonly canNextHand?: boolean;
  readonly turnCount: number;
  readonly finishReason?: string;
}

export interface CrazyEightsRoundSummary {
  readonly winnerSeat: number;
  readonly finishReason: string;
  readonly turnCount: number;
  readonly scores: readonly number[];
  readonly totalScores?: readonly number[];
  readonly targetScore?: number;
  readonly handNumber?: number;
  readonly seats: readonly CrazyEightsPublicSeat[];
}

export interface CrazyEightsSaveState {
  readonly gameId: 'crazyeights';
  readonly schemaVersion: 1;
  readonly state: CrazyEightsGameState;
  readonly elapsedMs: number;
}

export interface CrazyEightsLaunchMode {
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

const OFFLINE_BANTER_LINES: Readonly<Record<BanterEvent, readonly string[]>> = {
  game_start: ['Cards shuffled—let the fun begin!', 'Ready to play a wild round!'],
  big_play: ['Whoa, what a play!', 'Changing things up!'],
  got_blocked: ['Ooh, clever move!', 'Keeping me on my toes!'],
  bad_draw: ['Drawing from the pile...', 'Hmm, not the card I hoped for.'],
  win_trick: ['Nice one!', 'Grabbing that momentum!'],
  win_round: ['What a great round!', 'Woohoo! Good game everyone!'],
  lose_round: ['Well played! Ready for a rematch?', 'Nice win!'],
  human_hesitating: ['Take your time!', 'No rush at all!'],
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
    id: `solo-b-${seq}`,
    seatIndex,
    characterId,
    expression: BANTER_EXPR[event],
    line,
  };
}
