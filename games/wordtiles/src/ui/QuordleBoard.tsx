import { type CSSProperties, useState } from 'react';
import type { QuordleBoardState, TileState, WordtilesGameStatus } from '../engine/types';

export interface QuordleBoardProps {
  readonly boards: readonly QuordleBoardState[];
  readonly maxGuesses: number;
  readonly currentInput: string;
  readonly status: WordtilesGameStatus;
  readonly shakeNonce: number;
  readonly lastCommittedRow: number | null;
}

function describeTileState(state: TileState | 'filled' | 'empty'): string {
  switch (state) {
    case 'correct':
      return 'correct spot';
    case 'present':
      return 'in word, wrong spot';
    case 'absent':
      return 'not in word';
    case 'filled':
      return 'entered';
    case 'empty':
      return 'empty';
  }
}

export function QuordleBoard({
  boards,
  maxGuesses,
  currentInput,
  status,
  shakeNonce,
  lastCommittedRow,
}: QuordleBoardProps) {
  const [focusedBoard, setFocusedBoard] = useState<number | null>(null);

  return (
    <div
      className="hs-wt-quordle-wrap"
      data-focused={focusedBoard !== null ? String(focusedBoard) : 'none'}
    >
      <div className="hs-wt-quordle-switcher" role="group" aria-label="Quordle board view">
        <button
          type="button"
          className="hs-wt-quordle-pill"
          data-active={focusedBoard === null ? 'true' : 'false'}
          aria-pressed={focusedBoard === null}
          onClick={() => setFocusedBoard(null)}
        >
          All 4
        </button>
        {boards.map((board) => {
          const isActive = focusedBoard === board.index;
          return (
            <button
              key={board.index}
              type="button"
              className="hs-wt-quordle-pill"
              data-active={isActive ? 'true' : 'false'}
              data-solved={board.solved ? 'true' : 'false'}
              aria-pressed={isActive}
              aria-label={`Board ${board.index + 1}${board.solved ? ' (solved)' : ''}`}
              onClick={() => setFocusedBoard(isActive ? null : board.index)}
            >
              <span>{board.index + 1}</span>
              {board.solved ? <span aria-hidden="true">✓</span> : null}
            </button>
          );
        })}
      </div>

      <div className="hs-wt-quordle-grid" data-has-focus={focusedBoard !== null ? 'true' : 'false'}>
        {boards.map((board) => {
          const isFocused = focusedBoard === board.index;
          const isHiddenByFocus = focusedBoard !== null && !isFocused;
          const activeRowIndex = !board.solved && status === 'playing' ? board.rows.length : -1;
          const boardStyle = { '--hs-wt-cols': '5' } as CSSProperties;

          return (
            <div
              key={board.index}
              className="hs-wt-quordle-card"
              data-solved={board.solved ? 'true' : 'false'}
              data-focused={isFocused ? 'true' : 'false'}
              data-hidden={isHiddenByFocus ? 'true' : 'false'}
            >
              <div className="hs-wt-quordle-card-head">
                <button
                  type="button"
                  className="hs-wt-quordle-card-btn"
                  aria-label={
                    isFocused
                      ? `Board ${board.index + 1}, return to all 4 boards`
                      : `Focus Board ${board.index + 1}${board.solved ? ' (solved)' : ''}`
                  }
                  onClick={() => setFocusedBoard(isFocused ? null : board.index)}
                >
                  <span>Board {board.index + 1}</span>
                  {board.solved ? (
                    <span className="hs-wt-quordle-solved-tag">
                      ✓ {board.solvedAtGuess ?? board.rows.length}/{maxGuesses}
                    </span>
                  ) : (
                    <span className="hs-wt-quordle-zoom-hint">{isFocused ? 'All 4' : 'Focus'}</span>
                  )}
                </button>
              </div>

              <div
                className="hs-wt-quordle-rows"
                style={boardStyle}
                role="grid"
                aria-label={`Board ${board.index + 1}${board.solved ? ', solved' : ''}`}
              >
                {Array.from({ length: maxGuesses }, (_, rowIdx) => {
                  const committed = board.rows[rowIdx];
                  const isCurrentRow = rowIdx === activeRowIndex;
                  const shouldShake = isCurrentRow && shakeNonce > 0;
                  const shouldReveal =
                    committed !== undefined && lastCommittedRow === rowIdx && !board.solved;

                  return (
                    <div
                      key={shouldShake ? `${rowIdx}-shake-${shakeNonce}` : rowIdx}
                      className="hs-wt-quordle-row"
                      role="row"
                      data-shake={shouldShake ? 'true' : 'false'}
                    >
                      {Array.from({ length: 5 }, (__, colIdx) => {
                        let letter = '';
                        let visualState: TileState | 'filled' | 'empty' = 'empty';
                        if (committed) {
                          letter = committed.word[colIdx] ?? '';
                          visualState = committed.states[colIdx] ?? 'absent';
                        } else if (isCurrentRow) {
                          letter = currentInput[colIdx] ?? '';
                          visualState = letter ? 'filled' : 'empty';
                        }

                        const ariaLabel = letter
                          ? `Board ${board.index + 1}, row ${rowIdx + 1}, letter ${colIdx + 1}: ${letter}, ${describeTileState(visualState)}`
                          : `Board ${board.index + 1}, row ${rowIdx + 1}, letter ${colIdx + 1}: empty`;

                        return (
                          <div
                            key={colIdx}
                            className="hs-wt-quordle-tile"
                            role="gridcell"
                            data-state={visualState}
                            data-reveal={shouldReveal ? 'true' : 'false'}
                            aria-label={ariaLabel}
                          >
                            <span className="hs-wt-quordle-letter" aria-hidden="true">
                              {letter}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
