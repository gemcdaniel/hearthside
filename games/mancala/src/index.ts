export {
  MANCALA_METADATA,
  MANCALA_SCHEMA_VERSION,
  MANCALA_STATS_SCHEMA_VERSION,
  formatMancalaSlotLabel,
  mancalaPlugin,
  normalizeMancalaStats,
  parseMancalaLaunchMode,
  recomputeMancalaStatsFromRecords,
  type MancalaStats,
} from './metadata';
export { MancalaGame, type MancalaGameProps } from './ui/MancalaGame';
export type {
  MancalaAction,
  MancalaGameState,
  MancalaLaunchMode,
  MancalaOptions,
  MancalaPhase,
  MancalaSaveState,
  MancalaSeat,
  MancalaSeatSnapshot,
} from './types';
