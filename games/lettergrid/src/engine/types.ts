export type LettergridDifficulty = 'easy' | 'hard';

export type LettergridPlayType = 'unlimited' | 'daily';

export type LettergridStatus = 'playing' | 'paused' | 'finished';

export type LettergridFeedbackTone = 'success' | 'info' | 'error';

export interface CellCoord {
  readonly row: number;
  readonly col: number;
}

export interface SolvedWord {
  readonly word: string;
  readonly score: number;
  readonly path: readonly CellCoord[];
}

export interface FoundLettergridWord {
  readonly word: string;
  readonly score: number;
  readonly path: readonly CellCoord[];
}

export interface LettergridFeedback {
  readonly message: string;
  readonly tone: LettergridFeedbackTone;
  readonly nonce: number;
}

export interface LettergridPuzzle {
  readonly id: string;
  readonly difficulty: LettergridDifficulty;
  readonly size: number;
  readonly minWordLen: number;
  readonly durationSec: number;
  readonly cells: readonly string[];
  readonly totalWords: number;
  readonly maxScore: number;
  readonly seed: number;
  readonly dailyDate?: string;
  readonly engineVersion: string;
}

export interface LettergridState {
  readonly puzzleId: string;
  readonly difficulty: LettergridDifficulty;
  readonly isDaily: boolean;
  readonly dailyDate?: string;
  readonly size: number;
  readonly minWordLen: number;
  readonly durationSec: number;
  readonly cells: readonly string[];
  readonly totalWords: number;
  readonly maxScore: number;
  readonly remainingMs: number;
  readonly foundWords: readonly FoundLettergridWord[];
  readonly score: number;
  readonly status: LettergridStatus;
  readonly lastFeedback: LettergridFeedback | null;
}

export type LettergridEvent =
  | {
      readonly type: 'tick';
      readonly payload: { readonly deltaMs: number };
      readonly timestampMs: number;
    }
  | {
      readonly type: 'recordFoundWord';
      readonly payload: {
        readonly word: string;
        readonly score: number;
        readonly path: readonly CellCoord[];
      };
      readonly timestampMs: number;
    }
  | {
      readonly type: 'setFeedback';
      readonly payload: {
        readonly message: string;
        readonly tone: LettergridFeedbackTone;
      };
      readonly timestampMs: number;
    }
  | {
      readonly type: 'clearFeedback';
      readonly payload: Record<string, never>;
      readonly timestampMs: number;
    }
  | {
      readonly type: 'pause';
      readonly payload: Record<string, never>;
      readonly timestampMs: number;
    }
  | {
      readonly type: 'resume';
      readonly payload: Record<string, never>;
      readonly timestampMs: number;
    }
  | {
      readonly type: 'finishEarly';
      readonly payload: Record<string, never>;
      readonly timestampMs: number;
    };
