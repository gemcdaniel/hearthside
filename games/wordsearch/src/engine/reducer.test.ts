import { describe, expect, it } from 'vitest';
import { createWordsearchState, reduceWordsearch, wordsearchActions } from './reducer';
import {
  deserializeWordsearchState,
  extractWordsearchSaveSummary,
  serializeWordsearchState,
} from './serialization';
import type { WordsearchPuzzle } from './types';

const SAMPLE_PUZZLE: WordsearchPuzzle = {
  id: 'ws-test-1',
  difficulty: 'easy',
  theme: 'animals',
  themeName: 'Animals',
  rows: 4,
  cols: 4,
  grid: ['CATX', 'DOGX', 'XXXX', 'XXXX'],
  words: ['CAT', 'DOG'],
  seed: 42,
  engineVersion: '1.0.0',
};

describe('Word Search reducer & serialization', () => {
  it('records found words with deterministic color indices, ignores duplicates/non-targets, and detects win', () => {
    let state = createWordsearchState(SAMPLE_PUZZLE, { isDaily: false });
    expect(state.status).toBe('playing');
    expect(state.foundWords).toHaveLength(0);

    // Non-target ignored
    state = reduceWordsearch(
      state,
      wordsearchActions.recordFoundWord('FOX', { row: 0, col: 0 }, { row: 0, col: 2 }),
    );
    expect(state.foundWords).toHaveLength(0);

    // First valid word
    state = reduceWordsearch(
      state,
      wordsearchActions.recordFoundWord('cat', { row: 0, col: 0 }, { row: 0, col: 2 }),
    );
    expect(state.foundWords).toHaveLength(1);
    expect(state.foundWords[0]?.word).toBe('CAT');
    expect(state.foundWords[0]?.colorIndex).toBe(0);
    expect(state.status).toBe('playing');

    // Duplicate ignored
    state = reduceWordsearch(
      state,
      wordsearchActions.recordFoundWord('CAT', { row: 0, col: 0 }, { row: 0, col: 2 }),
    );
    expect(state.foundWords).toHaveLength(1);

    // Elapsed tick
    state = reduceWordsearch(state, wordsearchActions.tick(12_000));
    expect(state.elapsedMs).toBe(12_000);

    // Second valid word -> won
    state = reduceWordsearch(
      state,
      wordsearchActions.recordFoundWord('DOG', { row: 1, col: 0 }, { row: 1, col: 2 }),
    );
    expect(state.foundWords).toHaveLength(2);
    expect(state.foundWords[1]?.colorIndex).toBe(1);
    expect(state.status).toBe('won');

    // Serialization round-trip & summary
    const serialized = serializeWordsearchState(state);
    const restored = deserializeWordsearchState(serialized);
    expect(restored.foundWords).toHaveLength(2);
    expect(extractWordsearchSaveSummary(restored)).toEqual({
      puzzleId: 'ws-test-1',
      completed: true,
      elapsedMs: 12_000,
      filledCells: 2,
    });
  });
});
