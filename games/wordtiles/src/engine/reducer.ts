import { boardCountForMode, maxGuessesForMode, wordLengthForMode } from './daily';
import type {
  EvaluatedGuess,
  KeyboardLetterState,
  QuordleBoardState,
  QuordleKeyQuadrants,
  TileState,
  WordtilesEvent,
  WordtilesMode,
  WordtilesPlayType,
  WordtilesPuzzle,
  WordtilesState,
} from './types';

const STATE_PRIORITY: Readonly<Record<KeyboardLetterState, number>> = {
  unused: 0,
  absent: 1,
  present: 2,
  correct: 3,
};

/**
 * Computes per-letter keyboard states across all committed guesses,
 * enforcing strict precedence: `correct` > `present` > `absent` > `unused`.
 */
export function deriveKeyboardStates(
  guesses: readonly EvaluatedGuess[],
): Readonly<Record<string, KeyboardLetterState>> {
  const map: Record<string, KeyboardLetterState> = {};

  for (const guess of guesses) {
    for (let i = 0; i < guess.word.length; i += 1) {
      const ch = guess.word[i];
      const state: TileState | undefined = guess.states[i];
      if (!ch || !state) {
        continue;
      }
      const prev: KeyboardLetterState = map[ch] ?? 'unused';
      if (STATE_PRIORITY[state] > STATE_PRIORITY[prev]) {
        map[ch] = state;
      }
    }
  }

  return map;
}

/**
 * Computes 4-quadrant per-letter keyboard states across the 4 Quordle boards,
 * preserving `correct > present > absent > unused` independently for each board.
 */
export function deriveQuordleKeyboardStates(
  boards: readonly QuordleBoardState[],
): Readonly<Record<string, QuordleKeyQuadrants>> {
  const perBoard = [
    deriveKeyboardStates(boards[0]?.rows ?? []),
    deriveKeyboardStates(boards[1]?.rows ?? []),
    deriveKeyboardStates(boards[2]?.rows ?? []),
    deriveKeyboardStates(boards[3]?.rows ?? []),
  ] as const;

  const combined: Record<string, QuordleKeyQuadrants> = {};
  const letters = new Set<string>();
  for (const bm of perBoard) {
    for (const k of Object.keys(bm)) {
      letters.add(k);
    }
  }
  for (const ch of letters) {
    combined[ch] = [
      perBoard[0][ch] ?? 'unused',
      perBoard[1][ch] ?? 'unused',
      perBoard[2][ch] ?? 'unused',
      perBoard[3][ch] ?? 'unused',
    ];
  }
  return combined;
}

export interface CreateWordtilesStateOptions {
  readonly playType?: WordtilesPlayType;
  readonly dailyDate?: string;
  readonly hardMode?: boolean;
}

export function createWordtilesState(
  puzzle: WordtilesPuzzle,
  options: CreateWordtilesStateOptions = {},
): WordtilesState {
  const mode: WordtilesMode = puzzle.mode;
  const wordLength = puzzle.wordLength || wordLengthForMode(mode);
  const boardCount = puzzle.boardCount || boardCountForMode(mode);
  const maxGuesses = puzzle.maxGuesses || maxGuessesForMode(mode);
  const targets = puzzle.targets.map((t) => t.toUpperCase());
  const target = targets[0] ?? '';
  const boards: QuordleBoardState[] = Array.from({ length: boardCount }, (_, index) => ({
    index,
    target: targets[index] ?? target,
    rows: [],
    solved: false,
    solvedAtGuess: null,
  }));

  return {
    puzzleId: puzzle.id,
    mode,
    playType: options.playType ?? (puzzle.dailyDate ? 'daily' : 'standard'),
    ...(options.dailyDate ?? puzzle.dailyDate
      ? { dailyDate: options.dailyDate ?? puzzle.dailyDate }
      : {}),
    wordLength,
    boardCount,
    maxGuesses,
    target,
    targets,
    boards,
    hardMode: options.hardMode ?? false,
    guesses: [],
    currentInput: '',
    status: 'playing',
    elapsedMs: 0,
    keyboardStates: {},
    ...(mode === 'quordle' ? { quordleKeyStates: {} } : {}),
    errorMessage: null,
    errorNonce: 0,
    lastCommittedRow: null,
  };
}

function normalizeLetter(raw: string): string | null {
  const upper = raw.trim().toUpperCase();
  return /^[A-Z]$/.test(upper) ? upper : null;
}

