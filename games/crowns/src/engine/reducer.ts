import type { CrownsCell, CrownsPuzzle, CrownsState, CrownsUndoEntry } from './types';

export const MAX_UNDO_STACK = 100;

export type CrownsAction =
  | { readonly type: 'cycleCell'; readonly index: number; readonly autoCross: boolean }
  | {
      readonly type: 'setCell';
      readonly index: number;
      readonly value: CrownsCell;
      readonly autoCross: boolean;
    }
  | {
      readonly type: 'applyDragCross';
      readonly indices: readonly number[];
      readonly target: 'crossed' | 'empty';
    }
  | { readonly type: 'undo' }
  | { readonly type: 'clearBoard' }
  | { readonly type: 'markWon' }
  | { readonly type: 'tick'; readonly deltaMs: number }
  | { readonly type: 'setFeedback'; readonly feedback: string | null };

function cloneAutoCrossedBy(src: readonly (readonly number[])[]): number[][] {
  return src.map((list) => [...list]);
}

function pushUndo(state: CrownsState): CrownsUndoEntry[] {
  const entry: CrownsUndoEntry = {
    cells: [...state.cells],
    autoCrossedBy: cloneAutoCrossedBy(state.autoCrossedBy),
  };
  const next = [...state.undoStack, entry];
  return next.length > MAX_UNDO_STACK ? next.slice(next.length - MAX_UNDO_STACK) : next;
}

export function countCrownsPlaced(cells: readonly CrownsCell[]): number {
  let count = 0;
  for (const cell of cells) {
    if (cell === 'crown') count++;
  }
  return count;
}

export function findCrownsConflicts(
  size: number,
  regions: readonly number[],
  cells: readonly CrownsCell[],
): number[] {
  if (size <= 0 || regions.length !== size * size || cells.length !== size * size) {
    return [];
  }
  const placed: number[] = [];
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === 'crown') placed.push(i);
  }
  if (placed.length <= 1) {
    return [];
  }

  const conflictSet = new Set<number>();
  for (let i = 0; i < placed.length; i++) {
    const a = placed[i]!;
    const ar = Math.floor(a / size);
    const ac = a % size;
    const areg = regions[a]!;
    for (let j = i + 1; j < placed.length; j++) {
      const b = placed[j]!;
      const br = Math.floor(b / size);
      const bc = b % size;
      const breg = regions[b]!;
      if (
        ar === br ||
        ac === bc ||
        areg === breg ||
        (Math.abs(ar - br) <= 1 && Math.abs(ac - bc) <= 1)
      ) {
        conflictSet.add(a);
        conflictSet.add(b);
      }
    }
  }
  return Array.from(conflictSet).sort((x, y) => x - y);
}

function getPeerIndices(size: number, regions: readonly number[], crownIdx: number): number[] {
  const r = Math.floor(crownIdx / size);
  const c = crownIdx % size;
  const rid = regions[crownIdx];
  const peers: number[] = [];
  for (let i = 0; i < size * size; i++) {
    if (i === crownIdx) continue;
    const ir = Math.floor(i / size);
    const ic = i % size;
    if (
      ir === r ||
      ic === c ||
      regions[i] === rid ||
      (Math.abs(ir - r) <= 1 && Math.abs(ic - c) <= 1)
    ) {
      peers.push(i);
    }
  }
  return peers;
}

function applyCellTransition(
  state: CrownsState,
  index: number,
  nextValue: CrownsCell,
  autoCross: boolean,
): CrownsState {
  if (state.status !== 'playing' || index < 0 || index >= state.cells.length) {
    return state;
  }
  const prevValue = state.cells[index]!;
  if (prevValue === nextValue) {
    return state;
  }

  const nextCells = [...state.cells];
  const nextAuto = cloneAutoCrossedBy(state.autoCrossedBy);
  const undoStack = pushUndo(state);

  // Removing a crown cleanly restores cells that were ONLY auto-crossed by this crown.
  if (prevValue === 'crown') {
    for (let i = 0; i < nextAuto.length; i++) {
      const list = nextAuto[i]!;
      const pos = list.indexOf(index);
      if (pos !== -1) {
        list.splice(pos, 1);
        if (list.length === 0 && nextCells[i] === 'crossed') {
          nextCells[i] = 'empty';
        }
      }
    }
  }

  // Manually changing a cell clears its auto-cross ownership tags.
  nextAuto[index] = [];
  nextCells[index] = nextValue;

  // Placing a crown with Auto-Cross marks empty peer cells and records ownership.
  if (nextValue === 'crown' && autoCross) {
    const peers = getPeerIndices(state.size, state.regions, index);
    for (const peer of peers) {
      if (nextCells[peer] === 'empty') {
        nextCells[peer] = 'crossed';
        nextAuto[peer]!.push(index);
      } else if (nextCells[peer] === 'crossed' && nextAuto[peer]!.length > 0) {
        if (!nextAuto[peer]!.includes(index)) {
          nextAuto[peer]!.push(index);
        }
      }
    }
  }

  const conflicts = findCrownsConflicts(state.size, state.regions, nextCells);
  const placed = countCrownsPlaced(nextCells);
  const won = placed === state.size && conflicts.length === 0;

  return {
    ...state,
    cells: nextCells,
    autoCrossedBy: nextAuto,
    conflicts,
    undoStack,
    status: won ? 'won' : 'playing',
    feedback: won
      ? 'All crowns placed!'
      : conflicts.length > 0
        ? `${conflicts.length} conflicting ${conflicts.length === 1 ? 'crown' : 'crowns'}.`
        : null,
  };
}

