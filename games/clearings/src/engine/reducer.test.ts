import { describe, expect, it } from 'vitest';
import {
  computeAdjacentCounts,
  countClearingsFlags,
  countClearingsRevealedSafe,
  createClearingsState,
  reduceClearings,
} from './reducer';
import { serializeClearingsState, tryDeserializeClearingsState } from './serialization';
import type { ClearingsPuzzle } from './types';

function makeTestPuzzle(): ClearingsPuzzle {
  // 4x4 with 2 mines at index 15 (3,3) and index 14 (3,2)
  const mines = Array<boolean>(16).fill(false);
  mines[14] = true;
  mines[15] = true;
  return {
    id: 'test-clearings-1',
    difficulty: 'easy',
    rows: 4,
    cols: 4,
    mineCount: 2,
    startRow: 0,
    startCol: 0,
    totalSafe: 14,
    mines,
    seed: 42,
    dailyDate: '2026-12-19',
    engineVersion: '1.0.0',
  };
}

describe('clearings reducer', () => {
  it('computes adjacent counts accurately', () => {
    const puzzle = makeTestPuzzle();
    const counts = computeAdjacentCounts(4, 4, puzzle.mines);
    expect(counts[0]).toBe(0);
    expect(counts[10]).toBe(2); // (2,2) touches (3,2) and (3,3)
    expect(counts[13]).toBe(1); // (3,1) touches (3,2)
    expect(counts[14]).toBe(-1);
    expect(counts[15]).toBe(-1);
  });

  it('gates timer ticks on hasStarted', () => {
    const state = createClearingsState(makeTestPuzzle());
    expect(reduceClearings(state, { type: 'tick', deltaMs: 1000 }).elapsedMs).toBe(0);

    const started = reduceClearings(state, {
      type: 'applyRevealResult',
      result: { hitMine: false, newlyRevealed: [0], won: false },
    });
    expect(started.hasStarted).toBe(true);
    expect(reduceClearings(started, { type: 'tick', deltaMs: 1000 }).elapsedMs).toBe(1000);
  });

  it('toggles flags only on unrevealed cells', () => {
    let state = createClearingsState(makeTestPuzzle());
    state = reduceClearings(state, { type: 'toggleFlag', index: 14 });
    expect(countClearingsFlags(state)).toBe(1);

    state = reduceClearings(state, {
      type: 'applyRevealResult',
      result: { hitMine: false, newlyRevealed: [0], won: false },
    });
    const unchanged = reduceClearings(state, { type: 'toggleFlag', index: 0 });
    expect(unchanged).toBe(state);
  });

  it('auto-flags remaining mines on win', () => {
    const state = createClearingsState(makeTestPuzzle());
    const safeIndices = Array.from({ length: 14 }, (_, i) => i);
    const won = reduceClearings(state, {
      type: 'applyRevealResult',
      result: { hitMine: false, newlyRevealed: safeIndices, won: true },
    });
    expect(won.status).toBe('won');
    expect(countClearingsRevealedSafe(won)).toBe(14);
    expect(won.flagged[14]).toBe(true);
    expect(won.flagged[15]).toBe(true);
    expect(countClearingsFlags(won)).toBe(2);
  });

  it('transitions to lost and records hitMineIndex when a mine is hit', () => {
    const state = createClearingsState(makeTestPuzzle());
    const lost = reduceClearings(state, {
      type: 'applyRevealResult',
      result: { hitMine: true, mineIndex: 15, newlyRevealed: [], won: false },
    });
    expect(lost.status).toBe('lost');
    expect(lost.hitMineIndex).toBe(15);
    expect(lost.revealed[15]).toBe(true);
  });

  it('round-trips state serialization', () => {
    const initial = createClearingsState(makeTestPuzzle(), 'flag');
    const raw = serializeClearingsState(initial);
    const restored = tryDeserializeClearingsState(raw);
    expect(restored).not.toBeNull();
    expect(restored?.puzzleId).toBe(initial.puzzleId);
    expect(restored?.toolMode).toBe('flag');
    expect(restored?.mines).toEqual(initial.mines);
  });
});
