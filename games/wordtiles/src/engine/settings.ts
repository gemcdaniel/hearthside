import {
  getGameSettingsSection,
  updateGameSettings,
  type ProfileSettings,
} from '@hearthside/game-core';
import type { WordtilesProfileSettings } from './types';

export const DEFAULT_WORDTILES_SETTINGS: WordtilesProfileSettings = {
  hardMode: false,
};

/**
 * Extracts Wordtiles-specific profile preferences from the generic `gameSettings` bag (D55).
 */
export function getWordtilesSettings(settings: ProfileSettings): WordtilesProfileSettings {
  const section = getGameSettingsSection(settings, 'wordtiles');
  return {
    hardMode:
      typeof section.hardMode === 'boolean'
        ? section.hardMode
        : DEFAULT_WORDTILES_SETTINGS.hardMode,
  };
}

/**
 * Returns updated `ProfileSettings` with Wordtiles Hard Mode toggled (synced via D32 LWW).
 */
export function setWordtilesHardMode(
  settings: ProfileSettings,
  hardMode: boolean,
): ProfileSettings {
  return updateGameSettings(settings, 'wordtiles', { hardMode });
}
