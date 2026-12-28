export {
  CHECKERS_METADATA,
  CHECKERS_SCHEMA_VERSION,
  CHECKERS_STATS_SCHEMA_VERSION,
  checkersPlugin,
  formatCheckersSlotLabel,
  normalizeCheckersStats,
  parseCheckersLaunchMode,
  recomputeCheckersStatsFromRecords,
  type CheckersStats,
} from './metadata';
export { CheckersGame, type CheckersGameProps } from './ui/CheckersGame';
export type {
  CheckersAction,
  CheckersCell,
  CheckersGameState,
  CheckersLaunchMode,
  CheckersMove,
  CheckersOptions,
  CheckersPhase,
  CheckersSaveState,
  CheckersSeat,
  CheckersSeatSnapshot,
} from './types';
