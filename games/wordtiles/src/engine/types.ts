import type { GameEvent } from '@hearthside/game-core';

export type WordtilesMode = '4-letter' | '5-letter' | '6-letter' | 'quordle';
export type WordtilesPlayType = 'standard' | 'daily' | 'challenge';

export type TileState = 'absent' | 'present' | 'correct';
export type KeyboardLetterState = 'unused' | TileState;
export type QuordleKeyQuadrants = readonly [
  KeyboardLetterState,
  KeyboardLetterState,
  KeyboardLetterState,
  KeyboardLetterState,
];
export type WordtilesGameStatus = 'playing' | 'won' | 'lost';

export interface WordtilesPuzzle {
  readonly id: string;
  readonly mode: WordtilesMode;
  readonly wordLength: number;
  readonly boardCount: number;
  readonly maxGuesses: number;
  readonly dailyDate?: string;
  readonly seed: number;
  readonly engineVersion: string;
  readonly targets: readonly string[];
}

export interface EvaluatedGuess {
  readonly word: string;
  readonly states: readonly TileState[];
}

export interface HardModeViolation {
  readonly kind: 'locked_green' | 'missing_yellow';
  readonly position?: number;
  readonly letter: string;
  readonly requiredCount?: number;
  readonly message: string;
}

export interface WordtilesProfileSettings {
  readonly hardMode: boolean;
}

export interface QuordleBoardState {
  readonly index: number;
  readonly target: string;
  readonly rows: readonly EvaluatedGuess[];
  readonly solved: boolean;
  readonly solvedAtGuess: number | null;
}

export interface WordtilesState {
  readonly puzzleId: string;
  readonly mode: WordtilesMode;
  readonly playType: WordtilesPlayType;
  readonly dailyDate?: string;
  readonly wordLength: number;
  readonly boardCount: number;
  readonly maxGuesses: number;
  readonly target: string;
  readonly targets: readonly string[];
  readonly boards: readonly QuordleBoardState[];
  readonly hardMode: boolean;
  readonly guesses: readonly EvaluatedGuess[];
  readonly currentInput: string;
  readonly status: WordtilesGameStatus;
  readonly elapsedMs: number;
  readonly keyboardStates: Readonly<Record<string, KeyboardLetterState>>;
  readonly quordleKeyStates?: Readonly<Record<string, QuordleKeyQuadrants>>;
  readonly errorMessage: string | null;
  readonly errorNonce: number;
  readonly lastCommittedRow: number | null;
  readonly completedAt?: string;
}

export interface CommitQuordleGuessPayload {
  readonly word: string;
  readonly boardStates: readonly (readonly TileState[] | null)[];
}

export type WordtilesTypeLetterEvent = GameEvent<'wt/typeLetter', string>;
export type WordtilesBackspaceEvent = GameEvent<'wt/backspace', null>;
export type WordtilesCommitGuessEvent = GameEvent<'wt/commitGuess', EvaluatedGuess>;
export type WordtilesCommitQuordleGuessEvent = GameEvent<
  'wt/commitQuordleGuess',
  CommitQuordleGuessPayload
>;
export type WordtilesRejectGuessEvent = GameEvent<'wt/rejectGuess', string>;
export type WordtilesClearErrorEvent = GameEvent<'wt/clearError', null>;
export type WordtilesTickTimerEvent = GameEvent<'wt/tickTimer', number>;
export type WordtilesSetHardModeEvent = GameEvent<'wt/setHardMode', boolean>;

export type WordtilesEvent =
  | WordtilesTypeLetterEvent
  | WordtilesBackspaceEvent
  | WordtilesCommitGuessEvent
  | WordtilesCommitQuordleGuessEvent
  | WordtilesRejectGuessEvent
  | WordtilesClearErrorEvent
  | WordtilesTickTimerEvent
  | WordtilesSetHardModeEvent;
