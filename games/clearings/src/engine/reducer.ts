import type {
  ClearingsPuzzle,
  ClearingsRevealResult,
  ClearingsState,
  ClearingsToolMode,
} from './types';

export type ClearingsAction =
  | { readonly type: 'applyRevealResult'; readonly result: ClearingsRevealResult }
  | { readonly type: 'toggleFlag'; readonly index: number }
  | { readonly type: 'setToolMode'; readonly toolMode: ClearingsToolMode }
  | { readonly type: 'tick'; readonly deltaMs: number }
  | { readonly type: 'setFeedback'; readonly feedback: string | null };

export function computeAdjacentCounts(
  rows: number,
  cols: number,
  mines?: readonly boolean[],
): number[] {
  const total = rows * cols;
  const counts = Array<number>(total).fill(0);
  if (!mines || mines.length !== total) {
    return counts;
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (mines[idx]) {
        counts[idx] = -1;
        continue;
      }
      let n = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && mines[nr * cols + nc]) {
            n++;
          }
        }
      }
      counts[idx] = n;
    }
  }
  return counts;
}

export function createClearingsState(
  puzzle: ClearingsPuzzle,
  toolMode: ClearingsToolMode = 'dig',
): ClearingsState {
  const total = puzzle.rows * puzzle.cols;
  return {
    puzzleId: puzzle.id,
    difficulty: puzzle.difficulty,
    rows: puzzle.rows,
    cols: puzzle.cols,
    mineCount: puzzle.mineCount,
    startRow: puzzle.startRow,
    startCol: puzzle.startCol,
    totalSafe: puzzle.totalSafe,
    isDaily: Boolean(puzzle.dailyDate),
    ...(puzzle.dailyDate ? { dailyDate: puzzle.dailyDate } : {}),
    seed: puzzle.seed,
    engineVersion: puzzle.engineVersion,
    ...(puzzle.mines ? { mines: [...puzzle.mines] } : {}),
    revealed: Array<boolean>(total).fill(false),
    flagged: Array<boolean>(total).fill(false),
    adjacentCounts: computeAdjacentCounts(puzzle.rows, puzzle.cols, puzzle.mines),
    toolMode,
    hasStarted: false,
    hitMineIndex: null,
    elapsedMs: 0,
    status: 'playing',
    feedback: null,
  };
}

export function countClearingsFlags(state: ClearingsState): number {
  let count = 0;
  for (const flag of state.flagged) {
    if (flag) count++;
  }
  return count;
}

export function countClearingsRevealedSafe(state: ClearingsState): number {
  let count = 0;
  for (let i = 0; i < state.revealed.length; i++) {
    if (state.revealed[i] && (!state.mines || !state.mines[i])) {
      count++;
    }
  }
  return count;
}

export function reduceClearings(state: ClearingsState, action: ClearingsAction): ClearingsState {
  switch (action.type) {
    case 'setToolMode':
      if (state.toolMode === action.toolMode) {
        return state;
      }
      return { ...state, toolMode: action.toolMode };

    case 'setFeedback':
      if (state.feedback === action.feedback) {
        return state;
      }
      return { ...state, feedback: action.feedback };

    case 'tick': {
      if (state.status !== 'playing' || !state.hasStarted || action.deltaMs <= 0) {
        return state;
      }
      return { ...state, elapsedMs: state.elapsedMs + action.deltaMs };
    }

    case 'toggleFlag': {
      if (state.status !== 'playing') {
        return state;
      }
      const { index } = action;
      if (index < 0 || index >= state.flagged.length || state.revealed[index]) {
        return state;
      }
      const nextFlagged = [...state.flagged];
      nextFlagged[index] = !nextFlagged[index];
      return {
        ...state,
        flagged: nextFlagged,
        feedback: null,
      };
    }

    case 'applyRevealResult': {
      if (state.status !== 'playing') {
        return state;
      }
      const { result } = action;
      const nextRevealed = [...state.revealed];
      const nextFlagged = [...state.flagged];
      let changed = false;

      for (const idx of result.newlyRevealed) {
        if (idx >= 0 && idx < nextRevealed.length && !nextRevealed[idx]) {
          nextRevealed[idx] = true;
          nextFlagged[idx] = false;
          changed = true;
        }
      }

      if (result.hitMine) {
        const hitIdx =
          typeof result.mineIndex === 'number' && result.mineIndex >= 0 ? result.mineIndex : null;
        if (hitIdx !== null && hitIdx < nextRevealed.length) {
          nextRevealed[hitIdx] = true;
        }
        return {
          ...state,
          revealed: nextRevealed,
          flagged: nextFlagged,
          hasStarted: true,
          hitMineIndex: hitIdx,
          status: 'lost',
          feedback: 'Hit a hidden mine.',
        };
      }

      let revealedSafe = 0;
      for (let i = 0; i < nextRevealed.length; i++) {
        if (nextRevealed[i] && (!state.mines || !state.mines[i])) {
          revealedSafe++;
        }
      }

      const won = result.won || revealedSafe >= state.totalSafe;
      if (won) {
        // Auto-flag all remaining mines cleanly on victory.
        if (state.mines && state.mines.length === nextFlagged.length) {
          for (let i = 0; i < state.mines.length; i++) {
            if (state.mines[i]) {
              nextFlagged[i] = true;
            }
          }
        }
        return {
          ...state,
          revealed: nextRevealed,
          flagged: nextFlagged,
          hasStarted: true,
          status: 'won',
          feedback: 'Clearing complete!',
        };
      }

      if (!changed && state.hasStarted) {
        return state;
      }

      return {
        ...state,
        revealed: nextRevealed,
        flagged: nextFlagged,
        hasStarted: true,
        feedback: null,
      };
    }
  }
}

export function puzzleFromClearingsState(state: ClearingsState): ClearingsPuzzle {
  return {
    id: state.puzzleId,
    difficulty: state.difficulty,
    rows: state.rows,
    cols: state.cols,
    mineCount: state.mineCount,
    startRow: state.startRow,
    startCol: state.startCol,
    totalSafe: state.totalSafe,
    ...(state.mines ? { mines: state.mines } : {}),
    seed: state.seed,
    ...(state.dailyDate ? { dailyDate: state.dailyDate } : {}),
    engineVersion: state.engineVersion,
  };
}
