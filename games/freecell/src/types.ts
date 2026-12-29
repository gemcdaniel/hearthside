export type FreeCellPile = 'cascade' | 'freecell' | 'foundation';

export interface FreeCellMove {
  readonly fromPile: FreeCellPile;
  readonly fromIndex: number;
  readonly cardIndex: number;
  readonly toPile: FreeCellPile;
  readonly toIndex: number;
}

export interface FreeCellAutoMoveStep {
  readonly fromPile: FreeCellPile;
  readonly fromIndex: number;
  readonly toIndex: number;
  readonly card: string;
}

export interface FreeCellHint {
  readonly move: FreeCellMove;
  readonly reason: string;
  readonly card: string;
}

export interface FreeCellGameState {
  readonly seed: number;
  readonly dealNumber: number;
  readonly dailyDate?: string;
  readonly foundationSuits: readonly string[];
  readonly cascades: readonly (readonly string[])[];
  readonly freeCells: readonly (string | null)[];
  readonly foundations: readonly (readonly string[])[];
  readonly moves: number;
  readonly safeAutoMove: boolean;
  readonly won: boolean;
  readonly autoCompleted: boolean;
  readonly canAutoComplete: boolean;
  readonly undoDepth: number;
  readonly maxSupermove: number;
  readonly lastAutoMoved: readonly FreeCellAutoMoveStep[];
  readonly lastMessage?: string;
}

export interface FreeCellSnapshotBundle {
  readonly state: FreeCellGameState;
  readonly saved: string;
}

export interface FreeCellLaunchMode {
  readonly mode: 'freeplay' | 'daily';
  readonly slot: string;
  readonly dailyDate?: string;
}

export interface FreeCellSaveState {
  readonly saved: string;
  readonly state: FreeCellGameState;
  readonly elapsedMs: number;
  readonly dailyDate?: string;
  readonly matchId: string;
}

export interface FreeCellStats {
  readonly gamesPlayed: number;
  readonly wins: number;
  readonly bestTimeMs?: number;
  readonly fewestMoves?: number;
  readonly dailyStreak: number;
  readonly bestDailyStreak: number;
  readonly lastDailyDate?: string;
  readonly dailySolvedDates: readonly string[];
}
