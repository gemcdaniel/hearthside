import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';

export type ReversiPhase = 'playing' | 'finished';
export type ReversiOpeningStyle = 'cross' | 'parallel';

export interface ReversiCell {
  readonly row: number;
  readonly col: number;
}

export interface ReversiOptions {
  readonly openingStyle: ReversiOpeningStyle;
  readonly showHints: boolean;
}

export interface ReversiSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly displayName: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
  readonly avatarId?: string;
  readonly accentColor?: string;
  readonly userId?: string;
}

export interface ReversiGameState {
  readonly seed: number;
  readonly options: ReversiOptions;
  readonly seats: readonly ReversiSeat[];
  readonly board: readonly number[];
  readonly turn: number;
  readonly moveCount: number;
  readonly discCounts: readonly number[];
  readonly cornersTaken: readonly number[];
  readonly bigFlips: readonly number[];
  readonly lastMove?: ReversiCell;
  readonly lastFlipped: readonly ReversiCell[];
  readonly lastTurnPassed?: boolean;
  readonly passedSeat: number;
  readonly phase: ReversiPhase;
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie?: boolean;
  readonly lastBanner?: string;
  readonly actionSeq: number;
}

export interface ReversiSeatSnapshot {
  readonly phase: ReversiPhase;
  readonly options: ReversiOptions;
  readonly seats: readonly ReversiSeat[];
  readonly viewerSeat: number;
  readonly board: readonly number[];
  readonly turn: number;
  readonly moveCount: number;
  readonly discCounts: readonly number[];
  readonly cornersTaken: readonly number[];
  readonly bigFlips: readonly number[];
  readonly legalMoves: readonly ReversiCell[];
  readonly lastMove?: ReversiCell;
  readonly lastFlipped: readonly ReversiCell[];
  readonly lastTurnPassed?: boolean;
  readonly passedSeat: number;
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie?: boolean;
  readonly lastBanner?: string;
}

export interface ReversiAction {
  readonly type: 'place';
  readonly row: number;
  readonly col: number;
}

export interface ReversiSaveState {
  readonly state: ReversiGameState;
  readonly history: readonly ReversiGameState[];
  readonly options: ReversiOptions;
  readonly elapsedMs: number;
}

export interface ReversiLaunchMode {
  readonly mode: 'solo' | 'pass_and_play' | 'online';
  readonly slot: 'solo' | 'pass_and_play' | 'online';
  readonly roomCode?: string;
}
