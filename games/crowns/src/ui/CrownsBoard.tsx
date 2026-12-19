import { useCallback, useEffect, useRef, useState } from 'react';
import type { CrownsCell, CrownsState } from '../engine/types';

export interface CrownsBoardProps {
  readonly state: CrownsState;
  readonly highlightConflicts: boolean;
  readonly onCycleCell: (index: number) => void;
  readonly onSetCell: (index: number, value: CrownsCell) => void;
  readonly onDragCrossBatch: (indices: readonly number[], target: 'crossed' | 'empty') => void;
  readonly onUndo: () => void;
}

export function CrownsBoard({
  state,
  highlightConflicts,
  onCycleCell,
  onSetCell,
  onDragCrossBatch,
  onUndo,
}: CrownsBoardProps) {
  const { size, regions, cells, conflicts, status } = state;
  const conflictSet = new Set(highlightConflicts ? conflicts : []);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startIdx: number;
    dragged: boolean;
    target: 'crossed' | 'empty';
    visited: number[];
  } | null>(null);

  useEffect(() => {
    setFocusedIndex(0);
  }, [state.puzzleId]);

  const moveFocus = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(size * size - 1, nextIdx));
      setFocusedIndex(clamped);
      cellRefs.current[clamped]?.focus();
    },
    [size],
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, index: number) => {
      if (status !== 'playing' || event.button !== 0) return;
      const cell = cells[index]!;
      dragRef.current = {
        active: true,
        pointerId: event.pointerId,
        startIdx: index,
        dragged: false,
        target: cell === 'crossed' ? 'empty' : 'crossed',
        visited: [index],
      };
    },
    [status, cells],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || !drag.active || drag.pointerId !== event.pointerId || status !== 'playing') {
        return;
      }
      const el = document.elementFromPoint(event.clientX, event.clientY);
      const cellBtn = el?.closest?.('[data-index]') as HTMLElement | null;
      if (!cellBtn) return;
      const idx = Number(cellBtn.dataset.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= size * size) return;
      if (drag.visited.includes(idx)) return;
      drag.dragged = true;
      drag.visited.push(idx);
      onDragCrossBatch([...drag.visited], drag.target);
    },
    [status, size, onDragCrossBatch],
  );

  const endDrag = useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (!drag.dragged && status === 'playing') {
      onCycleCell(drag.startIdx);
    }
  }, [status, onCycleCell]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, row: number, col: number, index: number) => {
      switch (event.key) {
        case 'ArrowUp':
          event.preventDefault();
          if (row > 0) moveFocus(index - size);
          return;
        case 'ArrowDown':
          event.preventDefault();
          if (row < size - 1) moveFocus(index + size);
          return;
        case 'ArrowLeft':
          event.preventDefault();
          if (col > 0) moveFocus(index - 1);
          return;
        case 'ArrowRight':
          event.preventDefault();
          if (col < size - 1) moveFocus(index + 1);
          return;
        case 'Home':
          event.preventDefault();
          moveFocus(row * size);
          return;
        case 'End':
          event.preventDefault();
          moveFocus(row * size + size - 1);
          return;
        case ' ':
        case 'Enter':
          event.preventDefault();
          onCycleCell(index);
          return;
        case 'x':
        case 'X':
          event.preventDefault();
          onSetCell(index, cells[index] === 'crossed' ? 'empty' : 'crossed');
          return;
        case 'c':
        case 'C':
          event.preventDefault();
          onSetCell(index, cells[index] === 'crown' ? 'empty' : 'crown');
          return;
        case 'z':
        case 'Z':
          event.preventDefault();
          onUndo();
          return;
      }
    },
    [size, cells, moveFocus, onCycleCell, onSetCell, onUndo],
  );

  return (
    <div
      className="hs-cr-board"
      role="grid"
      aria-label={`Crowns ${size} by ${size} board`}
      style={{
        gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${size}, minmax(0, 1fr))`,
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={() => {
        dragRef.current = null;
      }}
    >
      {Array.from({ length: size }, (_, row) => (
        <div key={row} role="row" style={{ display: 'contents' }}>
          {Array.from({ length: size }, (_, col) => {
            const index = row * size + col;
            const rid = regions[index] ?? 0;
            const cell = cells[index] ?? 'empty';
            const isConflict = cell === 'crown' && conflictSet.has(index);

            const bt = row > 0 && regions[(row - 1) * size + col] !== rid;
            const br = col < size - 1 && regions[row * size + col + 1] !== rid;
            const bb = row < size - 1 && regions[(row + 1) * size + col] !== rid;
            const bl = col > 0 && regions[row * size + col - 1] !== rid;

            const stateLabel = cell === 'crown' ? (isConflict ? 'crown, conflict' : 'crown') : cell;
            const ariaLabel = `Row ${row + 1}, Column ${col + 1}, Region ${rid + 1}, ${stateLabel}`;

            return (
              <button
                key={index}
                ref={(el) => {
                  cellRefs.current[index] = el;
                }}
                type="button"
                role="gridcell"
                tabIndex={focusedIndex === index ? 0 : -1}
                className={`hs-cr-cell${isConflict ? ' hs-cr-cell--conflict' : ''}`}
                data-region={rid % 10}
                data-index={index}
                data-row={row}
                data-col={col}
                data-state={cell}
                data-bt={bt ? 'true' : undefined}
                data-br={br ? 'true' : undefined}
                data-bb={bb ? 'true' : undefined}
                data-bl={bl ? 'true' : undefined}
                data-testid={`crowns-cell-${row}-${col}`}
                aria-label={ariaLabel}
                onFocus={() => setFocusedIndex(index)}
                onPointerDown={(e) => handlePointerDown(e, index)}
                onKeyDown={(e) => handleKeyDown(e, row, col, index)}
              >
                {cell === 'crown' ? (
                  <>
                    <span className="hs-cr-glyph hs-cr-glyph--crown" aria-hidden="true">
                      ♛
                    </span>
                    {isConflict ? (
                      <span className="hs-cr-conflict-dot" aria-hidden="true">
                        !
                      </span>
                    ) : null}
                  </>
                ) : cell === 'crossed' ? (
                  <span className="hs-cr-glyph hs-cr-glyph--cross" aria-hidden="true">
                    ×
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
