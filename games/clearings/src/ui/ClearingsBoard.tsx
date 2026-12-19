import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClearingsState } from '../engine/types';

export interface ClearingsBoardProps {
  readonly state: ClearingsState;
  readonly onRevealCell: (row: number, col: number) => void;
  readonly onChordCell: (row: number, col: number) => void;
  readonly onToggleFlag: (row: number, col: number) => void;
}

const LONG_PRESS_MS = 350;

export function ClearingsBoard({
  state,
  onRevealCell,
  onChordCell,
  onToggleFlag,
}: ClearingsBoardProps) {
  const { rows, cols, startRow, startCol, difficulty, status, hasStarted, toolMode } = state;
  const startIndex = startRow * cols + startCol;
  const [focusedIndex, setFocusedIndex] = useState<number>(startIndex);
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    setFocusedIndex(startIndex);
  }, [state.puzzleId, startIndex]);

  useEffect(() => clearLongPress, [clearLongPress]);

  const moveFocus = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(rows * cols - 1, nextIdx));
      setFocusedIndex(clamped);
      cellRefs.current[clamped]?.focus();
    },
    [rows, cols],
  );

  const handlePrimaryActivate = useCallback(
    (row: number, col: number, index: number) => {
      if (status !== 'playing') {
        return;
      }
      if (state.revealed[index]) {
        const count = state.adjacentCounts[index] ?? 0;
        if (count > 0) {
          onChordCell(row, col);
        }
        return;
      }
      if (toolMode === 'flag') {
        onToggleFlag(row, col);
        return;
      }
      if (!state.flagged[index]) {
        onRevealCell(row, col);
      }
    },
    [
      status,
      state.revealed,
      state.adjacentCounts,
      state.flagged,
      toolMode,
      onChordCell,
      onToggleFlag,
      onRevealCell,
    ],
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, row: number, col: number, index: number) => {
      longPressFiredRef.current = false;
      if (event.button === 2 || status !== 'playing' || state.revealed[index]) {
        return;
      }
      clearLongPress();
      longPressTimerRef.current = window.setTimeout(() => {
        longPressFiredRef.current = true;
        onToggleFlag(row, col);
      }, LONG_PRESS_MS);
    },
    [status, state.revealed, clearLongPress, onToggleFlag],
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, row: number, col: number, index: number) => {
      switch (event.key) {
        case 'ArrowUp':
          event.preventDefault();
          if (row > 0) moveFocus(index - cols);
          return;
        case 'ArrowDown':
          event.preventDefault();
          if (row < rows - 1) moveFocus(index + cols);
          return;
        case 'ArrowLeft':
          event.preventDefault();
          if (col > 0) moveFocus(index - 1);
          return;
        case 'ArrowRight':
          event.preventDefault();
          if (col < cols - 1) moveFocus(index + 1);
          return;
        case 'Home':
          event.preventDefault();
          moveFocus(row * cols);
          return;
        case 'End':
          event.preventDefault();
          moveFocus(row * cols + cols - 1);
          return;
        case 'f':
        case 'F':
          event.preventDefault();
          if (status === 'playing' && !state.revealed[index]) {
            onToggleFlag(row, col);
          }
          return;
        case ' ':
        case 'Enter':
          event.preventDefault();
          handlePrimaryActivate(row, col, index);
          return;
      }
    },
    [rows, cols, status, state.revealed, moveFocus, onToggleFlag, handlePrimaryActivate],
  );

  const isGameOver = status === 'lost';

  return (
    <div
      className={`hs-cl-board-frame${difficulty === 'hard' ? ' hs-cl-board-frame--hard' : ''}`}
      role="grid"
      aria-label={`Clearings ${rows} by ${cols} board`}
      style={{
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
      }}
    >
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} role="row" style={{ display: 'contents' }}>
          {Array.from({ length: cols }, (_, col) => {
            const index = row * cols + col;
            const revealed = Boolean(state.revealed[index]);
            const flagged = Boolean(state.flagged[index]);
            const isMine = Boolean(state.mines?.[index]);
            const isStartMarker = !hasStarted && !revealed && !flagged && index === startIndex;
            const isHitMine = state.hitMineIndex === index;
            const showMineOnLoss = isGameOver && isMine;
            const showMisflagOnLoss = isGameOver && flagged && !isMine;
            const count = revealed && !isMine ? (state.adjacentCounts[index] ?? 0) : 0;

            const classes = ['hs-cl-cell', `hs-cl-cell--${difficulty}`];
            let ariaLabel = `Row ${row + 1}, column ${col + 1}`;
            let content: React.ReactNode = null;

            if (showMisflagOnLoss) {
              classes.push('hs-cl-cell--misflag');
              ariaLabel += ', wrong flag';
              content = (
                <span className="hs-cl-cell-glyph" aria-hidden="true">
                  ✕
                </span>
              );
            } else if (showMineOnLoss) {
              classes.push('hs-cl-cell--mine');
              if (isHitMine) classes.push('hs-cl-cell--mine-hit');
              ariaLabel += isHitMine ? ', triggered mine' : ', mine';
              content = (
                <span className="hs-cl-cell-glyph" aria-hidden="true">
                  ✹
                </span>
              );
            } else if (revealed) {
              classes.push('hs-cl-cell--revealed');
              if (count > 0) {
                classes.push(`hs-cl-cell--num-${count}`);
                ariaLabel += `, ${count} adjacent ${count === 1 ? 'mine' : 'mines'}`;
                content = count;
              } else {
                ariaLabel += ', cleared empty cell';
              }
            } else if (flagged) {
              classes.push('hs-cl-cell--flagged');
              ariaLabel += ', flagged';
              content = (
                <span className="hs-cl-cell-glyph" aria-hidden="true">
                  ⚑
                </span>
              );
            } else if (isStartMarker) {
              classes.push('hs-cl-cell--hidden', 'hs-cl-cell--start');
              ariaLabel += ', safe starting cell';
              content = (
                <span className="hs-cl-cell-glyph" aria-hidden="true">
                  ★
                </span>
              );
            } else {
              classes.push('hs-cl-cell--hidden');
              ariaLabel += ', hidden';
            }

            return (
              <button
                key={index}
                ref={(el) => {
                  cellRefs.current[index] = el;
                }}
                type="button"
                role="gridcell"
                tabIndex={focusedIndex === index ? 0 : -1}
                className={classes.join(' ')}
                aria-label={ariaLabel}
                data-row={row}
                data-col={col}
                data-testid={`clearings-cell-${row}-${col}`}
                onFocus={() => setFocusedIndex(index)}
                onPointerDown={(e) => handlePointerDown(e, row, col, index)}
                onPointerUp={clearLongPress}
                onPointerLeave={clearLongPress}
                onPointerCancel={clearLongPress}
                onClick={() => {
                  if (longPressFiredRef.current) {
                    longPressFiredRef.current = false;
                    return;
                  }
                  handlePrimaryActivate(row, col, index);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (status === 'playing' && !revealed) {
                    onToggleFlag(row, col);
                  }
                }}
                onKeyDown={(e) => handleKeyDown(e, row, col, index)}
              >
                {content}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
