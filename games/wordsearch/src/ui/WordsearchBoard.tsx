import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  enumerateLineCells,
  extractSelectionWord,
  isValidStraightLine,
  snapLineSelection,
} from '../engine/geometry';
import type { FoundWordEntry, GridCoord, WordsearchSelection } from '../engine/types';

export interface WordsearchBoardProps {
  readonly rows: number;
  readonly cols: number;
  readonly grid: readonly string[];
  readonly foundWords: readonly FoundWordEntry[];
  readonly disabled?: boolean;
  readonly onSubmitSelection: (selection: WordsearchSelection) => void;
  readonly onPreviewWordChange?: (word: string | null) => void;
}

function sameCoord(a: GridCoord | null, b: GridCoord | null): boolean {
  if (!a || !b) {
    return false;
  }
  return a.row === b.row && a.col === b.col;
}

function coordKey(row: number, col: number): string {
  return `${row}:${col}`;
}

export function WordsearchBoard({
  rows,
  cols,
  grid,
  foundWords,
  disabled = false,
  onSubmitSelection,
  onPreviewWordChange,
}: WordsearchBoardProps) {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const cellRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const dragPointerIdRef = useRef<number | null>(null);
  const dragStartRef = useRef<GridCoord | null>(null);

  const [focusedCell, setFocusedCell] = useState<GridCoord>({ row: 0, col: 0 });
  const [anchorCell, setAnchorCell] = useState<GridCoord | null>(null);
  const [activeSelection, setActiveSelection] = useState<WordsearchSelection | null>(null);
  const prevGridRef = useRef(grid);

  // Reset transient selection only when the board grid actually changes.
  useEffect(() => {
    if (prevGridRef.current === grid) {
      return;
    }
    prevGridRef.current = grid;
    setFocusedCell({ row: 0, col: 0 });
    setAnchorCell(null);
    setActiveSelection(null);
    dragPointerIdRef.current = null;
    dragStartRef.current = null;
    onPreviewWordChange?.(null);
  }, [rows, cols, grid, onPreviewWordChange]);

  const activeCellsSet = useMemo(() => {
    const set = new Set<string>();
    if (!activeSelection) {
      return set;
    }
    if (sameCoord(activeSelection.start, activeSelection.end)) {
      set.add(coordKey(activeSelection.start.row, activeSelection.start.col));
      return set;
    }
    for (const c of enumerateLineCells(activeSelection.start, activeSelection.end)) {
      set.add(coordKey(c.row, c.col));
    }
    return set;
  }, [activeSelection]);

  const updatePreview = useCallback(
    (sel: WordsearchSelection | null) => {
      if (!onPreviewWordChange) {
        return;
      }
      if (!sel) {
        onPreviewWordChange(null);
        return;
      }
      if (sameCoord(sel.start, sel.end)) {
        const ch = grid[sel.start.row]?.[sel.start.col] ?? '';
        onPreviewWordChange(ch || null);
        return;
      }
      const word = extractSelectionWord(grid, sel.start, sel.end);
      onPreviewWordChange(word || null);
    },
    [grid, onPreviewWordChange],
  );

  const clearSelection = useCallback(() => {
    dragPointerIdRef.current = null;
    dragStartRef.current = null;
    setAnchorCell(null);
    setActiveSelection(null);
    onPreviewWordChange?.(null);
  }, [onPreviewWordChange]);

  const resolveCoordFromPoint = useCallback(
    (clientX: number, clientY: number): GridCoord | null => {
      const el = gridRef.current;
      if (!el) {
        return null;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return null;
      }
      const relX = Math.max(0, Math.min(rect.width - 0.01, clientX - rect.left));
      const relY = Math.max(0, Math.min(rect.height - 0.01, clientY - rect.top));
      const col = Math.max(0, Math.min(cols - 1, Math.floor((relX / rect.width) * cols)));
      const row = Math.max(0, Math.min(rows - 1, Math.floor((relY / rect.height) * rows)));
      return { row, col };
    },
    [cols, rows],
  );

  const handleCellPointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    row: number,
    col: number,
  ) => {
    if (disabled || (event.pointerType === 'mouse' && event.button !== 0)) {
      return;
    }
    const cell: GridCoord = { row, col };
    setFocusedCell(cell);

    // Tap-end completes an active tap-start anchor if it forms a valid straight line.
    if (anchorCell && !sameCoord(anchorCell, cell) && isValidStraightLine(anchorCell, cell)) {
      const snapped = snapLineSelection(anchorCell, cell, rows, cols);
      clearSelection();
      onSubmitSelection({ start: anchorCell, end: snapped });
      return;
    }

    if (anchorCell && sameCoord(anchorCell, cell)) {
      clearSelection();
      return;
    }

    dragPointerIdRef.current = event.pointerId;
    dragStartRef.current = cell;
    const nextSel: WordsearchSelection = { start: cell, end: cell };
    setActiveSelection(nextSel);
    updatePreview(nextSel);

    const gridEl = gridRef.current;
    if (gridEl && typeof gridEl.setPointerCapture === 'function') {
      try {
        gridEl.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture failures in synthetic test environments.
      }
    }
  };

  const handleGridPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || dragPointerIdRef.current !== event.pointerId || !dragStartRef.current) {
      return;
    }
    const hovered = resolveCoordFromPoint(event.clientX, event.clientY);
    if (!hovered) {
      return;
    }
    const start = dragStartRef.current;
    const snappedEnd = snapLineSelection(start, hovered, rows, cols);
    const nextSel: WordsearchSelection = { start, end: snappedEnd };
    setActiveSelection(nextSel);
    updatePreview(nextSel);
  };

  const handleGridPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragPointerIdRef.current !== event.pointerId || !dragStartRef.current) {
      return;
    }
    const start = dragStartRef.current;
    const endPoint = resolveCoordFromPoint(event.clientX, event.clientY) ?? start;
    const snappedEnd = snapLineSelection(start, endPoint, rows, cols);

    const gridEl = gridRef.current;
    if (gridEl && typeof gridEl.releasePointerCapture === 'function') {
      try {
        if (gridEl.hasPointerCapture?.(event.pointerId)) {
          gridEl.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore release errors.
      }
    }

    dragPointerIdRef.current = null;
    dragStartRef.current = null;

    if (sameCoord(start, snappedEnd)) {
      // Single tap sets anchor so tap-start + tap-end works cleanly.
      setAnchorCell(start);
      const anchorSel: WordsearchSelection = { start, end: start };
      setActiveSelection(anchorSel);
      updatePreview(anchorSel);
      return;
    }

    setAnchorCell(null);
    setActiveSelection(null);
    onPreviewWordChange?.(null);
    onSubmitSelection({ start, end: snappedEnd });
  };

  const handleGridPointerCancel = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragPointerIdRef.current === event.pointerId) {
      clearSelection();
    }
  };

  const focusCell = (next: GridCoord) => {
    setFocusedCell(next);
    cellRefs.current.get(coordKey(next.row, next.col))?.focus();
    if (anchorCell) {
      const snappedEnd = snapLineSelection(anchorCell, next, rows, cols);
      const nextSel: WordsearchSelection = { start: anchorCell, end: snappedEnd };
      setActiveSelection(nextSel);
      updatePreview(nextSel);
    }
  };

  const handleCellKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    row: number,
    col: number,
  ) => {
    if (disabled) {
      return;
    }
    switch (event.key) {
      case 'ArrowUp':
        event.preventDefault();
        focusCell({ row: Math.max(0, row - 1), col });
        return;
      case 'ArrowDown':
        event.preventDefault();
        focusCell({ row: Math.min(rows - 1, row + 1), col });
        return;
      case 'ArrowLeft':
        event.preventDefault();
        focusCell({ row, col: Math.max(0, col - 1) });
        return;
      case 'ArrowRight':
        event.preventDefault();
        focusCell({ row, col: Math.min(cols - 1, col + 1) });
        return;
      case 'Escape':
        if (anchorCell || activeSelection) {
          event.preventDefault();
          clearSelection();
        }
        return;
      case 'Enter':
      case ' ': {
        event.preventDefault();
        const current: GridCoord = { row, col };
        if (!anchorCell) {
          setAnchorCell(current);
          const anchorSel: WordsearchSelection = { start: current, end: current };
          setActiveSelection(anchorSel);
          updatePreview(anchorSel);
          return;
        }
        if (sameCoord(anchorCell, current)) {
          clearSelection();
          return;
        }
        const snappedEnd = snapLineSelection(anchorCell, current, rows, cols);
        if (isValidStraightLine(anchorCell, snappedEnd)) {
          const submitted: WordsearchSelection = { start: anchorCell, end: snappedEnd };
          clearSelection();
          onSubmitSelection(submitted);
        } else {
          clearSelection();
        }
      }
    }
  };

  const boardStyle = {
    '--ws-cols': String(cols),
    '--ws-rows': String(rows),
  } as CSSProperties;

  return (
    <div
      ref={gridRef}
      className="hs-ws-board"
      style={boardStyle}
      role="grid"
      aria-label={`${rows} by ${cols} Word Search grid`}
      onPointerMove={handleGridPointerMove}
      onPointerUp={handleGridPointerUp}
      onPointerCancel={handleGridPointerCancel}
    >
      <svg
        className="hs-ws-overlay-svg"
        viewBox={`0 0 ${cols * 100} ${rows * 100}`}
        aria-hidden="true"
        focusable="false"
      >
        {foundWords.map((entry) => (
          <g key={`${entry.word}:${entry.startRow}:${entry.startCol}`}>
            <line
              x1={entry.startCol * 100 + 50}
              y1={entry.startRow * 100 + 50}
              x2={entry.endCol * 100 + 50}
              y2={entry.endRow * 100 + 50}
              stroke={`var(--hs-ws-hl-${entry.colorIndex}-stroke)`}
              strokeWidth={70}
              strokeLinecap="round"
              strokeOpacity={0.35}
            />
            <line
              x1={entry.startCol * 100 + 50}
              y1={entry.startRow * 100 + 50}
              x2={entry.endCol * 100 + 50}
              y2={entry.endRow * 100 + 50}
              stroke={`var(--hs-ws-hl-${entry.colorIndex}-fill)`}
              strokeWidth={62}
              strokeLinecap="round"
            />
          </g>
        ))}

        {activeSelection ? (
          <line
            x1={activeSelection.start.col * 100 + 50}
            y1={activeSelection.start.row * 100 + 50}
            x2={activeSelection.end.col * 100 + 50}
            y2={activeSelection.end.row * 100 + 50}
            stroke="var(--hs-ws-select-stroke)"
            strokeWidth={66}
            strokeLinecap="round"
            strokeOpacity={0.38}
          />
        ) : null}
      </svg>

      {grid.map((rowStr, rIdx) => (
        <div key={rIdx} role="row" className="hs-ws-row">
          {Array.from(rowStr).map((letter, cIdx) => {
            const key = coordKey(rIdx, cIdx);
            const isFocused = focusedCell.row === rIdx && focusedCell.col === cIdx;
            const isAnchor =
              anchorCell !== null && anchorCell.row === rIdx && anchorCell.col === cIdx;
            const isSelected = activeCellsSet.has(key);
            return (
              <button
                key={key}
                ref={(el) => {
                  if (el) {
                    cellRefs.current.set(key, el);
                  } else {
                    cellRefs.current.delete(key);
                  }
                }}
                type="button"
                role="gridcell"
                tabIndex={isFocused ? 0 : -1}
                data-row={rIdx}
                data-col={cIdx}
                data-anchor={isAnchor ? 'true' : undefined}
                data-selected={isSelected ? 'true' : undefined}
                aria-selected={isSelected || isAnchor}
                aria-label={`Row ${rIdx + 1} column ${cIdx + 1}, ${letter}${isAnchor ? ', start anchor' : ''}`}
                className="hs-ws-cell"
                onPointerDown={(event) => handleCellPointerDown(event, rIdx, cIdx)}
                onKeyDown={(event) => handleCellKeyDown(event, rIdx, cIdx)}
              >
                <span className="hs-ws-cell-letter">{letter}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
