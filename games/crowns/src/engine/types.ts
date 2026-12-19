export type CrownsDifficulty = 'easy' | 'medium' | 'hard';

export type CrownsCell = 'empty' | 'crossed' | 'crown';

export type CrownsStatus = 'playing' | 'won';

export interface CrownsPuzzle {
  readonly id: string;
  readonly difficulty: CrownsDifficulty;
  readonly size: number;
  readonly regions: readonly number[];
  readonly solution?: readonly number[];
  readonly seed: number;
  readonly dailyDate?: string;
  readonly engineVersion: string;
}

export interface CrownsProfileSettings {
  readonly autoCross: boolean;
  readonly highlightConflicts: boolean;
}

export interface CrownsUndoEntry {
  readonly cells: readonly CrownsCell[];
  readonly autoCrossedBy: readonly (readonly number[])[];
}

export interface CrownsState {
  readonly puzzleId: string;
  readonly difficulty: CrownsDifficulty;
  readonly size: number;
  readonly isDaily: boolean;
  readonly dailyDate?: string;
  readonly seed: number;
  readonly engineVersion: string;
  readonly regions: readonly number[];
  readonly cells: readonly CrownsCell[];
  /**
   * Maps cell index -> list of crown indices that auto-crossed that cell.
   * Empty array means the cell was crossed manually (or is not crossed).
   */
  readonly autoCrossedBy: readonly (readonly number[])[];
  readonly conflicts: readonly number[];
  readonly undoStack: readonly CrownsUndoEntry[];
  readonly elapsedMs: number;
  readonly status: CrownsStatus;
  readonly feedback: string | null;
}
