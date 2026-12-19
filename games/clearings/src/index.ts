import type { GameEvent, GamePlugin } from '@hearthside/game-core';
import { createClearingsState, reduceClearings, type ClearingsAction } from './engine/reducer';
import {
  CLEARINGS_STATE_SCHEMA_VERSION,
  extractClearingsSaveSummary,
  serializeClearingsState,
  tryDeserializeClearingsState,
} from './engine/serialization';
import type { ClearingsState } from './engine/types';
import { CLEARINGS_ENGINE_VERSION, clearingsMetadata } from './metadata';

export type ClearingsPluginEvent = GameEvent<'action', ClearingsAction>;

export const clearingsPlugin: GamePlugin<ClearingsState, ClearingsPluginEvent> = {
  metadata: clearingsMetadata,
  schemaVersion: CLEARINGS_STATE_SCHEMA_VERSION,
  createInitialState: () =>
    createClearingsState({
      id: 'clearings-initial',
      difficulty: 'easy',
      rows: 8,
      cols: 8,
      mineCount: 10,
      startRow: 0,
      startCol: 0,
      totalSafe: 54,
      seed: 0,
      engineVersion: CLEARINGS_ENGINE_VERSION,
    }),
  reduce: (state, event) => reduceClearings(state, event.payload),
  serializeState: serializeClearingsState,
  deserializeState: (raw) => {
    const restored = tryDeserializeClearingsState(raw);
    if (!restored) {
      throw new Error('Invalid serialized Clearings state.');
    }
    return restored;
  },
  extractSaveSummary: extractClearingsSaveSummary,
  extractStats: (state) => ({
    gamesStarted: state.hasStarted ? 1 : 0,
    gamesCompleted: state.status === 'won' ? 1 : 0,
    totalPlayTimeMs: Math.round(state.elapsedMs),
  }),
};

export {
  CLEARINGS_STATS_SCHEMA_VERSION,
  createEmptyClearingsStats,
  normalizeClearingsStats,
  recomputeClearingsStatsFromRecords,
  summarizeClearingsPlayerProgress,
  type ClearingsProfileStats,
} from './engine/stats';
export {
  formatClearingsDifficultyLabel,
  formatClearingsShortDifficultyLabel,
  formatClearingsSlotLabel,
  parseClearingsLaunchMode,
} from './engine/daily';
export { ClearingsGame, type ClearingsGameProps } from './ui/ClearingsGame';
export { clearingsMetadata } from './metadata';
export type {
  ClearingsDifficulty,
  ClearingsPuzzle,
  ClearingsRevealResult,
  ClearingsState,
  ClearingsStatus,
  ClearingsToolMode,
} from './engine/types';
