import type {
  FoundWordEntry,
  GridCoord,
  WordsearchEvent,
  WordsearchPuzzle,
  WordsearchState,
} from './types';

export const WORDSEARCH_PALETTE_SIZE = 6;

export interface CreateWordsearchStateOptions {
  readonly isDaily: boolean;
  readonly dailyDate?: string;
}

export function createWordsearchState(
  puzzle: WordsearchPuzzle,
  options: CreateWordsearchStateOptions,
): WordsearchState {
  const resolvedDailyDate = options.dailyDate ?? puzzle.dailyDate;
  return {
    puzzleId: puzzle.id,
    difficulty: puzzle.difficulty,
    theme: puzzle.theme,
    themeName: puzzle.themeName,
    isDaily: options.isDaily,
    ...(resolvedDailyDate ? { dailyDate: resolvedDailyDate } : {}),
    rows: puzzle.rows,
    cols: puzzle.cols,
    grid: [...puzzle.grid],
    words: puzzle.words.map((w) => w.toUpperCase()),
    foundWords: [],
    elapsedMs: 0,
    status: 'playing',
    lastFoundWord: null,
    lastFoundNonce: 0,
    feedbackMessage: null,
    feedbackNonce: 0,
  };
}

export const wordsearchActions = {
  recordFoundWord(word: string, start: GridCoord, end: GridCoord): WordsearchEvent {
    return {
      type: 'recordFoundWord',
      payload: { word, start, end },
      timestampMs: Date.now(),
    };
  },

  rejectSelection(message: string | null = null): WordsearchEvent {
    return {
      type: 'rejectSelection',
      payload: { message },
      timestampMs: Date.now(),
    };
  },

  tick(deltaMs: number): WordsearchEvent {
    return {
      type: 'tick',
      payload: { deltaMs },
      timestampMs: Date.now(),
    };
  },

  restoreState(state: WordsearchState): WordsearchEvent {
    return {
      type: 'restoreState',
      payload: { state },
      timestampMs: Date.now(),
    };
  },
};

export function reduceWordsearch(
  state: WordsearchState,
  event: WordsearchEvent,
): WordsearchState {
  switch (event.type) {
    case 'recordFoundWord': {
      if (state.status === 'won') {
        return state;
      }
      const normalizedWord = event.payload.word.trim().toUpperCase();
      if (!state.words.includes(normalizedWord)) {
        return state;
      }
      if (state.foundWords.some((entry) => entry.word === normalizedWord)) {
        return state;
      }

      const nextEntry: FoundWordEntry = {
        word: normalizedWord,
        startRow: event.payload.start.row,
        startCol: event.payload.start.col,
        endRow: event.payload.end.row,
        endCol: event.payload.end.col,
        colorIndex: state.foundWords.length % WORDSEARCH_PALETTE_SIZE,
      };
      const nextFoundWords = [...state.foundWords, nextEntry];
      const allFound = state.words.every((target) =>
        nextFoundWords.some((entry) => entry.word === target),
      );

      return {
        ...state,
        foundWords: nextFoundWords,
        status: allFound ? 'won' : 'playing',
        lastFoundWord: normalizedWord,
        lastFoundNonce: state.lastFoundNonce + 1,
        feedbackMessage: null,
      };
    }

    case 'rejectSelection': {
      if (state.status === 'won') {
        return state;
      }
      const message = event.payload?.message ?? null;
      return {
        ...state,
        feedbackMessage: message,
        feedbackNonce: state.feedbackNonce + 1,
      };
    }

    case 'tick': {
      if (state.status !== 'playing') {
        return state;
      }
      const deltaMs = event.payload.deltaMs;
      if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
        return state;
      }
      return {
        ...state,
        elapsedMs: state.elapsedMs + deltaMs,
      };
    }

    case 'restoreState': {
      return event.payload.state;
    }
  }
}
