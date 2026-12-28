import type { CharacterId, CpuDifficulty } from '@hearthside/card-table';

export type Rummy500Phase = 'draw' | 'meld_and_layoff' | 'hand_summary' | 'finished';
export type Rummy500TargetScore = 250 | 500;

export interface Rummy500Options {
  readonly targetScore: Rummy500TargetScore;
  readonly includeJokers: boolean;
  readonly aceValue: 10 | 15;
  readonly rummyBonus: boolean;
}

export interface Rummy500Seat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly displayName: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
  readonly avatarId?: string;
  readonly accentColor?: string;
  readonly userId?: string;
}

export interface Rummy500Meld {
  readonly id: string;
  readonly ownerSeat: number;
  readonly kind: 'set' | 'run';
  readonly cards: readonly string[];
}

export interface Rummy500RoundScoreRow {
  readonly seat: number;
  readonly meldedPoints: number;
  readonly deadwood: number;
  readonly rummyBonus?: boolean;
  readonly roundDelta: number;
  readonly totalAfter: number;
}

export interface Rummy500RoundResult {
  readonly handNumber: number;
  readonly outSeat: number;
  readonly stockEmptied?: boolean;
  readonly rows: readonly Rummy500RoundScoreRow[];
}

export interface Rummy500GameState {
  readonly seed: number;
  readonly options: Rummy500Options;
  readonly seats: readonly Rummy500Seat[];
  readonly phase: Rummy500Phase;
  readonly handNumber: number;
  readonly dealer: number;
  readonly turn: number;
  readonly scores: readonly number[];
  readonly meldedPoints: readonly number[];
  readonly rummyBonuses: readonly number[];
  readonly bigMelds: readonly number[];
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie?: boolean;
  readonly lastBanner?: string;
  readonly actionSeq: number;
}

export interface Rummy500SeatSnapshot {
  readonly phase: Rummy500Phase;
  readonly options: Rummy500Options;
  readonly handNumber: number;
  readonly dealer: number;
  readonly turn: number;
  readonly viewerSeat: number;
  readonly myHand: readonly string[];
  readonly opponentCounts: readonly number[];
  readonly stockCount: number;
  readonly discardPile: readonly string[];
  readonly tableMelds: readonly Rummy500Meld[];
  readonly meldedPoints: readonly number[];
  readonly scores: readonly number[];
  readonly mustMeldCard?: string;
  readonly lastRound?: Rummy500RoundResult;
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie?: boolean;
  readonly lastBanner?: string;
  readonly seats: readonly Rummy500Seat[];
}

export type Rummy500Action =
  | { readonly type: 'draw_stock' }
  | { readonly type: 'draw_discard'; readonly discardIndex: number }
  | { readonly type: 'meld'; readonly cards: readonly string[] }
  | { readonly type: 'layoff'; readonly card: string; readonly meldId: string }
  | { readonly type: 'discard'; readonly card: string }
  | { readonly type: 'next_hand' };

export interface Rummy500SaveState {
  readonly state: Rummy500GameState;
  readonly options: Rummy500Options;
  readonly elapsedMs: number;
}

export interface Rummy500LaunchMode {
  readonly mode: 'solo' | 'online';
  readonly slot: 'solo' | 'online';
  readonly roomCode?: string;
}
