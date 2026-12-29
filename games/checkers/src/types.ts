import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';

export type CheckersPhase = 'playing' | 'finished';

export interface CheckersCell {
  readonly row: number;
  readonly col: number;
}

export interface CheckersMove {
  readonly path: readonly CheckersCell[];
  readonly captured: readonly CheckersCell[];
  readonly promotes: boolean;
}

export interface CheckersOptions {
  readonly forcedJump: boolean;
  readonly flyingKings: boolean;
}

export interface CheckersSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly displayName: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
  readonly avatarId?: string;
  readonly accentColor?: string;
  readonly userId?: string;
}

export interface CheckersGameState {
  readonly seed: number;
  readonly options: CheckersOptions;
  readonly seats: readonly CheckersSeat[];
  readonly board: readonly number[];
  readonly turn: number;
  readonly moveCount: number;
  readonly halfMovesNoCap: number;
  readonly capturedCount: readonly number[];
  readonly kingsCrowned: readonly number[];
  readonly multiJumps: readonly number[];
  readonly lastMove?: CheckersMove;
  readonly phase: CheckersPhase;
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie?: boolean;
  readonly lastBanner?: string;
  readonly actionSeq: number;
}

export interface CheckersSeatSnapshot {
  readonly phase: CheckersPhase;
  readonly options: CheckersOptions;
  readonly seats: readonly CheckersSeat[];
  readonly viewerSeat: number;
  readonly board: readonly number[];
  readonly turn: number;
  readonly moveCount: number;
  readonly halfMovesNoCap: number;
  readonly capturedCount: readonly number[];
  readonly kingsCrowned: readonly number[];
  readonly multiJumps: readonly number[];
  readonly lastMove?: CheckersMove;
  readonly legalMoves: readonly CheckersMove[];
  readonly mustJump: boolean;
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie?: boolean;
  readonly lastBanner?: string;
}

export interface CheckersAction {
  readonly type: 'move';
  readonly path: readonly CheckersCell[];
}

export interface CheckersSaveState {
  readonly state: CheckersGameState;
  readonly history: readonly CheckersGameState[];
  readonly options: CheckersOptions;
  readonly elapsedMs: number;
}

export interface CheckersLaunchMode {
  readonly mode: 'solo' | 'pass_and_play' | 'online';
  readonly slot: 'solo' | 'pass_and_play' | 'online';
  readonly roomCode?: string;
}
