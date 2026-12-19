import type { GameEvent, GamePlugin } from '@hearthside/game-core';
import { createCrownsState, reduceCrowns, type CrownsAction } from './engine/reducer';
import {
  CROWNS_STATE_SCHEMA_VERSION,
  extractCrownsSaveSummary,
  serializeCrownsState,
  tryDeserializeCrownsState,
} from './engine/serialization';
import type { CrownsState } from './engine/types';
import { CROWNS_ENGINE_VERSION, crownsMetadata } from './metadata';

export type CrownsPluginEvent = GameEvent<'action', CrownsAction>;

export const crownsPlugin: GamePlugin<CrownsState, CrownsPluginEvent> = {
  metadata: crownsMetadata,
  schemaVersion: CROWNS_STATE_SCHEMA_VERSION,
  createInitialState: () =>
    createCrownsState({
      id: 'crowns-initial',
      difficulty: 'easy',
      size: 6,
      regions: Array<number>(36).fill(0),
      seed: 0,
      engineVersion: CROWNS_ENGINE_VERSION,
    }),
  reduce: (state, event) => reduceCrowns(state, event.payload),
  serializeState: serializeCrownsState,
  deserializeState: (raw) => {
    const restored = tryDeserializeCrownsState(raw);
    if (!restored) {
      throw new Error('Invalid serialized Crowns state.');
    }
    return restored;
  },
  extractSaveSummary: extractCrownsSaveSummary,
  extractStats: (state) => ({
    gamesStarted: 1,
    gamesCompleted: state.status === 'won' ? 1 : 0,
    totalPlayTimeMs: Math.round(state.elapsedMs),
  }),
};

export {
  CROWNS_STATS_SCHEMA_VERSION,
  createEmptyCrownsStats,
  normalizeCrownsStats,
  recomputeCrownsStatsFromRecords,
  summarizeCrownsPlayerProgress,
  type CrownsProfileStats,
} from './engine/stats';
export {
  formatCrownsDifficultyLabel,
  formatCrownsShortDifficultyLabel,
  formatCrownsSlotLabel,
  parseCrownsLaunchMode,
} from './engine/daily';
export {
  DEFAULT_CROWNS_SETTINGS,
  getCrownsSettings,
  setCrownsAutoCross,
  setCrownsHighlightConflicts,
} from './engine/settings';
export { CrownsGame, type CrownsGameProps } from './ui/CrownsGame';
export { CrownsGameplaySettings } from './ui/CrownsGameplaySettings';
export { crownsMetadata } from './metadata';
export type {
  CrownsCell,
  CrownsDifficulty,
  CrownsProfileSettings,
  CrownsPuzzle,
  CrownsState,
  CrownsStatus,
} from './engine/types';
