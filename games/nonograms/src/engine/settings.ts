import {
  getGameSettingsSection,
  updateGameSettings,
  type ProfileSettings,
} from '@hearthside/game-core';
import type { NonogramsProfileSettings } from './types';

export const DEFAULT_NONOGRAMS_SETTINGS: NonogramsProfileSettings = {
  flagWrongCell: false,
};

/**
 * Extracts Nonograms-specific preferences from the generic `gameSettings` bag (D61).
 */
export function getNonogramsSettings(settings: ProfileSettings): NonogramsProfileSettings {
  const section = getGameSettingsSection(settings, 'nonograms');
  return {
    flagWrongCell:
      typeof section.flagWrongCell === 'boolean'
        ? section.flagWrongCell
        : DEFAULT_NONOGRAMS_SETTINGS.flagWrongCell,
  };
}

/**
 * Returns updated `ProfileSettings` with Flag Wrong Cell toggled (synced via D32 LWW).
 */
export function setNonogramsFlagWrongCell(
  settings: ProfileSettings,
  flagWrongCell: boolean,
): ProfileSettings {
  return updateGameSettings(settings, 'nonograms', { flagWrongCell });
}
