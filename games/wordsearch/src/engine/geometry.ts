import type { GridCoord } from './types';

export function clampCoord(coord: GridCoord, rows: number, cols: number): GridCoord {
  return {
    row: Math.max(0, Math.min(rows - 1, Math.trunc(coord.row))),
    col: Math.max(0, Math.min(cols - 1, Math.trunc(coord.col))),
  };
}

/**
 * Snap a pointer drag endpoint cleanly to the nearest valid straight line
 * (horizontal, vertical, or 45-degree diagonal) originating at `start`
 * and clamped within `[0, rows - 1] x [0, cols - 1]`.
 */
export function snapLineSelection(
  start: GridCoord,
  target: GridCoord,
  rows: number,
  cols: number,
): GridCoord {
  const s = clampCoord(start, rows, cols);
  const t = clampCoord(target, rows, cols);

  const dr = t.row - s.row;
  const dc = t.col - s.col;
  if (dr === 0 && dc === 0) {
    return s;
  }

  // Quantize angle to nearest 45-degree compass octant.
  const angle = Math.atan2(dr, dc);
  const octant = Math.round(angle / (Math.PI / 4));
  const snappedAngle = octant * (Math.PI / 4);
  const stepR = Math.round(Math.sin(snappedAngle));
  const stepC = Math.round(Math.cos(snappedAngle));

  if (stepR === 0 && stepC === 0) {
    return s;
  }

  let steps: number;
  if (stepR !== 0 && stepC !== 0) {
    // Diagonal projection onto (stepR, stepC) / sqrt(2) in grid units.
    const proj = (dr * stepR + dc * stepC) / 2;
    steps = Math.max(1, Math.round(proj));
  } else if (stepR !== 0) {
    steps = Math.max(1, Math.abs(dr));
  } else {
    steps = Math.max(1, Math.abs(dc));
  }

  // Clamp steps to grid boundaries.
  if (stepR > 0) {
    steps = Math.min(steps, rows - 1 - s.row);
  } else if (stepR < 0) {
    steps = Math.min(steps, s.row);
  }
  if (stepC > 0) {
    steps = Math.min(steps, cols - 1 - s.col);
  } else if (stepC < 0) {
    steps = Math.min(steps, s.col);
  }

  if (steps <= 0) {
    return s;
  }

  return {
    row: s.row + stepR * steps,
    col: s.col + stepC * steps,
  };
}

export function isValidStraightLine(start: GridCoord, end: GridCoord): boolean {
  const dr = end.row - start.row;
  const dc = end.col - start.col;
  if (dr === 0 && dc === 0) {
    return false;
  }
  return dr === 0 || dc === 0 || Math.abs(dr) === Math.abs(dc);
}

export function enumerateLineCells(start: GridCoord, end: GridCoord): readonly GridCoord[] {
  if (!isValidStraightLine(start, end)) {
    return [];
  }
  const dr = end.row - start.row;
  const dc = end.col - start.col;
  const stepR = Math.sign(dr);
  const stepC = Math.sign(dc);
  const steps = Math.max(Math.abs(dr), Math.abs(dc));

  const cells: GridCoord[] = [];
  for (let i = 0; i <= steps; i += 1) {
    cells.push({
      row: start.row + stepR * i,
      col: start.col + stepC * i,
    });
  }
  return cells;
}

export function extractSelectionWord(
  grid: readonly string[],
  start: GridCoord,
  end: GridCoord,
): string {
  const cells = enumerateLineCells(start, end);
  if (cells.length === 0) {
    return '';
  }
  let word = '';
  for (const cell of cells) {
    const rowStr = grid[cell.row];
    const ch = rowStr?.[cell.col];
    if (!ch) {
      return '';
    }
    word += ch;
  }
  return word.toUpperCase();
}
