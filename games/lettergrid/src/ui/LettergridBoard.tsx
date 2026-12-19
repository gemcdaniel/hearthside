import { useCallback, useRef, useState, type CSSProperties } from 'react';
import {
  applyDragStep,
  applyTapStep,
  isCellInPath,
  resolveGridCellWithForgiveness,
  sameCell,
} from '../engine/path';
import type { CellCoord } from '../engine/types';

export interface LettergridBoardProps {
  readonly size: number;
  readonly cells: readonly string[];
  readonly activePath: readonly CellCoord[];
  readonly paused: boolean;
  readonly disabled: boolean;
  readonly onPathChange: (nextPath: readonly CellCoord[]) => void;
  readonly onSubmitPath: (path: readonly CellCoord[]) => void;
  readonly onResume: () => void;
  readonly onStepSfx: () => void;
}

function coordKey(row: number, col: number): string {
  return `${row}:${col}`;
}

export function LettergridBoard({
  size,
  cells,
  activePath,
  paused,
  disabled,
  onPathChange,
  onSubmitPath,
  onResume,
  onStepSfx,
}: LettergridBoardProps) {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const cellRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const dragPointerIdRef = useRef<number | null>(null);
  const didDragMoveRef = useRef(false);
  const dragPathRef = useRef<readonly CellCoord[]>([]);
  const [focusedCell, setFocusedCell] = useState<CellCoord>({ row: 0, col: 0 });

  const focusCell = useCallback((coord: CellCoord) => {
    setFocusedCell(coord);
    const el = cellRefs.current.get(coordKey(coord.row, coord.col));
    el?.focus();
  }, []);

  const handleGridPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || paused || event.button !== 0) {
      return;
    }
    const target = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-row]');
    if (!target) {
      return;
    }
    const row = Number(target.dataset.row);
    const col = Number(target.dataset.col);
    if (!Number.isInteger(row) || !Number.isInteger(col)) {
      return;
    }

    const coord: CellCoord = { row, col };
    setFocusedCell(coord);
    dragPointerIdRef.current = event.pointerId;
    didDragMoveRef.current = false;
    dragPathRef.current = [coord];
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic pointer capture failures in non-browser tests.
    }
  };

  const handleGridPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || paused || dragPointerIdRef.current !== event.pointerId) {
      return;
    }
    const gridEl = gridRef.current;
    if (!gridEl) {
      return;
    }
    const rect = gridEl.getBoundingClientRect();
    const hit = resolveGridCellWithForgiveness(event.clientX, event.clientY, rect, size);
    if (!hit) {
      return;
    }

    const prevPath = dragPathRef.current;
    const nextPath = applyDragStep(prevPath, hit);
    if (nextPath !== prevPath) {
      didDragMoveRef.current = true;
      dragPathRef.current = nextPath;
      onPathChange(nextPath);
      onStepSfx();
    }
  };

  const finishPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragPointerIdRef.current !== event.pointerId) {
      return;
    }
    dragPointerIdRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if capture was never acquired.
    }

    const dragged = didDragMoveRef.current;
    const traced = dragPathRef.current;
    didDragMoveRef.current = false;
    dragPathRef.current = [];

    if (dragged) {
      if (traced.length >= 2) {
        onSubmitPath(traced);
      } else {
        onPathChange([]);
      }
      return;
    }

    // Single tap without drag movement -> tap-to-chain workflow.
    const tapped = traced[0];
    if (!tapped || disabled || paused) {
      return;
    }
    const step = applyTapStep(activePath, tapped);
    if (step.action === 'submit') {
      onSubmitPath(step.nextPath);
    } else {
      onPathChange(step.nextPath);
      if (step.action === 'select' || step.action === 'backtrack') {
        onStepSfx();
      }
    }
  };

  const handleGridPointerCancel = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragPointerIdRef.current !== event.pointerId) {
      return;
    }
    dragPointerIdRef.current = null;
    didDragMoveRef.current = false;
    dragPathRef.current = [];
    onPathChange([]);
  };

  const handleCellKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    row: number,
    col: number,
  ) => {
    if (disabled || paused) {
      return;
    }
    switch (event.key) {
      case 'ArrowUp':
        event.preventDefault();
        focusCell({ row: Math.max(0, row - 1), col });
        return;
      case 'ArrowDown':
        event.preventDefault();
        focusCell({ row: Math.min(size - 1, row + 1), col });
        return;
      case 'ArrowLeft':
        event.preventDefault();
        focusCell({ row, col: Math.max(0, col - 1) });
        return;
      case 'ArrowRight':
        event.preventDefault();
        focusCell({ row, col: Math.min(size - 1, col + 1) });
        return;
      case ' ': {
        event.preventDefault();
        const step = applyTapStep(activePath, { row, col });
        if (step.action === 'submit') {
          onSubmitPath(step.nextPath);
        } else {
          onPathChange(step.nextPath);
          if (step.action === 'select' || step.action === 'backtrack') {
            onStepSfx();
          }
        }
        return;
      }
      default:
        return;
    }
  };

  const boardStyle = {
    '--lg-size': String(size),
  } as CSSProperties;

  // Compute SVG polyline points in 0..100 normalized grid coordinates.
  const linePoints = activePath
    .map((c) => {
      const x = ((c.col + 0.5) / size) * 100;
      const y = ((c.row + 0.5) / size) * 100;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');

  const headCoord = activePath.length > 0 ? activePath[activePath.length - 1] : null;

  return (
    <div className="hs-lg-board-shell">
      <div
        ref={gridRef}
        className="hs-lg-board"
        style={boardStyle}
        role="grid"
        aria-label={`${size} by ${size} Lettergrid board`}
        data-paused={paused ? 'true' : 'false'}
        onPointerDown={handleGridPointerDown}
        onPointerMove={handleGridPointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={handleGridPointerCancel}
      >
        {activePath.length > 0 ? (
          <svg
            className="hs-lg-path-svg"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            focusable="false"
          >
            {activePath.length >= 2 ? (
              <polyline
                className="hs-lg-path-line"
                points={linePoints}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}
          </svg>
        ) : null}

        {Array.from({ length: size }, (_, row) => (
          <div key={row} className="hs-lg-row" role="row">
            {Array.from({ length: size }, (_, col) => {
              const coord: CellCoord = { row, col };
              const rawCell = cells[row * size + col] ?? '';
              const displayLabel = rawCell === 'QU' ? 'Qu' : rawCell;
              const selected = isCellInPath(activePath, coord);
              const isHead =
                headCoord !== null && headCoord !== undefined && sameCell(headCoord, coord);
              const stepIndex = selected ? activePath.findIndex((c) => sameCell(c, coord)) + 1 : 0;
              const isFocused = focusedCell.row === row && focusedCell.col === col;

              return (
                <button
                  key={coordKey(row, col)}
                  ref={(node) => {
                    const key = coordKey(row, col);
                    if (node) {
                      cellRefs.current.set(key, node);
                    } else {
                      cellRefs.current.delete(key);
                    }
                  }}
                  type="button"
                  role="gridcell"
                  className="hs-lg-tile"
                  data-row={row}
                  data-col={col}
                  data-selected={selected ? 'true' : 'false'}
                  data-head={isHead ? 'true' : 'false'}
                  data-qu={rawCell === 'QU' ? 'true' : 'false'}
                  tabIndex={isFocused ? 0 : -1}
                  aria-selected={selected}
                  aria-label={`Row ${row + 1} column ${col + 1}, ${displayLabel}${selected ? `, step ${stepIndex}` : ''}`}
                  disabled={disabled || paused}
                  onFocus={() => setFocusedCell(coord)}
                  onKeyDown={(event) => handleCellKeyDown(event, row, col)}
                >
                  <span className="hs-lg-tile-face">
                    {paused ? (
                      <span aria-hidden="true">·</span>
                    ) : rawCell === 'QU' ? (
                      <span className="hs-lg-qu-glyph">
                        <span>Q</span>
                        <span className="hs-lg-qu-u">u</span>
                      </span>
                    ) : (
                      rawCell
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {paused ? (
        <div className="hs-lg-pause-curtain" role="status" aria-live="polite">
          <p className="hs-eyebrow">Paused</p>
          <p className="hs-lg-pause-copy">Board hidden while the timer is paused.</p>
          <button type="button" className="hs-btn hs-btn-primary" onClick={onResume}>
            Resume Round
          </button>
        </div>
      ) : null}
    </div>
  );
}
