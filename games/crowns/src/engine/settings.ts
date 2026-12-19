import {
  getGameSettingsSection,
  updateGameSettings,
  type ProfileSettings,
} from '@hearthside/game-core';
import type { CrownsProfileSettings } from './types';

export const DEFAULT_CROWNS_SETTINGS: CrownsProfileSettings = {
  autoCross: false,
  highlightConflicts: true,
};

export function getCrownsSettings(settings: ProfileSettings): CrownsProfileSettings {
  const section = getGameSettingsSection(settings, 'crowns');
  return {
    autoCross:
      typeof section.autoCross === 'boolean'
        ? section.autoCross
        : DEFAULT_CROWNS_SETTINGS.autoCross,
    highlightConflicts:
      typeof section.highlightConflicts === 'boolean'
        ? section.highlightConflicts
        : DEFAULT_CROWNS_SETTINGS.highlightConflicts,
  };
}

export function setCrownsAutoCross(
  settings: ProfileSettings,
  autoCross: boolean,
): ProfileSettings {
  return updateGameSettings(settings, 'crowns', { autoCross });
}

export function setCrownsHighlightConflicts(
  settings: ProfileSettings,
  highlightConflicts: boolean,
): ProfileSettings {
  return updateGameSettings(settings, 'crowns', { highlightConflicts });
}
