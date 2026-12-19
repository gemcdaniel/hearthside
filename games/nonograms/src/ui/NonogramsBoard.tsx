import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { recomputeAllClueStatuses } from '../engine/clues';
import { isWrongFilledCell } from '../engine/reducer';
import {
  CELL_CROSSED,
  CELL_FILLED,
  CELL_UNKNOWN,
  type NonogramsCell,
  type NonogramsToolMode,
} from '../engine/types';

export interface NonogramsBoardProps {
  readonly size: number;
  readonly rowClues: readonly (readonly number[])[];
  readonly colClues: readonly (readonly number[])[];
  readonly cells: readonly NonogramsCell[];
  readonly solution?: readonly boolean[];
  readonly toolMode: NonogramsToolMode;
  readonly flagWrongCell: boolean;
  readonly disabled: boolean;
  readonly onApplyStroke: (indices: readonly number[], targetState: NonogramsCell) => void;
  readonly onToggleToolMode: () => void;
  readonly onUndo: () => void;
}

interface DragState {
  readonly pointerId: number;
  readonly startRow: number;
  readonly startCol: number;
  readonly targetState: NonogramsCell;
  readonly axis: 'none' | 'row' | 'col';
  readonly preview: Set<number>;
}

export function NonogramsBoard({
  size,
  rowClues,
  colClues,
  cells,
  solution,
  toolMode,
  flagWrongCell,
  disabled,
  onApplyStroke,
  onToggleToolMode,
  onUndo,
}: NonogramsBoardProps) {
  const [focusPos, setFocusPos] = useState<{ readonly row: number; readonly col: number }>({
    row: 0,
    col: 0,
  });
  const [hoverPos, setHoverPos] = useState<{ readonly row: number; readonly col: number } | null>(
    null,
  );
  const [dragPreview, setDragPreview] = useState<ReadonlySet<number> | null>(null);
  const [dragTarget, setDragTarget] = useState<NonogramsCell | null>(null);

  const dragRef = useRef<DragState | null>(null);
  const cellRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    setFocusPos((prev) => ({
      row: Math.min(prev.row, Math.max(0, size - 1)),
      col: Math.min(prev.col, Math.max(0, size - 1)),
    }));
  }, [size]);

  const clueStatuses = useMemo(
    () => recomputeAllClueStatuses(cells, size, rowClues, colClues),
    [cells, size, rowClues, colClues],
  );

  const activeRow = hoverPos?.row ?? focusPos.row;
  const activeCol = hoverPos?.col ?? focusPos.col;

  const commitDrag = useCallback(() => {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    dragRef.current = null;
    setDragPreview(null);
    setDragTarget(null);
    if (drag.preview.size > 0) {
      onApplyStroke(Array.from(drag.preview), drag.targetState);
    }
  }, [onApplyStroke]);

  useEffect(() => {
    const onWindowUp = () => commitDrag();
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
    return () => {
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowUp);
    };
  }, [commitDrag]);

  const resolveToggleTarget = (current: NonogramsCell, mode: NonogramsToolMode): NonogramsCell => {
    if (mode === 'cross') {
      return current === CELL_CROSSED ? CELL_UNKNOWN : CELL_CROSSED;
    }
    return current === CELL_FILLED ? CELL_UNKNOWN : CELL_FILLED;
  };

  const handleCellPointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    row: number,
    col: number,
  ) => {
    if (disabled) {
      return;
    }
    event.preventDefault();
    const effectiveMode: NonogramsToolMode = event.button === 2 ? 'cross' : toolMode;
    const idx = row * size + col;
    const current = cells[idx] ?? CELL_UNKNOWN;
    const targetState = resolveToggleTarget(current, effectiveMode);

    setFocusPos({ row, col });
    setHoverPos({ row, col });

    const preview = new Set<number>([idx]);
    dragRef.current = {
      pointerId: event.pointerId,
      startRow: row,
      startCol: col,
      targetState,
      axis: 'none',
      preview,
    };
    setDragPreview(new Set(preview));
    setDragTarget(targetState);
  };

  const handleGridPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const el = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
    const btn = el?.closest<HTMLButtonElement>('[data-ng-cell="true"]');
    if (!btn) {
      return;
    }
    const r = Number(btn.dataset.row);
    const c = Number(btn.dataset.col);
    if (!Number.isFinite(r) || !Number.isFinite(c) || r < 0 || c < 0 || r >= size || c >= size) {
      return;
    }

    let axis = drag.axis;
    if (axis === 'none' && (r !== drag.startRow || c !== drag.startCol)) {
      axis = Math.abs(r - drag.startRow) >= Math.abs(c - drag.startCol) ? 'col' : 'row';
    }

    const nextRow = axis === 'row' ? drag.startRow : r;
    const nextCol = axis === 'col' ? drag.startCol : c;
    const idx = nextRow * size + nextCol;

    const nextPreview = new Set(drag.preview);
    nextPreview.add(idx);

    dragRef.current = { ...drag, axis, preview: nextPreview };
    setFocusPos({ row: nextRow, col: nextCol });
    setHoverPos({ row: nextRow, col: nextCol });
    setDragPreview(nextPreview);
  };

  const moveFocus = (nextRow: number, nextCol: number) => {
    const clampedR = Math.max(0, Math.min(size - 1, nextRow));
    const clampedC = Math.max(0, Math.min(size - 1, nextCol));
    setFocusPos({ row: clampedR, col: clampedC });
    cellRefs.current[clampedR * size + clampedC]?.focus();
  };

  const handleCellKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    row: number,
    col: number,
  ) => {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveFocus(row - 1, col);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveFocus(row + 1, col);
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      moveFocus(row, col - 1);
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      moveFocus(row, col + 1);
      return;
    }
    if (disabled) {
      return;
    }
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      const idx = row * size + col;
      const target = resolveToggleTarget(cells[idx] ?? CELL_UNKNOWN, toolMode);
      onApplyStroke([idx], target);
      return;
    }
    if (event.key === 'x' || event.key === 'X') {
      event.preventDefault();
      onToggleToolMode();
      return;
    }
    if (event.key === 'z' || event.key === 'Z') {
      event.preventDefault();
      onUndo();
    }
  };

  const maxRowClueLen = useMemo(() => Math.max(1, ...rowClues.map((rc) => rc.length)), [rowClues]);
  const maxColClueLen = useMemo(() => Math.max(1, ...colClues.map((cc) => cc.length)), [colClues]);

  return (
    <div
      className="hs-ng-board-shell"
      data-size={String(size)}
      style={
        {
          '--ng-size': String(size),
          '--ng-row-clue-len': String(maxRowClueLen),
          '--ng-col-clue-len': String(maxColClueLen),
        } as React.CSSProperties
      }
      onPointerMove={handleGridPointerMove}
      onPointerLeave={() => setHoverPos(null)}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="hs-ng-corner" aria-hidden="true" />

      <div className="hs-ng-col-clues" aria-hidden="true">
        {colClues.map((clues, cIdx) => {
          const doneList = clueStatuses.cols[cIdx] ?? [];
          const allDone = doneList.length > 0 && doneList.every(Boolean);
          return (
            <div
              key={`col-${cIdx}`}
              className="hs-ng-col-clue"
              data-active={activeCol === cIdx ? 'true' : 'false'}
              data-major-right={
                size >= 10 && (cIdx + 1) % 5 === 0 && cIdx + 1 < size ? 'true' : 'false'
              }
              data-all-done={allDone ? 'true' : 'false'}
            >
              {clues.map((n, i) => (
                <span
                  key={i}
                  className="hs-ng-clue-num hs-tabular"
                  data-done={doneList[i] ? 'true' : 'false'}
                >
                  {n}
                </span>
              ))}
            </div>
          );
        })}
      </div>

      <div className="hs-ng-row-clues" aria-hidden="true">
        {rowClues.map((clues, rIdx) => {
          const doneList = clueStatuses.rows[rIdx] ?? [];
          const allDone = doneList.length > 0 && doneList.every(Boolean);
          return (
            <div
              key={`row-${rIdx}`}
              className="hs-ng-row-clue"
              data-active={activeRow === rIdx ? 'true' : 'false'}
              data-major-bottom={
                size >= 10 && (rIdx + 1) % 5 === 0 && rIdx + 1 < size ? 'true' : 'false'
              }
              data-all-done={allDone ? 'true' : 'false'}
            >
              {clues.map((n, i) => (
                <span
                  key={i}
                  className="hs-ng-clue-num hs-tabular"
                  data-done={doneList[i] ? 'true' : 'false'}
                >
                  {n}
                </span>
              ))}
            </div>
          );
        })}
      </div>

      <div className="hs-ng-grid" role="grid" aria-label={`${size} by ${size} Nonograms board`}>
        {Array.from({ length: size }, (_, r) => (
          <div key={`r-${r}`} className="hs-ng-row" role="row">
            {Array.from({ length: size }, (_, c) => {
              const idx = r * size + c;
              const baseState = cells[idx] ?? CELL_UNKNOWN;
              const state = dragPreview?.has(idx) && dragTarget !== null ? dragTarget : baseState;
              const wrong =
                !dragPreview?.has(idx) &&
                isWrongFilledCell({ cells, solution }, idx, flagWrongCell);
              const isFocused = focusPos.row === r && focusPos.col === c;
              const inCrosshair = activeRow === r || activeCol === c;
              const stateLabel =
                state === CELL_FILLED ? 'filled' : state === CELL_CROSSED ? 'crossed out' : 'empty';
              const rowClueText = (rowClues[r] ?? []).join(', ');
              const colClueText = (colClues[c] ?? []).join(', ');

              return (
                <button
                  key={`c-${r}-${c}`}
                  ref={(el) => {
                    cellRefs.current[idx] = el;
                  }}
                  type="button"
                  role="gridcell"
                  tabIndex={isFocused ? 0 : -1}
                  data-ng-cell="true"
                  data-row={r}
                  data-col={c}
                  data-state={
                    state === CELL_FILLED ? 'filled' : state === CELL_CROSSED ? 'crossed' : 'empty'
                  }
                  data-wrong={wrong ? 'true' : 'false'}
                  data-crosshair={inCrosshair ? 'true' : 'false'}
                  data-major-right={
                    size >= 10 && (c + 1) % 5 === 0 && c + 1 < size ? 'true' : 'false'
                  }
                  data-major-bottom={
                    size >= 10 && (r + 1) % 5 === 0 && r + 1 < size ? 'true' : 'false'
                  }
                  className="hs-ng-cell"
                  aria-label={`Row ${r + 1} column ${c + 1}, ${stateLabel}${wrong ? ', does not match clues' : ''}. Row clues ${rowClueText}. Column clues ${colClueText}`}
                  aria-pressed={state === CELL_FILLED}
                  disabled={disabled}
                  onPointerDown={(event) => handleCellPointerDown(event, r, c)}
                  onPointerEnter={() => setHoverPos({ row: r, col: c })}
                  onFocus={() => setFocusPos({ row: r, col: c })}
                  onKeyDown={(event) => handleCellKeyDown(event, r, c)}
                >
                  {state === CELL_CROSSED ? (
                    <span aria-hidden="true" className="hs-ng-cross-mark">
                      ×
                    </span>
                  ) : wrong ? (
                    <span aria-hidden="true" className="hs-ng-wrong-mark">
                      !
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
