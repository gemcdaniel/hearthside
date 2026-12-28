export {
  BACKGAMMON_METADATA,
  BACKGAMMON_SCHEMA_VERSION,
  BACKGAMMON_STATS_SCHEMA_VERSION,
  backgammonPlugin,
  formatBackgammonSlotLabel,
  normalizeBackgammonStats,
  parseBackgammonLaunchMode,
  recomputeBackgammonStatsFromRecords,
  type BackgammonStats,
} from './metadata';
export { BackgammonGame, type BackgammonGameProps } from './ui/BackgammonGame';
export type {
  BackgammonAction,
  BackgammonGameState,
  BackgammonLaunchMode,
  BackgammonOptions,
  BackgammonPhase,
  BackgammonSaveState,
  BackgammonSeat,
  BackgammonSeatSnapshot,
  BackgammonStep,
} from './types';
