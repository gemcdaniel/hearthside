import type { GameGameplaySettingsProps } from '@hearthside/game-core';

export function SudokuGameplaySettings({ settings, onUpdateSettings }: GameGameplaySettingsProps) {
  return (
    <div className="hs-gameplay-group">
      <label className="hs-checkbox-label">
        <input
          type="checkbox"
          checked={settings.sudoku.flagDuplicateConflicts}
          onChange={(event) =>
            onUpdateSettings({
              ...settings,
              sudoku: {
                ...settings.sudoku,
                flagDuplicateConflicts: event.target.checked,
              },
            })
          }
        />
        <span>Flag duplicate conflicts in row, column, or box</span>
      </label>

      <label className="hs-checkbox-label">
        <input
          type="checkbox"
          checked={settings.sudoku.flagWrongValues}
          onChange={(event) =>
            onUpdateSettings({
              ...settings,
              sudoku: {
                ...settings.sudoku,
                flagWrongValues: event.target.checked,
              },
            })
          }
        />
        <span>Flag wrong values live (kid-friendly)</span>
      </label>

      <label className="hs-checkbox-label">
        <input
          type="checkbox"
          checked={settings.sudoku.highlightMatchingNotes}
          onChange={(event) =>
            onUpdateSettings({
              ...settings,
              sudoku: {
                ...settings.sudoku,
                highlightMatchingNotes: event.target.checked,
              },
            })
          }
        />
        <span>Highlight matching notes for selected number</span>
      </label>
    </div>
  );
}
