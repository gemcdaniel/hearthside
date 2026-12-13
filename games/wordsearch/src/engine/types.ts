export type WordsearchDifficulty = 'easy' | 'medium' | 'hard';

export type WordsearchPlayType = 'unlimited' | 'daily';

export type WordsearchGameStatus = 'playing' | 'won';

export interface GridCoord {
  readonly row: number;
  readonly col: number;
}

export interface WordsearchSelection {
  readonly start: GridCoord;
  readonly end: GridCoord;
}

export interface WordsearchThemeInfo {
  readonly id: string;
  readonly name: string;
  readonly wordCount: number;
}

export interface WordsearchPlacement {
  readonly word: string;
  readonly start: GridCoord;
  readonly end: GridCoord;
}

export interface WordsearchPuzzle {
  readonly id: string;
  readonly difficulty: WordsearchDifficulty;
  readonly theme: string;
  readonly themeName: string;
  readonly rows: number;
  readonly cols: number;
  readonly grid: readonly string[];
  readonly words: readonly string[];
  readonly placements?: readonly WordsearchPlacement[];
  readonly seed: number;
  readonly dailyDate?: string;
  readonly engineVersion: string;
}

export interface FoundWordEntry {
  readonly word: string;
  readonly startRow: number;
  readonly startCol: number;
  readonly endRow: number;
  readonly endCol: number;
  readonly colorIndex: number;
}

export interface WordsearchState {
  readonly puzzleId: string;
  readonly difficulty: WordsearchDifficulty;
  readonly theme: string;
  readonly themeName: string;
  readonly isDaily: boolean;
  readonly dailyDate?: string;
  readonly rows: number;
  readonly cols: number;
  readonly grid: readonly string[];
  readonly words: readonly string[];
  readonly foundWords: readonly FoundWordEntry[];
  readonly elapsedMs: number;
  readonly status: WordsearchGameStatus;
  readonly lastFoundWord: string | null;
  readonly lastFoundNonce: number;
  readonly feedbackMessage: string | null;
  readonly feedbackNonce: number;
}

export type WordsearchEvent =
  | {
      readonly type: 'recordFoundWord';
      readonly payload: {
        readonly word: string;
        readonly start: GridCoord;
        readonly end: GridCoord;
      };
      readonly timestampMs: number;
    }
  | {
      readonly type: 'rejectSelection';
      readonly payload: { readonly message?: string | null };
      readonly timestampMs: number;
    }
  | {
      readonly type: 'tick';
      readonly payload: { readonly deltaMs: number };
      readonly timestampMs: number;
    }
  | {
      readonly type: 'restoreState';
      readonly payload: { readonly state: WordsearchState };
      readonly timestampMs: number;
    };
