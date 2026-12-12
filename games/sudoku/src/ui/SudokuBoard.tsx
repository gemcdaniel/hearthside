import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { BOARD_SIZE, GRID_SIZE, digitBit, hasDigitBit, maskToDigits } from '../engine/boardMath';
import { getRegionCells, getTier1Region, type ActiveHintState } from '../engine/hints';
import {
  getDuplicateConflicts,
  getHighlightMap,
  getVisibleNotes,
  getWrongValueCells,
} from '../engine/selectors';
import type { SudokuState } from '../engine/types';

const ROW_INDICES = Array.from({ length: GRID_SIZE }, (_, r) => r);
const COL_INDICES = Array.from({ length: GRID_SIZE }, (_, c) => c);
const NOTE_DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const THIN_LINE_POSITIONS = [100, 200, 400, 500, 700, 800] as const;
const BOX_LINE_POSITIONS = [300, 600] as const;

export interface SudokuBoardProps {
  readonly state: SudokuState;
  readonly flagDuplicateConflicts: boolean;
  readonly flagWrongValues: boolean;
  readonly highlightMatchingNotes?: boolean;
  readonly concealed?: boolean;
  readonly activeHint?: ActiveHintState;
  readonly popCells?: ReadonlySet<number>;
  readonly popSeq?: number;
  readonly sweepDelayByCell?: Readonly<Record<number, number>>;
  readonly sweepSeq?: number;
  readonly nudgeCells?: ReadonlySet<number>;
  readonly nudgeSeq?: number;
  readonly victoryRipple?: boolean;
  readonly pauseResumeBtnRef?: RefObject<HTMLButtonElement | null>;
  readonly onSelectCell: (cell: number) => void;
  readonly onResume: () => void;
  readonly stageOverlay?: ReactNode;
}

