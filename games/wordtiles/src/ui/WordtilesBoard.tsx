import type { CSSProperties } from 'react';
import type { EvaluatedGuess, TileState, WordtilesGameStatus } from '../engine/types';

export interface WordtilesBoardProps {
  readonly wordLength: number;
  readonly maxGuesses: number;
  readonly guesses: readonly EvaluatedGuess[];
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

function renderStateCue(state: TileState | 'filled' | 'empty') {
  if (state === 'correct') {
    return (
      <svg viewBox="0 0 12 12" className="hs-wt-tile-cue" aria-hidden="true" focusable="false">
        <path
          d="M2.5 6.3 5 8.8 9.5 3.4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (state === 'present') {
    return (
      <svg viewBox="0 0 12 12" className="hs-wt-tile-cue" aria-hidden="true" focusable="false">
        <circle cx="6" cy="6" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
      </svg>
    );
  }
  if (state === 'absent') {
    return (
      <svg viewBox="0 0 12 12" className="hs-wt-tile-cue" aria-hidden="true" focusable="false">
        <line
          x1="3"
          y1="6"
          x2="9"
          y2="6"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return null;
}

export function WordtilesBoard({
  wordLength,
  maxGuesses,
  guesses,
  currentInput,
  status,
  shakeNonce,
  lastCommittedRow,
}: WordtilesBoardProps) {
  const activeRowIndex = status === 'playing' ? guesses.length : -1;
  const boardStyle = { '--hs-wt-cols': String(wordLength) } as CSSProperties;

  return (
    <div className="hs-wt-board-wrap" style={boardStyle}>
      <div
        className="hs-wt-grid"
        role="grid"
        aria-label={`${maxGuesses} by ${wordLength} Wordtiles board`}
      >
        {Array.from({ length: maxGuesses }, (_, rowIdx) => {
          const committed = guesses[rowIdx];
          const isCurrentRow = rowIdx === activeRowIndex;
          const shouldShake = isCurrentRow && shakeNonce > 0;
          const shouldReveal = committed !== undefined && lastCommittedRow === rowIdx;
          const isWinningRow =
            status === 'won' && committed !== undefined && rowIdx === guesses.length - 1;

          return (
            <div
              key={shouldShake ? `${rowIdx}-shake-${shakeNonce}` : rowIdx}
              className="hs-wt-row"
              role="row"
              data-shake={shouldShake ? 'true' : 'false'}
            >
              {Array.from({ length: wordLength }, (__, colIdx) => {
                let letter = '';
                let visualState: TileState | 'filled' | 'empty' = 'empty';

                if (committed) {
                  letter = committed.word[colIdx] ?? '';
                  visualState = committed.states[colIdx] ?? 'absent';
                } else if (isCurrentRow) {
                  letter = currentInput[colIdx] ?? '';
                  visualState = letter ? 'filled' : 'empty';
                }

                const tileStyle = { '--hs-wt-col': String(colIdx) } as CSSProperties;
                const ariaLabel = letter
                  ? `Row ${rowIdx + 1}, letter ${colIdx + 1}: ${letter}, ${describeTileState(visualState)}`
                  : `Row ${rowIdx + 1}, letter ${colIdx + 1}: empty`;

                return (
                  <div
                    key={colIdx}
                    className="hs-wt-tile"
                    role="gridcell"
                    aria-label={ariaLabel}
                    data-state={visualState}
                    data-reveal={shouldReveal ? 'true' : 'false'}
                    data-win-bounce={isWinningRow ? 'true' : 'false'}
                    style={tileStyle}
                  >
                    <span className="hs-wt-tile-letter">{letter}</span>
                    {renderStateCue(visualState)}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