export function reduceWordtiles(state: WordtilesState, event: WordtilesEvent): WordtilesState {
  switch (event.type) {
    case 'wt/typeLetter': {
      if (state.status !== 'playing') {
        return state;
      }
      const letter = normalizeLetter(event.payload);
      if (!letter || state.currentInput.length >= state.wordLength) {
        return state;
      }
      return {
        ...state,
        currentInput: state.currentInput + letter,
        errorMessage: null,
      };
    }

    case 'wt/backspace': {
      if (state.status !== 'playing' || state.currentInput.length === 0) {
        return state;
      }
      return {
        ...state,
        currentInput: state.currentInput.slice(0, -1),
        errorMessage: null,
      };
    }

    case 'wt/commitGuess': {
      if (state.status !== 'playing') {
        return state;
      }
      const committed: EvaluatedGuess = {
        word: event.payload.word.toUpperCase(),
        states: [...event.payload.states],
      };
      if (committed.word.length !== state.wordLength || committed.states.length !== state.wordLength) {
        return state;
      }

      const nextGuesses = [...state.guesses, committed];
      const won = committed.states.every((st) => st === 'correct');
      const lost = !won && nextGuesses.length >= state.maxGuesses;
      const nextStatus = won ? 'won' : lost ? 'lost' : 'playing';
      const nextBoards: QuordleBoardState[] = [
        {
          index: 0,
          target: state.target,
          rows: nextGuesses,
          solved: won,
          solvedAtGuess: won ? nextGuesses.length : null,
        },
      ];

      return {
        ...state,
        boards: nextBoards,
        guesses: nextGuesses,
        currentInput: '',
        status: nextStatus,
        keyboardStates: deriveKeyboardStates(nextGuesses),
        errorMessage: null,
        lastCommittedRow: nextGuesses.length - 1,
        ...(nextStatus !== 'playing'
          ? { completedAt: new Date(event.timestampMs).toISOString() }
          : {}),
      };
    }

    case 'wt/commitQuordleGuess': {
      if (state.status !== 'playing' || state.mode !== 'quordle') {
        return state;
      }
      const word = event.payload.word.toUpperCase();
      if (word.length !== state.wordLength) {
        return state;
      }
      const nextGuessIndex = state.guesses.length + 1;
      const nextBoards = state.boards.map((board, idx) => {
        if (board.solved) {
          return board;
        }
        const rawStates = event.payload.boardStates[idx];
        if (!rawStates || rawStates.length !== state.wordLength) {
          return board;
        }
        const states = [...rawStates];
        const boardSolved = states.every((st) => st === 'correct');
        return {
          ...board,
          rows: [...board.rows, { word, states }],
          solved: boardSolved,
          solvedAtGuess: boardSolved ? nextGuessIndex : null,
        };
      });

      const summaryStates =
        event.payload.boardStates.find((st): st is readonly TileState[] => Boolean(st)) ??
        Array.from({ length: state.wordLength }, () => 'absent' as TileState);
      const nextGuesses = [...state.guesses, { word, states: [...summaryStates] }];
      const won = nextBoards.every((b) => b.solved);
      const lost = !won && nextGuesses.length >= state.maxGuesses;
      const nextStatus = won ? 'won' : lost ? 'lost' : 'playing';

      return {
        ...state,
        boards: nextBoards,
        guesses: nextGuesses,
        currentInput: '',
        status: nextStatus,
        keyboardStates: deriveKeyboardStates(nextBoards.flatMap((b) => b.rows)),
        quordleKeyStates: deriveQuordleKeyboardStates(nextBoards),
        errorMessage: null,
        lastCommittedRow: nextGuesses.length - 1,
        ...(nextStatus !== 'playing'
          ? { completedAt: new Date(event.timestampMs).toISOString() }
          : {}),
      };
    }

    case 'wt/rejectGuess': {
      if (state.status !== 'playing') {
        return state;
      }
      return {
        ...state,
        errorMessage: event.payload,
        errorNonce: state.errorNonce + 1,
      };
    }

    case 'wt/clearError': {
      if (state.errorMessage === null) {
        return state;
      }
      return {
        ...state,
        errorMessage: null,
      };
    }

    case 'wt/tickTimer': {
      if (state.status !== 'playing' || event.payload <= 0) {
        return state;
      }
      return {
        ...state,
        elapsedMs: state.elapsedMs + event.payload,
      };
    }

    case 'wt/setHardMode': {
      if (state.hardMode === event.payload) {
        return state;
      }
      return {
        ...state,
        hardMode: event.payload,
      };
    }
  }
}

export const wordtilesActions = {
  typeLetter(letter: string, timestampMs = Date.now()): WordtilesEvent {
    return { type: 'wt/typeLetter', payload: letter, timestampMs };
  },
  backspace(timestampMs = Date.now()): WordtilesEvent {
    return { type: 'wt/backspace', payload: null, timestampMs };
  },
  commitGuess(guess: EvaluatedGuess, timestampMs = Date.now()): WordtilesEvent {
    return { type: 'wt/commitGuess', payload: guess, timestampMs };
  },
  commitQuordleGuess(
    word: string,
    boardStates: readonly (readonly TileState[] | null)[],
    timestampMs = Date.now(),
  ): WordtilesEvent {
    return { type: 'wt/commitQuordleGuess', payload: { word, boardStates }, timestampMs };
  },
  rejectGuess(message: string, timestampMs = Date.now()): WordtilesEvent {
    return { type: 'wt/rejectGuess', payload: message, timestampMs };
  },
  clearError(timestampMs = Date.now()): WordtilesEvent {
    return { type: 'wt/clearError', payload: null, timestampMs };
  },
  tickTimer(deltaMs: number, timestampMs = Date.now()): WordtilesEvent {
    return { type: 'wt/tickTimer', payload: deltaMs, timestampMs };
  },
  setHardMode(hardMode: boolean, timestampMs = Date.now()): WordtilesEvent {
    return { type: 'wt/setHardMode', payload: hardMode, timestampMs };
  },
};