export function SudokuBoard({
  state,
  flagDuplicateConflicts,
  flagWrongValues,
  highlightMatchingNotes = true,
  concealed = false,
  activeHint,
  popCells,
  popSeq = 0,
  sweepDelayByCell,
  sweepSeq = 0,
  nudgeCells,
  nudgeSeq = 0,
  victoryRipple = false,
  pauseResumeBtnRef,
  onSelectCell,
  onResume,
  stageOverlay,
}: SudokuBoardProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef<(HTMLButtonElement | null)[]>(
    Array.from({ length: BOARD_SIZE }, () => null),
  );

  const isConcealed = state.paused || concealed;

  useEffect(() => {
    if (isConcealed || state.selectedCell === null) {
      return;
    }
    const gridEl = gridRef.current;
    const activeEl = document.activeElement;
    if (!gridEl || !(activeEl instanceof Node) || !gridEl.contains(activeEl)) {
      return;
    }
    const targetCell = cellRefs.current[state.selectedCell];
    if (targetCell && targetCell !== activeEl) {
      targetCell.focus({ preventScroll: true });
    }
  }, [state.selectedCell, isConcealed]);

  const highlights = getHighlightMap(state);
  const peerSet = new Set(highlights.peers);
  const sameDigitSet = new Set(highlights.sameDigit);

  const conflictSet = flagDuplicateConflicts
    ? new Set(getDuplicateConflicts(state.cells))
    : new Set<number>();

  const wrongSet = new Set<number>(state.checkedWrongCells);
  if (flagWrongValues) {
    for (const idx of getWrongValueCells(state.cells, state.puzzle.solution)) {
      wrongSet.add(idx);
    }
  }

  const issueCellSet = new Set<number>();
  const regionCellSet = new Set<number>();
  const driverCellSet = new Set<number>();
  const placementByCell = new Map<number, number>();
  const elimMaskByCell = new Map<number, number>();

  if (!isConcealed && activeHint) {
    if (activeHint.kind === 'issue') {
      for (const idx of activeHint.cells) {
        issueCellSet.add(idx);
      }
    } else if (activeHint.kind === 'step') {
      const region =
        activeHint.tier === 1 ? getTier1Region(activeHint.step) : activeHint.step.region;
      for (const idx of getRegionCells(region)) {
        regionCellSet.add(idx);
      }
      if (activeHint.tier === 3) {
        for (const idx of activeHint.step.drivingCells) {
          driverCellSet.add(idx);
        }
        for (const p of activeHint.step.placements) {
          placementByCell.set(p.cell, p.digit);
        }
        for (const e of activeHint.step.eliminations) {
          const prev = elimMaskByCell.get(e.cell) ?? 0;
          elimMaskByCell.set(e.cell, prev | digitBit(e.digit));
        }
      }
    }
  }

  const selectedCellObj = state.selectedCell !== null ? state.cells[state.selectedCell] : undefined;
  const selectedDigit = selectedCellObj?.value ?? 0;
  const activeTabIndex = state.selectedCell ?? 0;

  return (
    <div className="hs-sudoku-frame">
      <div className="hs-sudoku-stage">
        <div
          ref={gridRef}
          className="hs-sudoku-grid"
          role="grid"
          aria-label="9 by 9 Sudoku board"
          aria-rowcount={GRID_SIZE}
          aria-colcount={GRID_SIZE}
          data-autoshow={state.autoShowEnabled ? 'true' : 'false'}
          data-victory-ripple={victoryRipple && !isConcealed ? 'true' : 'false'}
        >
          {ROW_INDICES.map((row) => (
            <div key={row} className="hs-sudoku-row" role="row" aria-rowindex={row + 1}>
              {COL_INDICES.map((col) => {
                const idx = row * GRID_SIZE + col;
                const cell = state.cells[idx];
                if (!cell) {
                  return null;
                }
                const isSelected = highlights.selected === idx;
                const isSameDigit = sameDigitSet.has(idx);
                const isPeer = peerSet.has(idx);
                const highlightKind = isSelected
                  ? 'selected'
                  : isSameDigit
                    ? 'same-digit'
                    : isPeer
                      ? 'peer'
                      : 'none';

                const isConflict = !isConcealed && conflictSet.has(idx);
                const isWrong = !isConcealed && wrongSet.has(idx);
                const visibleNotesMask = isConcealed ? 0 : getVisibleNotes(state, idx);
                const visibleNotesDigits =
                  visibleNotesMask !== 0 ? maskToDigits(visibleNotesMask) : [];
                const elimMask = elimMaskByCell.get(idx) ?? 0;
                const previewDigit = placementByCell.get(idx);

                const isHintIssue = issueCellSet.has(idx);
                const isHintTarget = previewDigit !== undefined || elimMask !== 0;
                const isHintDriver = driverCellSet.has(idx);
                const isHintRegion = regionCellSet.has(idx);
                const hintRole = isHintIssue
                  ? 'issue'
                  : isHintTarget
                    ? 'target'
                    : isHintDriver
                      ? 'driver'
                      : isHintRegion
                        ? 'region'
                        : 'none';

                const ariaParts = [`Row ${row + 1}, Column ${col + 1}`];
                if (!isConcealed) {
                  if (cell.value !== 0) {
                    ariaParts.push(`${cell.given ? 'given ' : ''}${cell.value}`);
                  } else {
                    ariaParts.push('empty');
                    if (visibleNotesDigits.length > 0) {
                      ariaParts.push(`notes ${visibleNotesDigits.join(', ')}`);
                    }
                  }
                  if (isConflict) ariaParts.push('conflict');
                  if (isWrong) ariaParts.push('wrong value');
                  if (isHintIssue) ariaParts.push('hint issue');
                  if (isHintTarget) ariaParts.push('hint target');
                  if (isHintDriver) ariaParts.push('hint clue cell');
                }
                if (isSelected) ariaParts.push('selected');

                const sweepDelay = !isConcealed ? sweepDelayByCell?.[idx] : undefined;
                const isUnitCompleted = sweepDelay !== undefined;
                const isPopped = !isConcealed && Boolean(popCells?.has(idx));
                const isNudged = !isConcealed && Boolean(nudgeCells?.has(idx));

                return (
                  <button
                    key={idx}
                    ref={(el) => {
                      cellRefs.current[idx] = el;
                    }}
                    type="button"
                    role="gridcell"
                    className="hs-sudoku-cell"
                    data-highlight={highlightKind}
                    data-hint-role={hintRole}
                    data-given={cell.given ? 'true' : 'false'}
                    data-conflict={isConflict ? 'true' : 'false'}
                    data-wrong={isWrong ? 'true' : 'false'}
                    data-autoshow={state.autoShowEnabled ? 'true' : 'false'}
                    data-unit-complete={isUnitCompleted ? 'true' : 'false'}
                    data-nudge={isNudged ? 'true' : 'false'}
                    data-row={row}
                    data-col={col}
                    aria-colindex={col + 1}
                    aria-selected={isSelected}
                    aria-label={ariaParts.join(', ')}
                    tabIndex={idx === activeTabIndex ? 0 : -1}
                    onPointerDown={() => onSelectCell(idx)}
                    onFocus={() => {
                      if (!isConcealed && state.selectedCell !== idx) {
                        onSelectCell(idx);
                      }
                    }}
                    onClick={() => onSelectCell(idx)}
                  >
                    {isUnitCompleted ? (
                      <span
                        key={`sweep-${sweepSeq}`}
                        className="hs-cell-sweep"
                        aria-hidden="true"
                        style={{ animationDelay: `${sweepDelay}ms` }}
                      />
                    ) : null}

                    {victoryRipple && !isConcealed ? (
                      <span
                        className="hs-cell-victory-wave"
                        aria-hidden="true"
                        style={{ animationDelay: `${(row + col) * 28}ms` }}
                      />
                    ) : null}

                    {!isConcealed && cell.value !== 0 ? (
                      <span
                        key={isNudged ? `nudge-${nudgeSeq}` : isPopped ? `pop-${popSeq}` : 'digit'}
                        className="hs-sudoku-digit"
                        data-pop={isPopped ? 'true' : 'false'}
                        data-nudge={isNudged ? 'true' : 'false'}
                      >
                        {cell.value}
                      </span>
                    ) : !isConcealed && previewDigit !== undefined ? (
                      <span className="hs-sudoku-hint-preview" aria-hidden="true">
                        {previewDigit}
                      </span>
                    ) : null}

                    {!isConcealed &&
                    cell.value === 0 &&
                    previewDigit === undefined &&
                    (visibleNotesMask !== 0 || elimMask !== 0) ? (
                      <span className="hs-sudoku-notes" aria-hidden="true">
                        {NOTE_DIGITS.map((digit) => {
                          const isElim = hasDigitBit(elimMask, digit);
                          const shown = hasDigitBit(visibleNotesMask, digit) || isElim;
                          const matchesSelectedDigit =
                            highlightMatchingNotes && shown && !isElim && selectedDigit === digit;
                          return (
                            <span
                              key={digit}
                              className="hs-sudoku-note"
                              data-note-digit={digit}
                              data-active={shown ? 'true' : 'false'}
                              data-note-match={matchesSelectedDigit ? 'true' : 'false'}
                              data-hint-elim={isElim ? 'true' : 'false'}
                            >
                              {shown ? ` ${digit} ` : ''}
                            </span>
                          );
                        })}
                      </span>
                    ) : null}

                    {isConflict ? (
                      <span className="hs-cell-flag hs-cell-flag-conflict" aria-hidden="true">
                        !
                      </span>
                    ) : isWrong || isHintIssue ? (
                      <span className="hs-cell-flag hs-cell-flag-wrong" aria-hidden="true">
                        ×
                      </span>
                    ) : isHintTarget ? (
                      <span className="hs-cell-flag hs-cell-flag-hint-target" aria-hidden="true">
                        ★
                      </span>
                    ) : isHintDriver ? (
                      <span className="hs-cell-flag hs-cell-flag-hint-driver" aria-hidden="true">
                        ◆
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <svg
          className="hs-sudoku-grid-lines"
          data-testid="sudoku-grid-lines-svg"
          viewBox="0 0 900 900"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <g data-line-group="cell">
            {THIN_LINE_POSITIONS.map((pos) => (
              <line
                key={`v-cell-${pos}`}
                x1={pos}
                y1={0}
                x2={pos}
                y2={900}
                className="hs-sudoku-line-cell"
                data-line-kind="cell"
              />
            ))}
            {THIN_LINE_POSITIONS.map((pos) => (
              <line
                key={`h-cell-${pos}`}
                x1={0}
                y1={pos}
                x2={900}
                y2={pos}
                className="hs-sudoku-line-cell"
                data-line-kind="cell"
              />
            ))}
          </g>
          <g data-line-group="box">
            {BOX_LINE_POSITIONS.map((pos) => (
              <line
                key={`v-box-${pos}`}
                x1={pos}
                y1={0}
                x2={pos}
                y2={900}
                className="hs-sudoku-line-box"
                data-line-kind="box"
              />
            ))}
            {BOX_LINE_POSITIONS.map((pos) => (
              <line
                key={`h-box-${pos}`}
                x1={0}
                y1={pos}
                x2={900}
                y2={pos}
                className="hs-sudoku-line-box"
                data-line-kind="box"
              />
            ))}
          </g>
        </svg>

        {state.paused ? (
          <div
            className="hs-sudoku-curtain"
            data-testid="pause-curtain"
            role="region"
            aria-label="Game paused"
          >
            <p className="hs-sudoku-curtain-title">Game Paused</p>
            <p className="hs-sudoku-curtain-subtitle">
              Board hidden and timer stopped while paused.
            </p>
            <button
              ref={pauseResumeBtnRef}
              type="button"
              className="hs-btn hs-btn-primary"
              onClick={onResume}
            >
              Resume Game
            </button>
          </div>
        ) : null}

        {stageOverlay ?? null}
      </div>
    </div>
  );
}
