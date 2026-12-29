import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';

export type ConnectFourBoardSize = 'standard' | 'wide';
export type ConnectFourPhase = 'playing' | 'finished';

export interface ConnectFourCell {
  readonly row: number;
  readonly col: number;
}

export interface ConnectFourOptions {
  readonly boardSize: ConnectFourBoardSize;
  readonly winLength: 4;
}

export interface ConnectFourSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly displayName: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
  readonly avatarId?: string;
  readonly accentColor?: string;
  readonly userId?: string;
}

export interface ConnectFourGameState {
  readonly seed: number;
  readonly options: ConnectFourOptions;
  readonly seats: readonly ConnectFourSeat[];
  readonly cols: number;
  readonly rows: number;
  readonly board: readonly number[];
  readonly turn: number;
  readonly moveCount: number;
  readonly lastMove?: ConnectFourCell;
  readonly winningCells: readonly ConnectFourCell[];
  readonly phase: ConnectFourPhase;
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie?: boolean;
  readonly lastBanner?: string;
  readonly actionSeq: number;
}

export interface ConnectFourSeatSnapshot {
  readonly phase: ConnectFourPhase;
  readonly options: ConnectFourOptions;
  readonly seats: readonly ConnectFourSeat[];
  readonly viewerSeat: number;
  readonly cols: number;
  readonly rows: number;
  readonly board: readonly number[];
  readonly turn: number;
  readonly moveCount: number;
  readonly lastMove?: ConnectFourCell;
  readonly winningCells: readonly ConnectFourCell[];
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie?: boolean;
  readonly lastBanner?: string;
}

export interface ConnectFourAction {
  readonly type: 'drop';
  readonly col: number;
}

export interface ConnectFourSaveState {
  readonly state: ConnectFourGameState;
  readonly history: readonly ConnectFourGameState[];
  readonly options: ConnectFourOptions;
  readonly elapsedMs: number;
}

export interface ConnectFourLaunchMode {
  readonly mode: 'solo' | 'pass_and_play' | 'online';
  readonly slot: 'solo' | 'pass_and_play' | 'online';
  readonly roomCode?: string;
}
