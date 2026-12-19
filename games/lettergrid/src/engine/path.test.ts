import { describe, expect, it } from 'vitest';
import {
  applyDragStep,
  applyTapStep,
  areCellsAdjacent,
  findPathForTypedPrefix,
  resolveGridCellWithForgiveness,
  scoreLettergridLength,
  spellPathWord,
} from './path';

const CELLS_4X4 = [
  'QU', 'E', 'S', 'T',
  'I', 'E', 'T', 'I',
  'T', 'N', 'O', 'O',
  'C', 'A', 'T', 'N',
];

describe('Lettergrid path helpers', () => {
  it('validates 8-directional adjacency and rejects same-cell or jumps', () => {
    expect(areCellsAdjacent({ row: 1, col: 1 }, { row: 0, col: 0 })).toBe(true);
    expect(areCellsAdjacent({ row: 1, col: 1 }, { row: 1, col: 2 })).toBe(true);
    expect(areCellsAdjacent({ row: 1, col: 1 }, { row: 2, col: 0 })).toBe(true);
    expect(areCellsAdjacent({ row: 1, col: 1 }, { row: 1, col: 1 })).toBe(false);
    expect(areCellsAdjacent({ row: 0, col: 0 }, { row: 0, col: 2 })).toBe(false);
  });

  it('supports drag backtracking onto previous tile and blocks reuse', () => {
    let path = applyDragStep([], { row: 0, col: 0 });
    path = applyDragStep(path, { row: 1, col: 0 });
    path = applyDragStep(path, { row: 2, col: 0 });
    expect(spellPathWord(CELLS_4X4, 4, path)).toBe('QUIT');

    // Backtrack to (1,0)
    path = applyDragStep(path, { row: 1, col: 0 });
    expect(path).toHaveLength(2);
    expect(spellPathWord(CELLS_4X4, 4, path)).toBe('QUI');

    // Ignore non-adjacent jump
    const jumped = applyDragStep(path, { row: 3, col: 3 });
    expect(jumped).toHaveLength(2);

    // Ignore reusing already visited (0,0)? Wait (0,0) IS previous so it backtracks to 1 cell
    const backToStart = applyDragStep(path, { row: 0, col: 0 });
    expect(backToStart).toHaveLength(1);
  });

  it('supports tap-to-chain submit, backtrack, clear, and restart on non-adjacent tap', () => {
    const s1 = applyTapStep([], { row: 3, col: 0 });
    expect(s1.action).toBe('select');

    const s2 = applyTapStep(s1.nextPath, { row: 3, col: 1 });
    expect(s2.action).toBe('select');

    const sSubmit = applyTapStep(s2.nextPath, { row: 3, col: 1 });
    expect(sSubmit.action).toBe('submit');

    const sBack = applyTapStep(s2.nextPath, { row: 3, col: 0 });
    expect(sBack.action).toBe('backtrack');
    expect(sBack.nextPath).toHaveLength(1);

    const sClear = applyTapStep(sBack.nextPath, { row: 3, col: 0 });
    expect(sClear.action).toBe('clear');
    expect(sClear.nextPath).toHaveLength(0);

    const sJump = applyTapStep(s2.nextPath, { row: 0, col: 0 });
    expect(sJump.action).toBe('select');
    expect(sJump.nextPath).toEqual([{ row: 0, col: 0 }]);
  });

  it('scores letter lengths accurately and supports QU tile expansion', () => {
    expect(scoreLettergridLength(2, 3)).toBe(0);
    expect(scoreLettergridLength(3, 3)).toBe(1);
    expect(scoreLettergridLength(3, 4)).toBe(0);
    expect(scoreLettergridLength(4, 3)).toBe(1);
    expect(scoreLettergridLength(5, 3)).toBe(2);
    expect(scoreLettergridLength(6, 3)).toBe(3);
    expect(scoreLettergridLength(7, 3)).toBe(5);
    expect(scoreLettergridLength(8, 3)).toBe(11);

    const quPath = findPathForTypedPrefix(CELLS_4X4, 4, 'QUEST');
    expect(quPath).not.toBeNull();
    expect(spellPathWord(CELLS_4X4, 4, quPath!)).toBe('QUEST');

    const partialQ = findPathForTypedPrefix(CELLS_4X4, 4, 'Q');
    expect(partialQ).toEqual([{ row: 0, col: 0 }]);
  });

  it('applies diagonal hit-box forgiveness so tile corners do not clip neighbors', () => {
    const rect = { left: 0, top: 0, width: 400, height: 400 };
    // Center of cell (1,1) -> (150, 150)
    expect(resolveGridCellWithForgiveness(150, 150, rect, 4)).toEqual({ row: 1, col: 1 });
    // Far corner of cell (1,1) -> (102, 102) is outside inner 0.38 radius
    expect(resolveGridCellWithForgiveness(102, 102, rect, 4)).toBeNull();
  });
});
