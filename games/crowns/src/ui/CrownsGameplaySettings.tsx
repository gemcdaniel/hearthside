import type { GameGameplaySettingsProps } from '@hearthside/game-core';
import {
  getCrownsSettings,
  setCrownsAutoCross,
  setCrownsHighlightConflicts,
} from '../engine/settings';

export function CrownsGameplaySettings({ settings, onUpdateSettings }: GameGameplaySettingsProps) {
  const crSettings = getCrownsSettings(settings);

  return (
    <div className="hs-gameplay-group">
      <label className="hs-checkbox-label">
        <input
          type="checkbox"
          checked={crSettings.autoCross}
          onChange={(event) => onUpdateSettings(setCrownsAutoCross(settings, event.target.checked))}
        />
        <span>Auto-Cross (mark X in row, column, region, and neighbors when placing a crown)</span>
      </label>
      <label className="hs-checkbox-label">
        <input
          type="checkbox"
          checked={crSettings.highlightConflicts}
          onChange={(event) =>
            onUpdateSettings(setCrownsHighlightConflicts(settings, event.target.checked))
          }
        />
        <span>Highlight Conflicts (warn when crowns share a row, column, region, or touch)</span>
      </label>
    </div>
  );
}
