export type ClearingsDifficulty = 'easy' | 'medium' | 'hard';

export type ClearingsToolMode = 'dig' | 'flag';

export type ClearingsStatus = 'playing' | 'won' | 'lost';

export interface ClearingsPuzzle {
  readonly id: string;
  readonly difficulty: ClearingsDifficulty;
  readonly rows: number;
  readonly cols: number;
  readonly mineCount: number;
  readonly startRow: number;
  readonly startCol: number;
  readonly totalSafe: number;
  readonly mines?: readonly boolean[];
  readonly seed: number;
  readonly dailyDate?: string;
  readonly engineVersion: string;
}

export interface ClearingsRevealResult {
  readonly hitMine: boolean;
  readonly mineIndex?: number;
  readonly newlyRevealed: readonly number[];
  readonly won: boolean;
}

export interface ClearingsState {
  readonly puzzleId: string;
  readonly difficulty: ClearingsDifficulty;
  readonly rows: number;
  readonly cols: number;
  readonly mineCount: number;
  readonly startRow: number;
  readonly startCol: number;
  readonly totalSafe: number;
  readonly isDaily: boolean;
  readonly dailyDate?: string;
  readonly seed: number;
  readonly engineVersion: string;
  readonly mines?: readonly boolean[];
  readonly revealed: readonly boolean[];
  readonly flagged: readonly boolean[];
  readonly adjacentCounts: readonly number[];
  readonly toolMode: ClearingsToolMode;
  readonly hasStarted: boolean;
  readonly hitMineIndex: number | null;
  readonly elapsedMs: number;
  readonly status: ClearingsStatus;
  readonly feedback: string | null;
}
