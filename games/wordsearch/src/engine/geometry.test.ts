import { describe, expect, it } from 'vitest';
import {
  enumerateLineCells,
  extractSelectionWord,
  isValidStraightLine,
  snapLineSelection,
} from './geometry';

describe('Word Search straight-line geometry', () => {
  it('snaps horizontal, vertical, and 45-degree diagonal selections cleanly', () => {
    // Horizontal right & left
    expect(snapLineSelection({ row: 2, col: 1 }, { row: 2, col: 5 }, 8, 8)).toEqual({
      row: 2,
      col: 5,
    });
    expect(snapLineSelection({ row: 2, col: 5 }, { row: 2, col: 1 }, 8, 8)).toEqual({
      row: 2,
      col: 1,
    });

    // Vertical down & up
    expect(snapLineSelection({ row: 1, col: 3 }, { row: 6, col: 3 }, 8, 8)).toEqual({
      row: 6,
      col: 3,
    });
    expect(snapLineSelection({ row: 6, col: 3 }, { row: 1, col: 3 }, 8, 8)).toEqual({
      row: 1,
      col: 3,
    });

    // 45-degree diagonal (down-right, up-left)
    expect(snapLineSelection({ row: 1, col: 1 }, { row: 4, col: 4 }, 8, 8)).toEqual({
      row: 4,
      col: 4,
    });
    expect(snapLineSelection({ row: 5, col: 5 }, { row: 2, col: 2 }, 8, 8)).toEqual({
      row: 2,
      col: 2,
    });
  });

  it('snaps off-axis pointer coordinates to the nearest 45-degree axis and clamps to bounds', () => {
    // Slightly off horizontal -> snaps to row 2
    expect(snapLineSelection({ row: 2, col: 0 }, { row: 3, col: 6 }, 8, 8)).toEqual({
      row: 2,
      col: 6,
    });

    // Clamps diagonal to grid edge (row 0..7, col 0..7)
    const snapped = snapLineSelection({ row: 5, col: 5 }, { row: 7, col: 7 }, 6, 6);
    expect(snapped).toEqual({ row: 5, col: 5 });
  });

  it('enumerates line cells and extracts words in forward and reverse directions', () => {
    const grid = ['CATXX', 'XOXOX', 'XXGXX', 'XXXXX', 'XXXXX'];
    expect(isValidStraightLine({ row: 0, col: 0 }, { row: 0, col: 2 })).toBe(true);
    expect(isValidStraightLine({ row: 0, col: 0 }, { row: 1, col: 2 })).toBe(false);

    expect(enumerateLineCells({ row: 0, col: 0 }, { row: 0, col: 2 })).toEqual([
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 0, col: 2 },
    ]);
    expect(extractSelectionWord(grid, { row: 0, col: 0 }, { row: 0, col: 2 })).toBe('CAT');
    expect(extractSelectionWord(grid, { row: 0, col: 2 }, { row: 0, col: 0 })).toBe('TAC');
    expect(extractSelectionWord(grid, { row: 0, col: 0 }, { row: 2, col: 2 })).toBe('COG');
  });
});
