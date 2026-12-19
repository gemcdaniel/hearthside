import { CELL_CROSSED, CELL_FILLED, CELL_UNKNOWN, type NonogramsCell } from './types';

function slicesEqual(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/** Computes standard run-length clues for a line of filled booleans or cell states (`[0]` if empty). */
export function computeLineRuns(line: readonly (NonogramsCell | boolean)[]): number[] {
  const runs: number[] = [];
  let cur = 0;
  for (let i = 0; i < line.length; i += 1) {
    const val = line[i];
    const isFilled = val === true || val === CELL_FILLED;
    if (isFilled) {
      cur += 1;
    } else if (cur > 0) {
      runs.push(cur);
      cur = 0;
    }
  }
  if (cur > 0) {
    runs.push(cur);
  }
  return runs.length === 0 ? [0] : runs;
}

/** Verifies whether the filled cells of `cells` satisfy all `rowClues` and `colClues` exactly. */
export function verifyNonogramsGrid(
  rowClues: readonly (readonly number[])[],
  colClues: readonly (readonly number[])[],
  cells: readonly NonogramsCell[],
  size: number,
): boolean {
  if (size <= 0 || cells.length !== size * size) {
    return false;
  }
  if (rowClues.length !== size || colClues.length !== size) {
    return false;
  }

  for (let r = 0; r < size; r += 1) {
    const row = cells.slice(r * size, r * size + size);
    const clue = rowClues[r];
    if (!clue || !slicesEqual(computeLineRuns(row), clue)) {
      return false;
    }
  }
  const colBuf: NonogramsCell[] = new Array<NonogramsCell>(size);
  for (let c = 0; c < size; c += 1) {
    for (let r = 0; r < size; r += 1) {
      colBuf[r] = cells[r * size + c] ?? CELL_UNKNOWN;
    }
    const clue = colClues[c];
    if (!clue || !slicesEqual(computeLineRuns(colBuf), clue)) {
      return false;
    }
  }
  return true;
}

/**
 * Mirrors Go `engine/nonograms.EvaluateLineClues` for instant zero-flicker clue dimming.
 */
export function evaluateLineClues(
  line: readonly NonogramsCell[],
  clues: readonly number[],
): boolean[] {
  const out = new Array<boolean>(clues.length).fill(false);
  if (clues.length === 0) {
    return out;
  }

  if (clues.length === 1 && clues[0] === 0) {
    const allCrossed = line.every((cell) => cell === CELL_CROSSED);
    if (allCrossed) {
      out[0] = true;
    }
    return out;
  }

  const wholeRuns = computeLineRuns(line);
  if (slicesEqual(wholeRuns, clues)) {
    return out.map(() => true);
  }

  // Left-anchored scan
  let leftIdx = 0;
  let run = 0;
  for (let i = 0; i < line.length; i += 1) {
    const cell = line[i];
    if (cell === CELL_UNKNOWN) {
      break;
    }
    if (cell === CELL_FILLED) {
      run += 1;
      continue;
    }
    if (run > 0) {
      if (leftIdx < clues.length && run === clues[leftIdx]) {
        out[leftIdx] = true;
        leftIdx += 1;
        run = 0;
      } else {
        break;
      }
    }
  }
  if (run > 0 && leftIdx < clues.length && run === clues[leftIdx]) {
    out[leftIdx] = true;
    leftIdx += 1;
  }

  // Right-anchored scan
  let rightIdx = clues.length - 1;
  run = 0;
  for (let i = line.length - 1; i >= 0; i -= 1) {
    const cell = line[i];
    if (cell === CELL_UNKNOWN) {
      break;
    }
    if (cell === CELL_FILLED) {
      run += 1;
      continue;
    }
    if (run > 0) {
      if (rightIdx >= leftIdx && run === clues[rightIdx]) {
        out[rightIdx] = true;
        rightIdx -= 1;
        run = 0;
      } else {
        break;
      }
    }
  }
  if (run > 0 && rightIdx >= leftIdx && run === clues[rightIdx]) {
    out[rightIdx] = true;
  }

  return out;
}

export function recomputeAllClueStatuses(
  cells: readonly NonogramsCell[],
  size: number,
  rowClues: readonly (readonly number[])[],
  colClues: readonly (readonly number[])[],
): { readonly rows: boolean[][]; readonly cols: boolean[][] } {
  const rows: boolean[][] = [];
  for (let r = 0; r < size; r += 1) {
    rows.push(evaluateLineClues(cells.slice(r * size, r * size + size), rowClues[r] ?? []));
  }
  const cols: boolean[][] = [];
  const colBuf: NonogramsCell[] = new Array<NonogramsCell>(size);
  for (let c = 0; c < size; c += 1) {
    for (let r = 0; r < size; r += 1) {
      colBuf[r] = cells[r * size + c] ?? CELL_UNKNOWN;
    }
    cols.push(evaluateLineClues(colBuf, colClues[c] ?? []));
  }
  return { rows, cols };
}
