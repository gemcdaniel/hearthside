import { describe, expect, it } from 'vitest';
import {
  countCrownsPlaced,
  createCrownsState,
  findCrownsConflicts,
  reduceCrowns,
} from './reducer';
import { serializeCrownsState, tryDeserializeCrownsState } from './serialization';
import type { CrownsPuzzle } from './types';

function make4x4Puzzle(): CrownsPuzzle {
  return {
    id: 'crowns-test-4',
    difficulty: 'easy',
    size: 4,
    // 4 contiguous 4-cell L/square regions with unique valid placement: (0,1),(1,3),(2,0),(3,2)
    regions: [
      0, 0, 1, 1,
      0, 0, 1, 1,
      2, 2, 3, 3,
      2, 2, 3, 3,
    ],
    seed: 1,
    dailyDate: '2026-12-19',
    engineVersion: '1.0.0',
  };
}

describe('crowns reducer', () => {
  it('cycles cells Empty -> Cross -> Crown -> Empty', () => {
    let state = createCrownsState(make4x4Puzzle());
    state = reduceCrowns(state, { type: 'cycleCell', index: 0, autoCross: false });
    expect(state.cells[0]).toBe('crossed');
    state = reduceCrowns(state, { type: 'cycleCell', index: 0, autoCross: false });
    expect(state.cells[0]).toBe('crown');
    state = reduceCrowns(state, { type: 'cycleCell', index: 0, autoCross: false });
    expect(state.cells[0]).toBe('empty');
  });

  it('auto-crosses peers on crown placement and restores only unshared peers on removal', () => {
    let state = createCrownsState(make4x4Puzzle());
    // Place crown at (0,0) with autoCross=true
    state = reduceCrowns(state, { type: 'setCell', index: 0, value: 'crown', autoCross: true });
    expect(state.cells[1]).toBe('crossed'); // same row & region
    expect(state.cells[4]).toBe('crossed'); // same col & region
    expect(state.cells[5]).toBe('crossed'); // diagonal & region

    // Remove crown at (0,0) -> restores auto-crossed peers back to empty
    state = reduceCrowns(state, { type: 'setCell', index: 0, value: 'empty', autoCross: true });
    expect(state.cells[1]).toBe('empty');
    expect(state.cells[4]).toBe('empty');
    expect(state.cells[5]).toBe('empty');
  });

  it('batches drag-to-cross and never overwrites crowns', () => {
    let state = createCrownsState(make4x4Puzzle());
    state = reduceCrowns(state, { type: 'setCell', index: 0, value: 'crown', autoCross: false });
    state = reduceCrowns(state, {
      type: 'applyDragCross',
      indices: [0, 1, 2],
      target: 'crossed',
    });
    expect(state.cells[0]).toBe('crown');
    expect(state.cells[1]).toBe('crossed');
    expect(state.cells[2]).toBe('crossed');
    expect(state.undoStack.length).toBe(2);
  });

  it('detects row, column, region, and diagonal conflicts', () => {
    const p = make4x4Puzzle();
    const cells = Array<'empty' | 'crossed' | 'crown'>(16).fill('empty');
    cells[5] = 'crown'; // (1,1)
    cells[10] = 'crown'; // (2,2) diagonal touching
    expect(findCrownsConflicts(4, p.regions, cells)).toEqual([5, 10]);
  });

  it('detects victory when size non-conflicting crowns are placed', () => {
    let state = createCrownsState(make4x4Puzzle());
    // Valid 4-crown solution: (0,1)=1, (1,3)=7, (2,0)=8, (3,2)=14
    for (const idx of [1, 7, 8, 14]) {
      state = reduceCrowns(state, { type: 'setCell', index: idx, value: 'crown', autoCross: false });
    }
    expect(countCrownsPlaced(state.cells)).toBe(4);
    expect(state.conflicts).toEqual([]);
    expect(state.status).toBe('won');
  });

  it('round-trips serialization and supports undo', () => {
    let state = createCrownsState(make4x4Puzzle());
    state = reduceCrowns(state, { type: 'setCell', index: 1, value: 'crown', autoCross: false });
    const raw = serializeCrownsState(state);
    const restored = tryDeserializeCrownsState(raw);
    expect(restored?.cells[1]).toBe('crown');
    expect(restored?.puzzleId).toBe('crowns-test-4');

    const undone = reduceCrowns(state, { type: 'undo' });
    expect(undone.cells[1]).toBe('empty');
  });
});
