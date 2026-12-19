export type NonogramsDifficulty = 'easy' | 'medium' | 'hard';

/** 0 = unknown/empty, 1 = filled, 2 = crossed out (X) — matches Go CellState. */
export type NonogramsCell = 0 | 1 | 2;

export const CELL_UNKNOWN: NonogramsCell = 0;
export const CELL_FILLED: NonogramsCell = 1;
export const CELL_CROSSED: NonogramsCell = 2;

export type NonogramsToolMode = 'fill' | 'cross';
export type NonogramsStatus = 'playing' | 'won';

export interface NonogramsPuzzle {
  readonly id: string;
  readonly difficulty: NonogramsDifficulty;
  readonly size: number;
  readonly rowClues: readonly (readonly number[])[];
  readonly colClues: readonly (readonly number[])[];
  readonly totalFilled: number;
  readonly title?: string;
  readonly category?: string;
  readonly curated?: boolean;
  readonly solution?: readonly boolean[];
  readonly seed: number;
  readonly dailyDate?: string;
  readonly engineVersion: string;
}

export interface NonogramsProfileSettings {
  readonly flagWrongCell: boolean;
}

export interface NonogramsFeedback {
  readonly message: string;
  readonly tone: 'info' | 'success' | 'error';
  readonly nonce: number;
}

export interface NonogramsState {
  readonly puzzleId: string;
  readonly difficulty: NonogramsDifficulty;
  readonly size: number;
  readonly isDaily: boolean;
  readonly dailyDate?: string;
  readonly title?: string;
  readonly category?: string;
  readonly curated?: boolean;
  readonly rowClues: readonly (readonly number[])[];
  readonly colClues: readonly (readonly number[])[];
  readonly totalFilled: number;
  readonly solution?: readonly boolean[];
  readonly cells: readonly NonogramsCell[];
  readonly toolMode: NonogramsToolMode;
  readonly undoStack: readonly (readonly NonogramsCell[])[];
  readonly elapsedMs: number;
  readonly wrongFills: number;
  readonly status: NonogramsStatus;
  readonly lastFeedback: NonogramsFeedback | null;
}

export interface NonogramsLaunchInfo {
  readonly playType: 'daily' | 'practice';
  readonly difficulty: NonogramsDifficulty;
  readonly dailyDate?: string;
  readonly slot: string;
}
