import type { SaveSummaryMetadata } from '@hearthside/game-core';
import { countFilledCells } from './reducer';
import { CELL_CROSSED, CELL_FILLED, CELL_UNKNOWN, type NonogramsCell, type NonogramsState } from './types';

export const NONOGRAMS_STATE_SCHEMA_VERSION = 1;

export function serializeNonogramsState(state: NonogramsState): string {
  return JSON.stringify({
    v: NONOGRAMS_STATE_SCHEMA_VERSION,
    puzzleId: state.puzzleId,
    difficulty: state.difficulty,
    size: state.size,
    isDaily: state.isDaily,
    dailyDate: state.dailyDate,
    title: state.title,
    category: state.category,
    curated: state.curated,
    rowClues: state.rowClues,
    colClues: state.colClues,
    totalFilled: state.totalFilled,
    solution: state.solution,
    cells: state.cells,
    toolMode: state.toolMode,
    elapsedMs: state.elapsedMs,
    wrongFills: state.wrongFills,
    status: state.status,
  });
}

function isValidCell(v: unknown): v is NonogramsCell {
  return v === CELL_UNKNOWN || v === CELL_FILLED || v === CELL_CROSSED;
}

export function tryDeserializeNonogramsState(raw: unknown): NonogramsState | null {
  if (typeof raw !== 'string' || raw.length === 0) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      parsed.v !== NONOGRAMS_STATE_SCHEMA_VERSION ||
      typeof parsed.puzzleId !== 'string' ||
      (parsed.difficulty !== 'easy' &&
        parsed.difficulty !== 'medium' &&
        parsed.difficulty !== 'hard') ||
      (parsed.size !== 5 && parsed.size !== 10 && parsed.size !== 15) ||
      !Array.isArray(parsed.rowClues) ||
      !Array.isArray(parsed.colClues) ||
      !Array.isArray(parsed.cells)
    ) {
      return null;
    }

    const size = parsed.size;
    if (parsed.cells.length !== size * size || !parsed.cells.every(isValidCell)) {
      return null;
    }

    return {
      puzzleId: parsed.puzzleId,
      difficulty: parsed.difficulty,
      size,
      isDaily: Boolean(parsed.isDaily),
      ...(typeof parsed.dailyDate === 'string' ? { dailyDate: parsed.dailyDate } : {}),
      ...(typeof parsed.title === 'string' ? { title: parsed.title } : {}),
      ...(typeof parsed.category === 'string' ? { category: parsed.category } : {}),
      ...(typeof parsed.curated === 'boolean' ? { curated: parsed.curated } : {}),
      rowClues: parsed.rowClues as number[][],
      colClues: parsed.colClues as number[][],
      totalFilled: typeof parsed.totalFilled === 'number' ? parsed.totalFilled : 0,
      ...(Array.isArray(parsed.solution) ? { solution: parsed.solution as boolean[] } : {}),
      cells: parsed.cells,
      toolMode: parsed.toolMode === 'cross' ? 'cross' : 'fill',
      undoStack: [],
      elapsedMs: typeof parsed.elapsedMs === 'number' && parsed.elapsedMs >= 0 ? parsed.elapsedMs : 0,
      wrongFills: typeof parsed.wrongFills === 'number' && parsed.wrongFills >= 0 ? parsed.wrongFills : 0,
      status: parsed.status === 'won' ? 'won' : 'playing',
      lastFeedback: null,
    };
  } catch {
    return null;
  }
}

export function extractNonogramsSaveSummary(state: NonogramsState): SaveSummaryMetadata {
  return {
    puzzleId: state.puzzleId,
    completed: state.status === 'won',
    elapsedMs: Math.round(state.elapsedMs),
    filledCells: countFilledCells(state.cells),
  };
}
