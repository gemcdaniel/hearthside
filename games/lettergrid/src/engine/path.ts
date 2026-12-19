import type { CellCoord } from './types';

export function sameCell(a: CellCoord, b: CellCoord): boolean {
  return a.row === b.row && a.col === b.col;
}

export function areCellsAdjacent(a: CellCoord, b: CellCoord): boolean {
  const dr = Math.abs(a.row - b.row);
  const dc = Math.abs(a.col - b.col);
  return dr <= 1 && dc <= 1 && (dr !== 0 || dc !== 0);
}

export function isCellInPath(path: readonly CellCoord[], coord: CellCoord): boolean {
  return path.some((c) => sameCell(c, coord));
}

export function applyDragStep(
  path: readonly CellCoord[],
  coord: CellCoord,
): readonly CellCoord[] {
  if (path.length === 0) {
    return [coord];
  }
  const last = path[path.length - 1];
  if (last && sameCell(last, coord)) {
    return path;
  }
  // Dragging back onto the previous tile undoes the last step cleanly.
  if (path.length >= 2) {
    const prev = path[path.length - 2];
    if (prev && sameCell(prev, coord)) {
      return path.slice(0, -1);
    }
  }
  if (!last || !areCellsAdjacent(last, coord) || isCellInPath(path, coord)) {
    return path;
  }
  return [...path, coord];
}

export function applyTapStep(
  path: readonly CellCoord[],
  coord: CellCoord,
): {
  readonly nextPath: readonly CellCoord[];
  readonly action: 'select' | 'backtrack' | 'submit' | 'clear';
} {
  if (path.length === 0) {
    return { nextPath: [coord], action: 'select' };
  }
  const last = path[path.length - 1];
  if (last && sameCell(last, coord)) {
    if (path.length === 1) {
      return { nextPath: [], action: 'clear' };
    }
    return { nextPath: path, action: 'submit' };
  }
  if (path.length >= 2) {
    const prev = path[path.length - 2];
    if (prev && sameCell(prev, coord)) {
      return { nextPath: path.slice(0, -1), action: 'backtrack' };
    }
  }
  if (last && areCellsAdjacent(last, coord) && !isCellInPath(path, coord)) {
    return { nextPath: [...path, coord], action: 'select' };
  }
  // Non-adjacent tap starts a fresh trace from the tapped cell.
  return { nextPath: [coord], action: 'select' };
}

export function spellPathWord(
  cells: readonly string[],
  size: number,
  path: readonly CellCoord[],
): string {
  let out = '';
  for (const coord of path) {
    const cell = cells[coord.row * size + coord.col];
    if (cell) {
      out += cell;
    }
  }
  return out;
}

export function scoreLettergridLength(length: number, minWordLen = 3): number {
  if (length < minWordLen || length < 3) {
    return 0;
  }
  if (length <= 4) {
    return 1;
  }
  if (length === 5) {
    return 2;
  }
  if (length === 6) {
    return 3;
  }
  if (length === 7) {
    return 5;
  }
  return 11;
}

const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

/**
 * Finds a valid non-repeating 8-adjacent path matching a typed ASCII prefix.
 * Handles "QU" tiles seamlessly whether the player types "Q" (partial) or "QU".
 */
export function findPathForTypedPrefix(
  cells: readonly string[],
  size: number,
  rawPrefix: string,
): readonly CellCoord[] | null {
  const prefix = rawPrefix.trim().toUpperCase();
  if (prefix.length === 0 || !/^[A-Z]+$/.test(prefix)) {
    return null;
  }

  const visited = new Uint8Array(size * size);
  const path: CellCoord[] = [];

  const dfs = (row: number, col: number, pos: number): boolean => {
    const idx = row * size + col;
    const cell = cells[idx];
    if (!cell) {
      return false;
    }

    let nextPos: number;
    if (cell === 'QU') {
      if (prefix.startsWith('QU', pos)) {
        nextPos = pos + 2;
      } else if (pos === prefix.length - 1 && prefix[pos] === 'Q') {
        nextPos = pos + 1;
      } else {
        return false;
      }
    } else if (prefix[pos] === cell) {
      nextPos = pos + 1;
    } else {
      return false;
    }

    visited[idx] = 1;
    path.push({ row, col });

    if (nextPos === prefix.length) {
      return true;
    }

    for (const [dr, dc] of NEIGHBORS) {
      const nr = row + dr;
      const nc = col + dc;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) {
        continue;
      }
      if (visited[nr * size + nc] === 1) {
        continue;
      }
      if (dfs(nr, nc, nextPos)) {
        return true;
      }
    }

    path.pop();
    visited[idx] = 0;
    return false;
  };

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (dfs(r, c, 0)) {
        return [...path];
      }
    }
  }
  return null;
}

export interface GridRectLike {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Maps a pointer position to a grid cell using an inner circular hit-box radius
 * (default 0.38 * cellSize = ~76% diameter) so diagonal drags do not clip orthogonal neighbors.
 */
export function resolveGridCellWithForgiveness(
  clientX: number,
  clientY: number,
  rect: GridRectLike,
  size: number,
  hitRadiusFactor = 0.38,
): CellCoord | null {
  if (size <= 0 || rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  const relX = clientX - rect.left;
  const relY = clientY - rect.top;
  if (relX < 0 || relY < 0 || relX >= rect.width || relY >= rect.height) {
    return null;
  }

  const cellW = rect.width / size;
  const cellH = rect.height / size;
  const col = Math.floor(relX / cellW);
  const row = Math.floor(relY / cellH);
  if (row < 0 || row >= size || col < 0 || col >= size) {
    return null;
  }

  const centerX = (col + 0.5) * cellW;
  const centerY = (row + 0.5) * cellH;
  const dx = (relX - centerX) / cellW;
  const dy = (relY - centerY) / cellH;
  const distSq = dx * dx + dy * dy;
  if (distSq > hitRadiusFactor * hitRadiusFactor) {
    return null;
  }
  return { row, col };
}
