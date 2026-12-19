import { verifyNonogramsGrid } from './clues';
import {
  CELL_FILLED,
  CELL_UNKNOWN,
  type NonogramsCell,
  type NonogramsPuzzle,
  type NonogramsState,
  type NonogramsToolMode,
} from './types';

export const MAX_UNDO_STEPS = 40;

export type NonogramsAction =
  | { readonly type: 'setToolMode'; readonly toolMode: NonogramsToolMode }
  | {
      readonly type: 'applyStroke';
      readonly indices: readonly number[];
      readonly targetState: NonogramsCell;
      readonly flagWrongCell?: boolean;
    }
  | { readonly type: 'undo' }
  | { readonly type: 'clearBoard' }
  | { readonly type: 'tick'; readonly deltaMs: number }
  | {
      readonly type: 'setFeedback';
      readonly message: string;
      readonly tone: 'info' | 'success' | 'error';
    };

export const nonogramsActions = {
  setToolMode: (toolMode: NonogramsToolMode): NonogramsAction => ({
    type: 'setToolMode',
    toolMode,
  }),
  applyStroke: (
    indices: readonly number[],
    targetState: NonogramsCell,
    flagWrongCell = false,
  ): NonogramsAction => ({
    type: 'applyStroke',
    indices,
    targetState,
    flagWrongCell,
  }),
  undo: (): NonogramsAction => ({ type: 'undo' }),
  clearBoard: (): NonogramsAction => ({ type: 'clearBoard' }),
  tick: (deltaMs: number): NonogramsAction => ({ type: 'tick', deltaMs }),
  setFeedback: (message: string, tone: 'info' | 'success' | 'error'): NonogramsAction => ({
    type: 'setFeedback',
    message,
    tone,
  }),
};

export function createNonogramsState(
  puzzle: NonogramsPuzzle,
  options?: { readonly isDaily?: boolean; readonly dailyDate?: string },
): NonogramsState {
  const totalCells = puzzle.size * puzzle.size;
  return {
    puzzleId: puzzle.id,
    difficulty: puzzle.difficulty,
    size: puzzle.size,
    isDaily: Boolean(options?.isDaily),
    ...(options?.dailyDate ? { dailyDate: options.dailyDate } : {}),
    ...(puzzle.title ? { title: puzzle.title } : {}),
    ...(puzzle.category ? { category: puzzle.category } : {}),
    ...(puzzle.curated !== undefined ? { curated: puzzle.curated } : {}),
    rowClues: puzzle.rowClues.map((row) => [...row]),
    colClues: puzzle.colClues.map((col) => [...col]),
    totalFilled: puzzle.totalFilled,
    ...(puzzle.solution ? { solution: [...puzzle.solution] } : {}),
    cells: new Array<NonogramsCell>(totalCells).fill(CELL_UNKNOWN),
    toolMode: 'fill',
    undoStack: [],
    elapsedMs: 0,
    wrongFills: 0,
    status: 'playing',
    lastFeedback: null,
  };
}

export function isWrongFilledCell(
  state: Pick<NonogramsState, 'cells' | 'solution'>,
  index: number,
  flagWrongCell: boolean,
): boolean {
  if (!flagWrongCell || !state.solution) {
    return false;
  }
  return state.cells[index] === CELL_FILLED && state.solution[index] === false;
}

export function countFilledCells(cells: readonly NonogramsCell[]): number {
  let count = 0;
  for (let i = 0; i < cells.length; i += 1) {
    if (cells[i] === CELL_FILLED) {
      count += 1;
    }
  }
  return count;
}

function pushUndo(
  stack: readonly (readonly NonogramsCell[])[],
  snapshot: readonly NonogramsCell[],
): readonly (readonly NonogramsCell[])[] {
  const next = [...stack, [...snapshot]];
  if (next.length > MAX_UNDO_STEPS) {
    return next.slice(next.length - MAX_UNDO_STEPS);
  }
  return next;
}

export function reduceNonograms(state: NonogramsState, action: NonogramsAction): NonogramsState {
  switch (action.type) {
    case 'setToolMode':
      if (state.toolMode === action.toolMode) {
        return state;
      }
      return { ...state, toolMode: action.toolMode };

    case 'applyStroke': {
      if (state.status === 'won' || action.indices.length === 0) {
        return state;
      }
      const nextCells = [...state.cells];
      let changed = false;
      let addedWrong = 0;

      for (const idx of action.indices) {
        if (idx < 0 || idx >= nextCells.length) {
          continue;
        }
        const prev = nextCells[idx] ?? CELL_UNKNOWN;
        if (prev === action.targetState) {
          continue;
        }
        nextCells[idx] = action.targetState;
        changed = true;
        if (
          action.flagWrongCell &&
          action.targetState === CELL_FILLED &&
          state.solution &&
          state.solution[idx] === false
        ) {
          addedWrong += 1;
        }
      }

      if (!changed) {
        return state;
      }

      const solved = verifyNonogramsGrid(state.rowClues, state.colClues, nextCells, state.size);
      const nextNonce = (state.lastFeedback?.nonce ?? 0) + 1;
      const feedback = solved
        ? {
            message: state.title ? `Solved: ${state.title}!` : 'Picture Complete!',
            tone: 'success' as const,
            nonce: nextNonce,
          }
        : addedWrong > 0
          ? {
              message: 'Oops — that cell does not match the clues.',
              tone: 'error' as const,
              nonce: nextNonce,
            }
          : state.lastFeedback;

      return {
        ...state,
        cells: nextCells,
        undoStack: pushUndo(state.undoStack, state.cells),
        wrongFills: state.wrongFills + addedWrong,
        status: solved ? 'won' : 'playing',
        lastFeedback: feedback,
      };
    }

    case 'undo': {
      if (state.status === 'won' || state.undoStack.length === 0) {
        return state;
      }
      const previous = state.undoStack[state.undoStack.length - 1];
      if (!previous) {
        return state;
      }
      return {
        ...state,
        cells: [...previous],
        undoStack: state.undoStack.slice(0, -1),
        lastFeedback: {
          message: 'Undid last move.',
          tone: 'info',
          nonce: (state.lastFeedback?.nonce ?? 0) + 1,
        },
      };
    }

    case 'clearBoard': {
      if (state.status === 'won') {
        return state;
      }
      const hasMarks = state.cells.some((c) => c !== CELL_UNKNOWN);
      if (!hasMarks) {
        return state;
      }
      return {
        ...state,
        cells: new Array<NonogramsCell>(state.cells.length).fill(CELL_UNKNOWN),
        undoStack: pushUndo(state.undoStack, state.cells),
        lastFeedback: {
          message: 'Board cleared.',
          tone: 'info',
          nonce: (state.lastFeedback?.nonce ?? 0) + 1,
        },
      };
    }

    case 'tick': {
      if (state.status !== 'playing' || !Number.isFinite(action.deltaMs) || action.deltaMs <= 0) {
        return state;
      }
      return { ...state, elapsedMs: state.elapsedMs + action.deltaMs };
    }

    case 'setFeedback':
      return {
        ...state,
        lastFeedback: {
          message: action.message,
          tone: action.tone,
          nonce: (state.lastFeedback?.nonce ?? 0) + 1,
        },
      };
  }
}
