import type { GameGameplaySettingsProps } from '@hearthside/game-core';
import { getWordtilesSettings, setWordtilesHardMode } from '../engine/settings';

export function WordtilesGameplaySettings({
  settings,
  onUpdateSettings,
}: GameGameplaySettingsProps) {
  const wtSettings = getWordtilesSettings(settings);

  return (
    <div className="hs-gameplay-group">
      <label className="hs-checkbox-label">
        <input
          type="checkbox"
          checked={wtSettings.hardMode}
          onChange={(event) =>
            onUpdateSettings(setWordtilesHardMode(settings, event.target.checked))
          }
        />
        <span>Hard Mode (revealed hints must be used in subsequent guesses)</span>
      </label>
    </div>
  );
}
