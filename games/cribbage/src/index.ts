export {
  CRIBBAGE_METADATA,
  CRIBBAGE_SCHEMA_VERSION,
  CRIBBAGE_STATS_SCHEMA_VERSION,
  cribbagePlugin,
  formatCribbageSlotLabel,
  normalizeCribbageStats,
  parseCribbageLaunchMode,
  recomputeCribbageStatsFromRecords,
  type CribbageStats,
} from './metadata';
export { CribbageGame, type CribbageGameProps } from './ui/CribbageGame';
export type {
  CribbageAction,
  CribbageGameState,
  CribbageLaunchMode,
  CribbageOptions,
  CribbageSaveState,
  CribbageSeat,
  CribbageSeatSnapshot,
  CribbageTargetScore,
} from './types';
