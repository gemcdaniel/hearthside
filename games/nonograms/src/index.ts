import type { GameEvent, GamePlugin } from '@hearthside/game-core';
import { createNonogramsState, reduceNonograms, type NonogramsAction } from './engine/reducer';
import {
  NONOGRAMS_STATE_SCHEMA_VERSION,
  extractNonogramsSaveSummary,
  serializeNonogramsState,
  tryDeserializeNonogramsState,
} from './engine/serialization';
import type { NonogramsState } from './engine/types';
import { nonogramsMetadata } from './metadata';

export type NonogramsPluginEvent = GameEvent<'action', NonogramsAction>;

export const nonogramsPlugin: GamePlugin<NonogramsState, NonogramsPluginEvent> = {
  metadata: nonogramsMetadata,
  schemaVersion: NONOGRAMS_STATE_SCHEMA_VERSION,
  createInitialState: () =>
    createNonogramsState({
      id: 'nonograms-initial',
      difficulty: 'easy',
      size: 5,
      rowClues: Array.from({ length: 5 }, () => [0]),
      colClues: Array.from({ length: 5 }, () => [0]),
      totalFilled: 0,
      seed: 0,
      engineVersion: '1.0.0',
    }),
  reduce: (state, event) => reduceNonograms(state, event.payload),
  serializeState: serializeNonogramsState,
  deserializeState: (raw) => {
    const restored = tryDeserializeNonogramsState(raw);
    if (!restored) {
      throw new Error('Invalid serialized Nonograms state.');
    }
    return restored;
  },
  extractSaveSummary: extractNonogramsSaveSummary,
  extractStats: (state) => ({
    gamesStarted: 1,
    gamesCompleted: state.status === 'won' ? 1 : 0,
    totalPlayTimeMs: Math.round(state.elapsedMs),
  }),
};

export {
  NONOGRAMS_STATS_SCHEMA_VERSION,
  createEmptyNonogramsStats,
  normalizeNonogramsStats,
  recomputeNonogramsStatsFromRecords,
  summarizeNonogramsPlayerProgress,
  type NonogramsProfileStats,
} from './engine/stats';
export {
  formatNonogramsDifficultyLabel,
  formatNonogramsShortDifficultyLabel,
  formatNonogramsSlotLabel,
  parseNonogramsLaunchMode,
} from './engine/daily';
export { getNonogramsSettings, setNonogramsFlagWrongCell } from './engine/settings';
export { NonogramsGame, type NonogramsGameProps } from './ui/NonogramsGame';
export { NonogramsGameplaySettings } from './ui/NonogramsGameplaySettings';
export { nonogramsMetadata } from './metadata';
export type {
  NonogramsCell,
  NonogramsDifficulty,
  NonogramsProfileSettings,
  NonogramsPuzzle,
  NonogramsState,
  NonogramsToolMode,
} from './engine/types';
