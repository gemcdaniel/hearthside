import type { KeyboardLetterState } from '../engine/types';

export interface WordtilesKeyboardProps {
  readonly keyStates: Readonly<Record<string, KeyboardLetterState>>;
  readonly disabled?: boolean;
  readonly onLetter: (letter: string) => void;
  readonly onBackspace: () => void;
  readonly onEnter: () => void;
}

const KEYBOARD_ROWS: readonly (readonly string[])[] = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['ENTER', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'BACKSPACE'],
];

function keyStateLabel(state: KeyboardLetterState): string {
  switch (state) {
    case 'correct':
      return 'correct';
    case 'present':
      return 'in word';
    case 'absent':
      return 'not in word';
    case 'unused':
      return '';
  }
}

function keyStateCueGlyph(state: KeyboardLetterState): string | null {
  switch (state) {
    case 'correct':
      return '✓';
    case 'present':
      return '○';
    case 'absent':
      return '−';
    case 'unused':
      return null;
  }
}

export function WordtilesKeyboard({
  keyStates,
  disabled = false,
  onLetter,
  onBackspace,
  onEnter,
}: WordtilesKeyboardProps) {
  return (
    <div className="hs-wt-keyboard" role="group" aria-label="Wordtiles keyboard">
      {KEYBOARD_ROWS.map((row, rowIndex) => (
        <div key={rowIndex} className="hs-wt-kb-row">
          {row.map((key) => {
            if (key === 'ENTER') {
              return (
                <button
                  key={key}
                  type="button"
                  className="hs-wt-key hs-wt-key-wide"
                  disabled={disabled}
                  onClick={onEnter}
                >
                  Enter
                </button>
              );
            }
            if (key === 'BACKSPACE') {
              return (
                <button
                  key={key}
                  type="button"
                  className="hs-wt-key hs-wt-key-wide"
                  aria-label="Backspace"
                  disabled={disabled}
                  onClick={onBackspace}
                >
                  ⌫
                </button>
              );
            }

            const state: KeyboardLetterState = keyStates[key] ?? 'unused';
            const stateText = keyStateLabel(state);
            const cue = keyStateCueGlyph(state);
            return (
              <button
                key={key}
                type="button"
                className="hs-wt-key"
                data-state={state}
                aria-label={stateText ? `${key}, ${stateText}` : key}
                disabled={disabled}
                onClick={() => onLetter(key)}
              >
                <span>{key}</span>
                {cue ? (
                  <span className="hs-wt-key-cue" aria-hidden="true">
                    {cue}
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