export function createCrownsState(puzzle: CrownsPuzzle): CrownsState {
  const total = puzzle.size * puzzle.size;
  return {
    puzzleId: puzzle.id,
    difficulty: puzzle.difficulty,
    size: puzzle.size,
    isDaily: Boolean(puzzle.dailyDate),
    ...(puzzle.dailyDate ? { dailyDate: puzzle.dailyDate } : {}),
    seed: puzzle.seed,
    engineVersion: puzzle.engineVersion,
    regions: [...puzzle.regions],
    cells: Array<CrownsCell>(total).fill('empty'),
    autoCrossedBy: Array.from({ length: total }, () => []),
    conflicts: [],
    undoStack: [],
    elapsedMs: 0,
    status: 'playing',
    feedback: null,
  };
}

export function reduceCrowns(state: CrownsState, action: CrownsAction): CrownsState {
  switch (action.type) {
    case 'cycleCell': {
      if (state.status !== 'playing' || action.index < 0 || action.index >= state.cells.length) {
        return state;
      }
      const cur = state.cells[action.index]!;
      const next: CrownsCell =
        cur === 'empty' ? 'crossed' : cur === 'crossed' ? 'crown' : 'empty';
      return applyCellTransition(state, action.index, next, action.autoCross);
    }

    case 'setCell':
      return applyCellTransition(state, action.index, action.value, action.autoCross);

    case 'applyDragCross': {
      if (state.status !== 'playing' || action.indices.length === 0) {
        return state;
      }
      const nextCells = [...state.cells];
      const nextAuto = cloneAutoCrossedBy(state.autoCrossedBy);
      let changed = false;

      for (const idx of action.indices) {
        if (idx < 0 || idx >= nextCells.length) continue;
        // Never overwrite placed crowns during drag-to-cross.
        if (nextCells[idx] === 'crown') continue;
        if (action.target === 'crossed' && nextCells[idx] === 'empty') {
          nextCells[idx] = 'crossed';
          nextAuto[idx] = [];
          changed = true;
        } else if (action.target === 'empty' && nextCells[idx] === 'crossed') {
          nextCells[idx] = 'empty';
          nextAuto[idx] = [];
          changed = true;
        }
      }

      if (!changed) {
        return state;
      }
      return {
        ...state,
        cells: nextCells,
        autoCrossedBy: nextAuto,
        undoStack: pushUndo(state),
        feedback: null,
      };
    }

    case 'undo': {
      if (state.status !== 'playing' || state.undoStack.length === 0) {
        return state;
      }
      const prev = state.undoStack[state.undoStack.length - 1]!;
      const nextCells = [...prev.cells];
      return {
        ...state,
        cells: nextCells,
        autoCrossedBy: cloneAutoCrossedBy(prev.autoCrossedBy),
        conflicts: findCrownsConflicts(state.size, state.regions, nextCells),
        undoStack: state.undoStack.slice(0, -1),
        feedback: null,
      };
    }

    case 'clearBoard': {
      if (state.status !== 'playing') {
        return state;
      }
      const total = state.size * state.size;
      const hasAny = state.cells.some((c) => c !== 'empty');
      if (!hasAny) {
        return state;
      }
      return {
        ...state,
        cells: Array<CrownsCell>(total).fill('empty'),
        autoCrossedBy: Array.from({ length: total }, () => []),
        conflicts: [],
        undoStack: pushUndo(state),
        feedback: 'Board cleared.',
      };
    }

    case 'markWon':
      if (state.status === 'won') {
        return state;
      }
      return {
        ...state,
        conflicts: [],
        status: 'won',
        feedback: 'All crowns placed!',
      };

    case 'tick':
      if (state.status !== 'playing' || action.deltaMs <= 0) {
        return state;
      }
      return { ...state, elapsedMs: state.elapsedMs + action.deltaMs };

    case 'setFeedback':
      if (state.feedback === action.feedback) {
        return state;
      }
      return { ...state, feedback: action.feedback };
  }
}
