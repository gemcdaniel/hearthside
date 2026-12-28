import type { Suit } from '@hearthside/card-table';

export type SolitaireScoringMode = 'standard' | 'vegas';
export type SolitairePhase = 'playing' | 'won';
export type SolitaireZone = 'stock' | 'waste' | 'tableau' | 'foundation';

export const FOUNDATION_SUITS: readonly Suit[] = ['S', 'H', 'C', 'D'];

export interface SolitaireOptions {
  readonly drawCount: 1 | 3;
  readonly scoringMode: SolitaireScoringMode;
  readonly winnable: boolean;
  readonly vegasPasses?: number;
}

export interface SolitaireTableauCard {
  readonly card: string;
  readonly faceUp: boolean;
}

export interface SolitaireMoveRef {
  readonly fromZone: SolitaireZone;
  readonly fromIndex: number;
  readonly cardIndex: number;
  readonly toZone: SolitaireZone;
  readonly toIndex: number;
}

export interface SolitaireUndoFrame {
  readonly tableau: readonly (readonly SolitaireTableauCard[])[];
  readonly foundations: readonly (readonly string[])[];
  readonly stock: readonly string[];
  readonly waste: readonly string[];
  readonly wasteVisible: number;
  readonly score: number;
  readonly moves: number;
  readonly recycles: number;
  readonly phase: SolitairePhase;
  readonly lastMove?: SolitaireMoveRef;
}

export interface SolitaireGameState {
  readonly seed: number;
  readonly dailyDate?: string;
  readonly options: SolitaireOptions;
  readonly tableau: readonly (readonly SolitaireTableauCard[])[];
  readonly foundations: readonly (readonly string[])[];
  readonly stock: readonly string[];
  readonly waste: readonly string[];
  readonly wasteVisible: number;
  readonly score: number;
  readonly moves: number;
  readonly recycles: number;
  readonly maxRecycles: number;
  readonly phase: SolitairePhase;
  readonly canAutoComplete: boolean;
  readonly canRecycle: boolean;
  readonly lastMove?: SolitaireMoveRef;
  readonly history: readonly SolitaireUndoFrame[];
  readonly lastBanner: string;
}

export interface SolitaireAction {
  readonly type: 'draw' | 'move' | 'smart_move' | 'undo' | 'auto_step';
  readonly fromZone?: 'waste' | 'tableau' | 'foundation';
  readonly fromIndex?: number;
  readonly cardIndex?: number;
  readonly toZone?: 'tableau' | 'foundation';
  readonly toIndex?: number;
}

export interface SolitaireHint {
  readonly action: SolitaireAction;
  readonly description: string;
  readonly fromZone: SolitaireZone;
  readonly fromIndex: number;
  readonly cardIndex: number;
  readonly toZone: SolitaireZone;
  readonly toIndex: number;
  readonly card?: string;
}

export interface SolitaireSaveState {
  readonly state: SolitaireGameState;
  readonly elapsedMs: number;
  readonly usedAutoComplete?: boolean;
}

export interface SolitaireStats {
  readonly gamesPlayed: number;
  readonly wins: number;
  readonly bestTimeMs: number | null;
  readonly fewestMoves: number | null;
  readonly highScore: number;
  readonly dailyStreak: number;
  readonly bestDailyStreak: number;
  readonly lastDailyDate: string;
  readonly solvedDailyDates: readonly string[];
}

export interface SolitaireLaunchMode {
  readonly mode: 'solo' | 'daily';
  readonly slot: string;
  readonly dailyDate?: string;
}
