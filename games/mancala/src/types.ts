import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';

export type MancalaPhase = 'playing' | 'finished';

export interface MancalaOptions {
  readonly stonesPerPit: 3 | 4;
  readonly captureRule: boolean;
}

export interface MancalaSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly displayName: string;
  readonly avatarId?: string;
  readonly accentColor?: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
}

export interface MancalaAction {
  readonly type: 'sow';
  readonly pit: number;
}

export interface MancalaGameState {
  readonly seed: number;
  readonly options: MancalaOptions;
  readonly seats: readonly MancalaSeat[];
  readonly pits: readonly number[];
  readonly turn: number;
  readonly phase: MancalaPhase;
  readonly moveCount: number;
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie: boolean;
  readonly extraTurns: readonly number[];
  readonly captures: readonly number[];
  readonly lastPit: number;
  readonly lastSowingSteps?: readonly number[];
  readonly lastExtraTurn: boolean;
  readonly lastCapturePit: number;
  readonly lastCapturedCount: number;
  readonly lastBanner: string;
}

export interface MancalaSeatSnapshot {
  readonly seed: number;
  readonly options: MancalaOptions;
  readonly seats: readonly MancalaSeat[];
  readonly viewerSeat: number;
  readonly pits: readonly number[];
  readonly stores: readonly number[];
  readonly legalPits: readonly number[];
  readonly turn: number;
  readonly phase: MancalaPhase;
  readonly moveCount: number;
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie: boolean;
  readonly extraTurns: readonly number[];
  readonly captures: readonly number[];
  readonly lastPit: number;
  readonly lastSowingSteps?: readonly number[];
  readonly lastExtraTurn: boolean;
  readonly lastCapturePit: number;
  readonly lastCapturedCount: number;
  readonly lastBanner: string;
}

export interface MancalaSaveState {
  readonly state: MancalaGameState;
  readonly history?: readonly MancalaGameState[];
  readonly options: MancalaOptions;
  readonly elapsedMs: number;
}

export interface MancalaLaunchMode {
  readonly mode: 'solo' | 'pass_and_play' | 'online';
  readonly slot: 'solo' | 'pass_and_play' | 'online';
  readonly roomCode?: string;
}
