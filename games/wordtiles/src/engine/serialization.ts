import type { SaveSummaryMetadata } from '@hearthside/game-core';
import { isWordtilesMode, wordLengthForMode } from './daily';
import { deriveKeyboardStates } from './reducer';
import type { EvaluatedGuess, TileState, WordtilesState } from './types';

export const WORDTILES_STATE_SCHEMA_VERSION = 1;

interface SerializedWordtilesState {
  readonly schemaVersion: number;
  readonly puzzleId: string;
  readonly mode: WordtilesState['mode'];
  readonly playType: WordtilesState['playType'];
  readonly dailyDate?: string;
  readonly wordLength: number;
  readonly maxGuesses: number;
  readonly target: string;
  readonly hardMode: boolean;
  readonly guesses: readonly EvaluatedGuess[];
  readonly currentInput: string;
  readonly status: WordtilesState['status'];
  readonly elapsedMs: number;
  readonly completedAt?: string;
}

function isTileState(value: unknown): value is TileState {
  return value === 'absent' || value === 'present' || value === 'correct';
}

export function serializeWordtilesState(state: WordtilesState): string {
  const payload: SerializedWordtilesState = {
    schemaVersion: WORDTILES_STATE_SCHEMA_VERSION,
    puzzleId: state.puzzleId,
    mode: state.mode,
    playType: state.playType,
    ...(state.dailyDate ? { dailyDate: state.dailyDate } : {}),
    wordLength: state.wordLength,
    maxGuesses: state.maxGuesses,
    target: state.target,
    hardMode: state.hardMode,
    guesses: state.guesses,
    currentInput: state.currentInput,
    status: state.status,
    elapsedMs: state.elapsedMs,
    ...(state.completedAt ? { completedAt: state.completedAt } : {}),
  };
  return JSON.stringify(payload);
}

export function deserializeWordtilesState(raw: string): WordtilesState {
  const parsed = JSON.parse(raw) as Partial<SerializedWordtilesState>;
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    parsed.schemaVersion !== WORDTILES_STATE_SCHEMA_VERSION ||
    typeof parsed.puzzleId !== 'string' ||
    !isWordtilesMode(parsed.mode) ||
    typeof parsed.target !== 'string' ||
    !Array.isArray(parsed.guesses)
  ) {
    throw new Error('Invalid saved Wordtiles state.');
  }

  const wordLength =
    typeof parsed.wordLength === 'number' && parsed.wordLength >= 4 && parsed.wordLength <= 6
      ? parsed.wordLength
      : wordLengthForMode(parsed.mode);

  const guesses: EvaluatedGuess[] = parsed.guesses.map((entry) => {
    if (
      typeof entry !== 'object' ||
      entry === null ||
      typeof entry.word !== 'string' ||
      !Array.isArray(entry.states) ||
      entry.states.length !== wordLength ||
      !entry.states.every(isTileState)
    ) {
      throw new Error('Invalid saved Wordtiles guess history.');
    }
    return {
      word: entry.word.toUpperCase(),
      states: [...entry.states],
    };
  });

  const status =
    parsed.status === 'won' || parsed.status === 'lost' || parsed.status === 'playing'
      ? parsed.status
      : 'playing';

  return {
    puzzleId: parsed.puzzleId,
    mode: parsed.mode,
    playType: parsed.playType === 'daily' ? 'daily' : 'standard',
    ...(typeof parsed.dailyDate === 'string' ? { dailyDate: parsed.dailyDate } : {}),
    wordLength,
    maxGuesses:
      typeof parsed.maxGuesses === 'number' && parsed.maxGuesses > 0 ? parsed.maxGuesses : 6,
    target: parsed.target.toUpperCase(),
    hardMode: Boolean(parsed.hardMode),
    guesses,
    currentInput:
      typeof parsed.currentInput === 'string'
        ? parsed.currentInput.toUpperCase().slice(0, wordLength)
        : '',
    status,
    elapsedMs:
      typeof parsed.elapsedMs === 'number' && Number.isFinite(parsed.elapsedMs)
        ? Math.max(0, parsed.elapsedMs)
        : 0,
    keyboardStates: deriveKeyboardStates(guesses),
    errorMessage: null,
    errorNonce: 0,
    lastCommittedRow: null,
    ...(typeof parsed.completedAt === 'string' ? { completedAt: parsed.completedAt } : {}),
  };
}

export function extractWordtilesSaveSummary(state: WordtilesState): SaveSummaryMetadata {
  return {
    puzzleId: state.puzzleId,
    completed: state.status !== 'playing',
    elapsedMs: state.elapsedMs,
    filledCells: state.guesses.length,
  };
}
