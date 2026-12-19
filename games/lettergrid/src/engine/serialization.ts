import type { SaveSummaryMetadata } from '@hearthside/game-core';
import { isLettergridDifficulty, isValidDateKey } from './daily';
import type { CellCoord, FoundLettergridWord, LettergridState, LettergridStatus } from './types';

export const LETTERGRID_STATE_SCHEMA_VERSION = 1;

function isValidCoord(raw: unknown, size: number): raw is CellCoord {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const r = raw as Record<string, unknown>;
  return (
    typeof r.row === 'number' &&
    typeof r.col === 'number' &&
    Number.isInteger(r.row) &&
    Number.isInteger(r.col) &&
    r.row >= 0 &&
    r.row < size &&
    r.col >= 0 &&
    r.col < size
  );
}

function isValidStatus(raw: unknown): raw is LettergridStatus {
  return raw === 'playing' || raw === 'paused' || raw === 'finished';
}

export function serializeLettergridState(state: LettergridState): string {
  return JSON.stringify(state);
}

export function deserializeLettergridState(raw: string): LettergridState {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Invalid Lettergrid save payload.');
  }
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.puzzleId !== 'string' || obj.puzzleId.trim() === '') {
    throw new Error('Missing Lettergrid puzzleId.');
  }
  if (typeof obj.difficulty !== 'string' || !isLettergridDifficulty(obj.difficulty)) {
    throw new Error('Invalid Lettergrid difficulty.');
  }
  const size = typeof obj.size === 'number' && (obj.size === 4 || obj.size === 5) ? obj.size : 0;
  if (size === 0) {
    throw new Error('Invalid Lettergrid board size.');
  }
  if (!Array.isArray(obj.cells) || obj.cells.length !== size * size) {
    throw new Error('Invalid Lettergrid cells array.');
  }
  const cells: string[] = [];
  for (const item of obj.cells) {
    if (typeof item !== 'string' || (!/^[A-Z]$/.test(item) && item !== 'QU')) {
      throw new Error('Invalid Lettergrid cell value.');
    }
    cells.push(item);
  }
  const minWordLen =
    typeof obj.minWordLen === 'number' && Number.isInteger(obj.minWordLen) && obj.minWordLen >= 3
      ? obj.minWordLen
      : size === 5
        ? 4
        : 3;
  const durationSec =
    typeof obj.durationSec === 'number' && Number.isFinite(obj.durationSec) && obj.durationSec > 0
      ? Math.floor(obj.durationSec)
      : size === 5
        ? 180
        : 120;
  const remainingMs =
    typeof obj.remainingMs === 'number' && Number.isFinite(obj.remainingMs) && obj.remainingMs >= 0
      ? Math.min(durationSec * 1000, obj.remainingMs)
      : durationSec * 1000;

  const foundWords: FoundLettergridWord[] = [];
  if (Array.isArray(obj.foundWords)) {
    for (const item of obj.foundWords) {
      if (typeof item !== 'object' || item === null) {
        continue;
      }
      const w = item as Record<string, unknown>;
      if (
        typeof w.word === 'string' &&
        typeof w.score === 'number' &&
        Number.isFinite(w.score) &&
        w.score > 0 &&
        Array.isArray(w.path)
      ) {
        const path = w.path.filter((c): c is CellCoord => isValidCoord(c, size));
        foundWords.push({
          word: w.word.toUpperCase(),
          score: Math.floor(w.score),
          path,
        });
      }
    }
  }

  const score = foundWords.reduce((sum, entry) => sum + entry.score, 0);
  const status: LettergridStatus = isValidStatus(obj.status)
    ? remainingMs === 0
      ? 'finished'
      : obj.status
    : 'playing';
  const isDaily = Boolean(obj.isDaily);
  const dailyDate =
    typeof obj.dailyDate === 'string' && isValidDateKey(obj.dailyDate) ? obj.dailyDate : undefined;

  return {
    puzzleId: obj.puzzleId,
    difficulty: obj.difficulty,
    isDaily,
    ...(dailyDate ? { dailyDate } : {}),
    size,
    minWordLen,
    durationSec,
    cells,
    totalWords:
      typeof obj.totalWords === 'number' && Number.isFinite(obj.totalWords) && obj.totalWords >= 0
        ? Math.floor(obj.totalWords)
        : 0,
    maxScore:
      typeof obj.maxScore === 'number' && Number.isFinite(obj.maxScore) && obj.maxScore >= 0
        ? Math.floor(obj.maxScore)
        : 0,
    remainingMs,
    foundWords,
    score,
    status,
    lastFeedback: null,
  };
}

export function tryDeserializeLettergridState(raw: unknown): LettergridState | null {
  if (typeof raw !== 'string') {
    return null;
  }
  try {
    return deserializeLettergridState(raw);
  } catch {
    return null;
  }
}

export function extractLettergridSaveSummary(state: LettergridState): SaveSummaryMetadata {
  const elapsedMs = Math.max(0, state.durationSec * 1000 - state.remainingMs);
  return {
    puzzleId: state.puzzleId,
    completed: state.status === 'finished',
    elapsedMs: Math.round(elapsedMs),
    filledCells: state.foundWords.length,
  };
}
