import type { SaveSummaryMetadata } from '@hearthside/game-core';
import { isWordsearchDifficulty } from './daily';
import type { FoundWordEntry, WordsearchState } from './types';

export const WORDSEARCH_STATE_SCHEMA_VERSION = 1;

export interface SerializedWordsearchState {
  readonly schemaVersion: number;
  readonly puzzleId: string;
  readonly difficulty: WordsearchState['difficulty'];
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
  readonly status: WordsearchState['status'];
}

export function extractWordsearchSaveSummary(state: WordsearchState): SaveSummaryMetadata {
  return {
    puzzleId: state.puzzleId,
    completed: state.status === 'won',
    elapsedMs: state.elapsedMs,
    filledCells: state.foundWords.length,
  };
}

export function serializeWordsearchState(state: WordsearchState): string {
  const payload: SerializedWordsearchState = {
    schemaVersion: WORDSEARCH_STATE_SCHEMA_VERSION,
    puzzleId: state.puzzleId,
    difficulty: state.difficulty,
    theme: state.theme,
    themeName: state.themeName,
    isDaily: state.isDaily,
    ...(state.dailyDate ? { dailyDate: state.dailyDate } : {}),
    rows: state.rows,
    cols: state.cols,
    grid: [...state.grid],
    words: [...state.words],
    foundWords: state.foundWords.map((entry) => ({ ...entry })),
    elapsedMs: state.elapsedMs,
    status: state.status,
  };
  return JSON.stringify(payload);
}

function parseFoundWordEntry(raw: unknown, rows: number, cols: number): FoundWordEntry | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const r = raw as Record<string, unknown>;
  if (
    typeof r.word !== 'string' ||
    typeof r.startRow !== 'number' ||
    typeof r.startCol !== 'number' ||
    typeof r.endRow !== 'number' ||
    typeof r.endCol !== 'number' ||
    typeof r.colorIndex !== 'number'
  ) {
    return null;
  }
  if (
    r.startRow < 0 ||
    r.startRow >= rows ||
    r.endRow < 0 ||
    r.endRow >= rows ||
    r.startCol < 0 ||
    r.startCol >= cols ||
    r.endCol < 0 ||
    r.endCol >= cols
  ) {
    return null;
  }
  return {
    word: r.word.toUpperCase(),
    startRow: Math.trunc(r.startRow),
    startCol: Math.trunc(r.startCol),
    endRow: Math.trunc(r.endRow),
    endCol: Math.trunc(r.endCol),
    colorIndex: Math.max(0, Math.trunc(r.colorIndex)),
  };
}

export function tryDeserializeWordsearchState(raw: unknown): WordsearchState | null {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const r = parsed as Record<string, unknown>;
  if (
    r.schemaVersion !== WORDSEARCH_STATE_SCHEMA_VERSION ||
    typeof r.puzzleId !== 'string' ||
    !isWordsearchDifficulty(r.difficulty) ||
    typeof r.theme !== 'string' ||
    typeof r.themeName !== 'string' ||
    typeof r.isDaily !== 'boolean' ||
    typeof r.rows !== 'number' ||
    typeof r.cols !== 'number' ||
    !Array.isArray(r.grid) ||
    !Array.isArray(r.words) ||
    !Array.isArray(r.foundWords)
  ) {
    return null;
  }

  const rows = Math.trunc(r.rows);
  const cols = Math.trunc(r.cols);
  if (rows <= 0 || cols <= 0 || r.grid.length !== rows) {
    return null;
  }
  const grid: string[] = [];
  for (const rowVal of r.grid) {
    if (typeof rowVal !== 'string' || rowVal.length !== cols) {
      return null;
    }
    grid.push(rowVal.toUpperCase());
  }

  const words: string[] = [];
  for (const wordVal of r.words) {
    if (typeof wordVal !== 'string' || wordVal.length === 0) {
      return null;
    }
    words.push(wordVal.toUpperCase());
  }

  const foundWords: FoundWordEntry[] = [];
  for (const entryRaw of r.foundWords) {
    const parsedEntry = parseFoundWordEntry(entryRaw, rows, cols);
    if (!parsedEntry) {
      return null;
    }
    foundWords.push(parsedEntry);
  }

  const status = r.status === 'won' ? 'won' : 'playing';
  const elapsedMs =
    typeof r.elapsedMs === 'number' && Number.isFinite(r.elapsedMs) && r.elapsedMs >= 0
      ? r.elapsedMs
      : 0;
  const dailyDate = typeof r.dailyDate === 'string' && r.dailyDate ? r.dailyDate : undefined;

  return {
    puzzleId: r.puzzleId,
    difficulty: r.difficulty,
    theme: r.theme,
    themeName: r.themeName,
    isDaily: r.isDaily,
    ...(dailyDate ? { dailyDate } : {}),
    rows,
    cols,
    grid,
    words,
    foundWords,
    elapsedMs,
    status,
    lastFoundWord: null,
    lastFoundNonce: 0,
    feedbackMessage: null,
    feedbackNonce: 0,
  };
}

export function deserializeWordsearchState(raw: string): WordsearchState {
  const state = tryDeserializeWordsearchState(raw);
  if (!state) {
    throw new Error('Invalid serialized Word Search state.');
  }
  return state;
}
