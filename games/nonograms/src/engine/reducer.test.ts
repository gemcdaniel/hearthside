import { describe, expect, it } from 'vitest';
import { evaluateLineClues, verifyNonogramsGrid } from './clues';
import {
  createNonogramsState,
  isWrongFilledCell,
  nonogramsActions,
  reduceNonograms,
} from './reducer';
import { serializeNonogramsState, tryDeserializeNonogramsState } from './serialization';
import { CELL_CROSSED, CELL_FILLED, CELL_UNKNOWN, type NonogramsPuzzle } from './types';

const TEST_3X3_LIKE_5X5: NonogramsPuzzle = {
  id: 'ng-test-5',
  difficulty: 'easy',
  size: 5,
  // Simple L-shape in top-left corner for crisp unit tests
  rowClues: [[1], [1], [0], [0], [0]],
  colClues: [[2], [0], [0], [0], [0]],
  totalFilled: 2,
  title: 'Tiny Line',
  category: 'cozy',
  curated: true,
  solution: [
    true, false, false, false, false,
    true, false, false, false, false,
    false, false, false, false, false,
    false, false, false, false, false,
    false, false, false, false, false,
  ],
  seed: 1,
  engineVersion: '1.0.0',
};

describe('nonograms reducer & clues', () => {
  it('supports fill/cross strokes, batch drag-paint undo, and win detection', () => {
    let state = createNonogramsState(TEST_3X3_LIKE_5X5, { isDaily: true, dailyDate: '2026-12-19' });
    expect(state.status).toBe('playing');

    // Batch drag-paint crossing out row 2
    state = reduceNonograms(state, nonogramsActions.applyStroke([10, 11, 12], CELL_CROSSED));
    expect(state.cells[10]).toBe(CELL_CROSSED);
    expect(state.cells[11]).toBe(CELL_CROSSED);
    expect(state.cells[12]).toBe(CELL_CROSSED);
    expect(state.undoStack).toHaveLength(1);

    // Undo reverts the entire batch in one step
    state = reduceNonograms(state, nonogramsActions.undo());
    expect(state.cells[10]).toBe(CELL_UNKNOWN);
    expect(state.cells[11]).toBe(CELL_UNKNOWN);
    expect(state.undoStack).toHaveLength(0);

    // Flag Wrong Cell detects wrong fill
    state = reduceNonograms(state, nonogramsActions.applyStroke([1], CELL_FILLED, true));
    expect(state.wrongFills).toBe(1);
    expect(isWrongFilledCell(state, 1, true)).toBe(true);
    expect(isWrongFilledCell(state, 1, false)).toBe(false);

    // Clear wrong cell and solve puzzle
    state = reduceNonograms(state, nonogramsActions.applyStroke([1], CELL_UNKNOWN));
    state = reduceNonograms(state, nonogramsActions.applyStroke([0, 5], CELL_FILLED));
    expect(state.status).toBe('won');
    expect(
      verifyNonogramsGrid(state.rowClues, state.colClues, state.cells, state.size),
    ).toBe(true);
  });

  it('evaluates clue dimming accurately for empty, full, and partial lines', () => {
    expect(evaluateLineClues([CELL_CROSSED, CELL_UNKNOWN, CELL_CROSSED], [0])).toEqual([false]);
    expect(evaluateLineClues([CELL_CROSSED, CELL_CROSSED, CELL_CROSSED], [0])).toEqual([true]);
    expect(
      evaluateLineClues([CELL_FILLED, CELL_CROSSED, CELL_FILLED, CELL_FILLED, CELL_UNKNOWN], [1, 2]),
    ).toEqual([true, true]);
    expect(
      evaluateLineClues([CELL_CROSSED, CELL_FILLED, CELL_CROSSED, CELL_UNKNOWN, CELL_UNKNOWN], [1, 1]),
    ).toEqual([true, false]);
  });

  it('round-trips serialized state cleanly', () => {
    let state = createNonogramsState(TEST_3X3_LIKE_5X5, { isDaily: false });
    state = reduceNonograms(state, nonogramsActions.applyStroke([0], CELL_FILLED));
    state = reduceNonograms(state, nonogramsActions.tick(4500));

    const restored = tryDeserializeNonogramsState(serializeNonogramsState(state));
    expect(restored).not.toBeNull();
    expect(restored?.puzzleId).toBe(state.puzzleId);
    expect(restored?.cells[0]).toBe(CELL_FILLED);
    expect(restored?.elapsedMs).toBe(4500);
    expect(restored?.undoStack).toEqual([]);
  });
});
