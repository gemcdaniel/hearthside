import type { SaveSummaryMetadata } from '@hearthside/game-core';
import {
  boardCountForMode,
  isWordtilesMode,
  maxGuessesForMode,
  wordLengthForMode,
} from './daily';
import { deriveKeyboardStates, deriveQuordleKeyboardStates } from './reducer';
import type { EvaluatedGuess, QuordleBoardState, TileState, WordtilesState } from './types';

export const WORDTILES_STATE_SCHEMA_VERSION = 1;

interface SerializedWordtilesState {
  readonly schemaVersion: number;
  readonly puzzleId: string;
  readonly mode: WordtilesState['mode'];
  readonly playType: WordtilesState['playType'];
  readonly dailyDate?: string;
  readonly wordLength: number;
  readonly boardCount?: number;
  readonly maxGuesses: number;
  readonly target: string;
  readonly targets?: readonly string[];
  readonly boards?: readonly QuordleBoardState[];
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
    boardCount: state.boardCount,
    maxGuesses: state.maxGuesses,
    target: state.target,
    targets: state.targets,
    boards: state.boards,
    hardMode: state.hardMode,
    guesses: state.guesses,
    currentInput: state.currentInput,
    status: state.status,
    elapsedMs: state.elapsedMs,
    ...(state.completedAt ? { completedAt: state.completedAt } : {}),
  };
  return JSON.stringify(payload);
}

function parseEvaluatedGuesses(raw: unknown, wordLength: number): EvaluatedGuess[] {
  if (!Array.isArray(raw)) {
    throw new Error('Invalid saved Wordtiles guess history.');
  }
  return raw.map((entry) => {
    if (
      typeof entry !== 'object' ||
      entry === null ||
      typeof (entry as EvaluatedGuess).word !== 'string' ||
      !Array.isArray((entry as EvaluatedGuess).states) ||
      (entry as EvaluatedGuess).states.length !== wordLength ||
      !(entry as EvaluatedGuess).states.every(isTileState)
    ) {
      throw new Error('Invalid saved Wordtiles guess history.');
    }
    const typed = entry as EvaluatedGuess;
    return {
      word: typed.word.toUpperCase(),
      states: [...typed.states],
    };
  });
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
  const boardCount = boardCountForMode(parsed.mode);
  const maxGuesses =
    typeof parsed.maxGuesses === 'number' && parsed.maxGuesses > 0
      ? parsed.maxGuesses
      : maxGuessesForMode(parsed.mode);

  const guesses = parseEvaluatedGuesses(parsed.guesses, wordLength);
  const status =
    parsed.status === 'won' || parsed.status === 'lost' || parsed.status === 'playing'
      ? parsed.status
      : 'playing';

  const targets: string[] =
    Array.isArray(parsed.targets) && parsed.targets.length === boardCount
      ? parsed.targets.map((t) => String(t).toUpperCase())
      : [parsed.target.toUpperCase()];

  let boards: QuordleBoardState[];
  if (Array.isArray(parsed.boards) && parsed.boards.length === boardCount) {
    boards = parsed.boards.map((b, index) => {
      const rows = parseEvaluatedGuesses(b.rows, wordLength);
      const solved = Boolean(b.solved);
      return {
        index,
        target: typeof b.target === 'string' ? b.target.toUpperCase() : (targets[index] ?? ''),
        rows,
        solved,
        solvedAtGuess: typeof b.solvedAtGuess === 'number' ? b.solvedAtGuess : null,
      };
    });
  } else {
    boards = [
      {
        index: 0,
        target: parsed.target.toUpperCase(),
        rows: guesses,
        solved: status === 'won',
        solvedAtGuess: status === 'won' ? guesses.length : null,
      },
    ];
  }

  const isQuordle = parsed.mode === 'quordle';

  return {
    puzzleId: parsed.puzzleId,
    mode: parsed.mode,
    playType: parsed.playType === 'daily' ? 'daily' : 'standard',
    ...(typeof parsed.dailyDate === 'string' ? { dailyDate: parsed.dailyDate } : {}),
    wordLength,
    boardCount,
    maxGuesses,
    target: targets[0] ?? parsed.target.toUpperCase(),
    targets,
    boards,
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
    keyboardStates: isQuordle
      ? deriveKeyboardStates(boards.flatMap((b) => b.rows))
      : deriveKeyboardStates(guesses),
    ...(isQuordle ? { quordleKeyStates: deriveQuordleKeyboardStates(boards) } : {}),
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
