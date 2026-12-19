import { describe, expect, it } from 'vitest';
import { createLettergridState, lettergridActions, reduceLettergrid } from './reducer';
import {
  deserializeLettergridState,
  extractLettergridSaveSummary,
  serializeLettergridState,
} from './serialization';
import type { LettergridPuzzle } from './types';

const TEST_PUZZLE: LettergridPuzzle = {
  id: 'lettergrid:test:easy:1',
  difficulty: 'easy',
  size: 4,
  minWordLen: 3,
  durationSec: 120,
  cells: [
    'QU', 'E', 'S', 'T',
    'I', 'E', 'T', 'I',
    'T', 'N', 'O', 'O',
    'C', 'A', 'T', 'N',
  ],
  totalWords: 30,
  maxScore: 55,
  seed: 1,
  engineVersion: '1.0.0',
};

describe('Lettergrid reducer and serialization', () => {
  it('scores valid words, rejects duplicates, handles pause/resume, and expires cleanly', () => {
    let state = createLettergridState(TEST_PUZZLE, { isDaily: false });
    expect(state.remainingMs).toBe(120_000);

    state = reduceLettergrid(
      state,
      lettergridActions.recordFoundWord('QUEST', 2, [
        { row: 0, col: 0 },
        { row: 0, col: 1 },
        { row: 0, col: 2 },
        { row: 0, col: 3 },
      ]),
    );
    expect(state.score).toBe(2);
    expect(state.foundWords).toHaveLength(1);
    expect(state.lastFeedback?.message).toBe('QUEST +2 pts');

    // Duplicate rejected without adding points
    state = reduceLettergrid(
      state,
      lettergridActions.recordFoundWord('quest', 2, [{ row: 0, col: 0 }]),
    );
    expect(state.score).toBe(2);
    expect(state.foundWords).toHaveLength(1);
    expect(state.lastFeedback?.message).toBe('Already found');

    // Pause stops timer ticks
    state = reduceLettergrid(state, lettergridActions.pause());
    expect(state.status).toBe('paused');
    state = reduceLettergrid(state, lettergridActions.tick(50_000));
    expect(state.remainingMs).toBe(120_000);

    // Resume and tick to expiry -> finished
    state = reduceLettergrid(state, lettergridActions.resume());
    state = reduceLettergrid(state, lettergridActions.tick(125_000));
    expect(state.remainingMs).toBe(0);
    expect(state.status).toBe('finished');
    expect(state.lastFeedback?.message).toBe("Time's up!");
  });

  it('round-trips serialized state and extracts save summary', () => {
    let state = createLettergridState(TEST_PUZZLE, { isDaily: true, dailyDate: '2026-12-19' });
    state = reduceLettergrid(state, lettergridActions.tick(15_000));
    state = reduceLettergrid(
      state,
      lettergridActions.recordFoundWord('QUIT', 1, [
        { row: 0, col: 0 },
        { row: 1, col: 0 },
        { row: 2, col: 0 },
      ]),
    );

    const raw = serializeLettergridState(state);
    const restored = deserializeLettergridState(raw);
    expect(restored.puzzleId).toBe(TEST_PUZZLE.id);
    expect(restored.score).toBe(1);
    expect(restored.remainingMs).toBe(105_000);
    expect(restored.dailyDate).toBe('2026-12-19');

    const summary = extractLettergridSaveSummary(restored);
    expect(summary).toEqual({
      puzzleId: TEST_PUZZLE.id,
      completed: false,
      elapsedMs: 15_000,
      filledCells: 1,
    });
  });
});
