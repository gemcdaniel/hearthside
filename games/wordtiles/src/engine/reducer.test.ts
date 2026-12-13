import { describe, expect, it } from 'vitest';
import {
  createWordtilesState,
  deriveKeyboardStates,
  reduceWordtiles,
  wordtilesActions,
} from './reducer';
import { deserializeWordtilesState, serializeWordtilesState } from './serialization';
import type { WordtilesPuzzle } from './types';

const TEST_PUZZLE: WordtilesPuzzle = {
  id: 'wordtiles:practice:5-letter:1:1.0.0',
  mode: '5-letter',
  wordLength: 5,
  boardCount: 1,
  maxGuesses: 6,
  seed: 1,
  engineVersion: '1.0.0',
  targets: ['APPLE'],
};

describe('Wordtiles reducer & serialization', () => {
  it('handles typing, length clamping, backspace, and error clearing', () => {
    let state = createWordtilesState(TEST_PUZZLE);

    for (const ch of ['c', 'r', 'a', 'n', 'e', 'x']) {
      state = reduceWordtiles(state, wordtilesActions.typeLetter(ch));
    }
    expect(state.currentInput).toBe('CRANE');

    state = reduceWordtiles(state, wordtilesActions.rejectGuess('Not in word list'));
    expect(state.errorMessage).toBe('Not in word list');
    expect(state.errorNonce).toBe(1);

    state = reduceWordtiles(state, wordtilesActions.backspace());
    expect(state.currentInput).toBe('CRAN');
    expect(state.errorMessage).toBeNull();
  });

  it('commits guesses, enforces keyboard state precedence, and transitions to won/lost', () => {
    let state = createWordtilesState(TEST_PUZZLE);

    // Guess 1: PAPAL -> P:present, A:present, P:correct, A:absent, L:present
    state = reduceWordtiles(
      state,
      wordtilesActions.commitGuess({
        word: 'PAPAL',
        states: ['present', 'present', 'correct', 'absent', 'present'],
      }),
    );
    expect(state.status).toBe('playing');
    expect(state.keyboardStates.P).toBe('correct');
    expect(state.keyboardStates.A).toBe('present');
    expect(state.keyboardStates.L).toBe('present');

    // Guess 2: APPLE -> all correct -> won
    state = reduceWordtiles(
      state,
      wordtilesActions.commitGuess({
        word: 'APPLE',
        states: ['correct', 'correct', 'correct', 'correct', 'correct'],
      }),
    );
    expect(state.status).toBe('won');
    expect(state.keyboardStates.A).toBe('correct');
    expect(state.completedAt).toBeDefined();

    // Further typing after win is ignored
    const afterWin = reduceWordtiles(state, wordtilesActions.typeLetter('Z'));
    expect(afterWin).toBe(state);
  });

  it('transitions to lost after maxGuesses without all correct', () => {
    let state = createWordtilesState(TEST_PUZZLE);
    for (let i = 0; i < 6; i += 1) {
      state = reduceWordtiles(
        state,
        wordtilesActions.commitGuess({
          word: 'CRANE',
          states: ['absent', 'absent', 'present', 'absent', 'correct'],
        }),
      );
    }
    expect(state.status).toBe('lost');
    expect(state.guesses).toHaveLength(6);
  });

  it('serializes and deserializes state cleanly while resetting transient error fields', () => {
    let state = createWordtilesState(TEST_PUZZLE, { hardMode: true });
    state = reduceWordtiles(state, wordtilesActions.typeLetter('A'));
    state = reduceWordtiles(state, wordtilesActions.rejectGuess('Not enough letters'));
    state = reduceWordtiles(state, wordtilesActions.tickTimer(12_000));

    const restored = deserializeWordtilesState(serializeWordtilesState(state));
    expect(restored.puzzleId).toBe(TEST_PUZZLE.id);
    expect(restored.hardMode).toBe(true);
    expect(restored.currentInput).toBe('A');
    expect(restored.elapsedMs).toBe(12_000);
    expect(restored.errorMessage).toBeNull();
    expect(restored.errorNonce).toBe(0);
  });

  it('derives keyboard precedence correct > present > absent > unused', () => {
    const map = deriveKeyboardStates([
      { word: 'ABIDE', states: ['absent', 'present', 'absent', 'absent', 'correct'] },
      { word: 'BRAVE', states: ['correct', 'absent', 'present', 'absent', 'correct'] },
    ]);
    expect(map.B).toBe('correct');
    expect(map.A).toBe('present');
    expect(map.E).toBe('correct');
    expect(map.I).toBe('absent');
    expect(map.Z).toBeUndefined();
  });

  it('handles 4-board Quordle lifecycle, locking solved boards, 9-guess loss, and 4-quadrant keys', () => {
    const quordlePuzzle: WordtilesPuzzle = {
      id: 'wt-quordle-test',
      mode: 'quordle',
      wordLength: 5,
      boardCount: 4,
      maxGuesses: 9,
      seed: 99,
      engineVersion: '1.0.0',
      targets: ['APPLE', 'CRANE', 'SLATE', 'CLOUD'],
    };
    let state = createWordtilesState(quordlePuzzle);
    expect(state.boardCount).toBe(4);
    expect(state.maxGuesses).toBe(9);

    // Guess 1 solves board 0 (APPLE)
    state = reduceWordtiles(
      state,
      wordtilesActions.commitQuordleGuess('APPLE', [
        ['correct', 'correct', 'correct', 'correct', 'correct'],
        ['present', 'absent', 'absent', 'absent', 'correct'],
        ['present', 'absent', 'absent', 'present', 'correct'],
        ['absent', 'absent', 'absent', 'present', 'absent'],
      ]),
    );
    expect(state.boards[0]?.solved).toBe(true);
    expect(state.boards[0]?.solvedAtGuess).toBe(1);
    expect(state.boards[0]?.rows).toHaveLength(1);
    expect(state.status).toBe('playing');

    // Guess 2 solves board 1 (CRANE); board 0 stays locked at 1 row!
    state = reduceWordtiles(
      state,
      wordtilesActions.commitQuordleGuess('CRANE', [
        null,
        ['correct', 'correct', 'correct', 'correct', 'correct'],
        ['absent', 'absent', 'correct', 'absent', 'correct'],
        ['correct', 'absent', 'absent', 'absent', 'absent'],
      ]),
    );
    expect(state.boards[0]?.rows).toHaveLength(1);
    expect(state.boards[1]?.solved).toBe(true);
    expect(state.boards[1]?.solvedAtGuess).toBe(2);
    expect(state.quordleKeyStates?.C).toEqual(['unused', 'correct', 'absent', 'correct']);

    // Solve remaining boards 2 & 3 -> won!
    state = reduceWordtiles(
      state,
      wordtilesActions.commitQuordleGuess('SLATE', [
        null,
        null,
        ['correct', 'correct', 'correct', 'correct', 'correct'],
        ['absent', 'correct', 'absent', 'absent', 'absent'],
      ]),
    );
    state = reduceWordtiles(
      state,
      wordtilesActions.commitQuordleGuess('CLOUD', [
        null,
        null,
        null,
        ['correct', 'correct', 'correct', 'correct', 'correct'],
      ]),
    );
    expect(state.status).toBe('won');
    expect(state.guesses).toHaveLength(4);

    // Verify 9-guess loss
    let lostState = createWordtilesState(quordlePuzzle);
    for (let i = 0; i < 9; i += 1) {
      lostState = reduceWordtiles(
        lostState,
        wordtilesActions.commitQuordleGuess('STOMP', [
          ['absent', 'absent', 'absent', 'absent', 'absent'],
          ['absent', 'absent', 'absent', 'absent', 'absent'],
          ['absent', 'absent', 'absent', 'absent', 'absent'],
          ['absent', 'absent', 'absent', 'absent', 'absent'],
        ]),
      );
    }
    expect(lostState.status).toBe('lost');
    expect(lostState.guesses).toHaveLength(9);
  });
});
