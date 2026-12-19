import type { GameGameplaySettingsProps } from '@hearthside/game-core';
import { getNonogramsSettings, setNonogramsFlagWrongCell } from '../engine/settings';

export function NonogramsGameplaySettings({
  settings,
  onUpdateSettings,
}: GameGameplaySettingsProps) {
  const ngSettings = getNonogramsSettings(settings);

  return (
    <div className="hs-gameplay-group">
      <label className="hs-checkbox-label">
        <input
          type="checkbox"
          checked={ngSettings.flagWrongCell}
          onChange={(event) =>
            onUpdateSettings(setNonogramsFlagWrongCell(settings, event.target.checked))
          }
        />
        <span>Flag Wrong Cell (gently highlight filled cells that do not match the solution)</span>
      </label>
    </div>
  );
}
