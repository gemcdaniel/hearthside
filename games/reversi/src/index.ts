export {
  REVERSI_METADATA,
  REVERSI_SCHEMA_VERSION,
  REVERSI_STATS_SCHEMA_VERSION,
  formatReversiSlotLabel,
  normalizeReversiStats,
  parseReversiLaunchMode,
  recomputeReversiStatsFromRecords,
  reversiPlugin,
  type ReversiStats,
} from './metadata';
export { ReversiGame, type ReversiGameProps } from './ui/ReversiGame';
export type {
  ReversiAction,
  ReversiCell,
  ReversiGameState,
  ReversiLaunchMode,
  ReversiOpeningStyle,
  ReversiOptions,
  ReversiPhase,
  ReversiSaveState,
  ReversiSeat,
  ReversiSeatSnapshot,
} from './types';
