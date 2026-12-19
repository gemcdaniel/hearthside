import type {
  CellCoord,
  LettergridEvent,
  LettergridFeedbackTone,
  LettergridPuzzle,
  LettergridState,
} from './types';

export interface CreateLettergridStateOptions {
  readonly isDaily: boolean;
  readonly dailyDate?: string;
}

export function createLettergridState(
  puzzle: LettergridPuzzle,
  options: CreateLettergridStateOptions,
): LettergridState {
  const durationSec = Math.max(1, Math.floor(puzzle.durationSec));
  return {
    puzzleId: puzzle.id,
    difficulty: puzzle.difficulty,
    isDaily: options.isDaily,
    ...(options.dailyDate ? { dailyDate: options.dailyDate } : {}),
    size: puzzle.size,
    minWordLen: puzzle.minWordLen,
    durationSec,
    cells: [...puzzle.cells],
    totalWords: puzzle.totalWords,
    maxScore: puzzle.maxScore,
    remainingMs: durationSec * 1000,
    foundWords: [],
    score: 0,
    status: 'playing',
    lastFeedback: null,
  };
}

export const lettergridActions = {
  tick: (deltaMs: number): LettergridEvent => ({
    type: 'tick',
    payload: { deltaMs },
    timestampMs: Date.now(),
  }),
  recordFoundWord: (
    word: string,
    score: number,
    path: readonly CellCoord[],
  ): LettergridEvent => ({
    type: 'recordFoundWord',
    payload: { word, score, path },
    timestampMs: Date.now(),
  }),
  setFeedback: (message: string, tone: LettergridFeedbackTone): LettergridEvent => ({
    type: 'setFeedback',
    payload: { message, tone },
    timestampMs: Date.now(),
  }),
  clearFeedback: (): LettergridEvent => ({
    type: 'clearFeedback',
    payload: {},
    timestampMs: Date.now(),
  }),
  pause: (): LettergridEvent => ({
    type: 'pause',
    payload: {},
    timestampMs: Date.now(),
  }),
  resume: (): LettergridEvent => ({
    type: 'resume',
    payload: {},
    timestampMs: Date.now(),
  }),
  finishEarly: (): LettergridEvent => ({
    type: 'finishEarly',
    payload: {},
    timestampMs: Date.now(),
  }),
};

export function reduceLettergrid(state: LettergridState, event: LettergridEvent): LettergridState {
  const nextNonce = (state.lastFeedback?.nonce ?? 0) + 1;

  switch (event.type) {
    case 'tick': {
      if (state.status !== 'playing') {
        return state;
      }
      const delta = Math.max(0, event.payload.deltaMs);
      const nextRemaining = Math.max(0, state.remainingMs - delta);
      if (nextRemaining === 0) {
        return {
          ...state,
          remainingMs: 0,
          status: 'finished',
          lastFeedback: {
            message: "Time's up!",
            tone: 'info',
            nonce: nextNonce,
          },
        };
      }
      return {
        ...state,
        remainingMs: nextRemaining,
      };
    }

    case 'recordFoundWord': {
      if (state.status !== 'playing') {
        return state;
      }
      const upper = event.payload.word.trim().toUpperCase();
      if (!upper) {
        return state;
      }
      if (state.foundWords.some((entry) => entry.word === upper)) {
        return {
          ...state,
          lastFeedback: {
            message: 'Already found',
            tone: 'info',
            nonce: nextNonce,
          },
        };
      }
      const points = Math.max(1, Math.floor(event.payload.score));
      const suffix = points === 1 ? 'pt' : 'pts';
      return {
        ...state,
        foundWords: [
          { word: upper, score: points, path: [...event.payload.path] },
          ...state.foundWords,
        ],
        score: state.score + points,
        lastFeedback: {
          message: `${upper} +${points} ${suffix}`,
          tone: 'success',
          nonce: nextNonce,
        },
      };
    }

    case 'setFeedback':
      return {
        ...state,
        lastFeedback: {
          message: event.payload.message,
          tone: event.payload.tone,
          nonce: nextNonce,
        },
      };

    case 'clearFeedback':
      return {
        ...state,
        lastFeedback: null,
      };

    case 'pause':
      if (state.status !== 'playing') {
        return state;
      }
      return {
        ...state,
        status: 'paused',
      };

    case 'resume':
      if (state.status !== 'paused') {
        return state;
      }
      return {
        ...state,
        status: 'playing',
      };

    case 'finishEarly':
      if (state.status === 'finished') {
        return state;
      }
      return {
        ...state,
        status: 'finished',
        lastFeedback: {
          message: 'Round finished',
          tone: 'info',
          nonce: nextNonce,
        },
      };
  }
}
