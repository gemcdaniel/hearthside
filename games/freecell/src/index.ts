export {
  FREECELL_METADATA,
  FREECELL_SCHEMA_VERSION,
  formatFreeCellSlotLabel,
  freecellPlugin,
  getLocalDateYYYYMMDD,
  parseFreeCellLaunchMode,
} from './metadata';
export {
  FREECELL_STATS_SCHEMA_VERSION,
  applyFreeCellCompletionToStats,
  createEmptyFreeCellStats,
  normalizeFreeCellStats,
  recomputeFreeCellStatsFromRecords,
  summarizeFreeCellPlayerProgress,
} from './stats';
export { FreeCellGame, type FreeCellGameProps } from './ui/FreeCellGame';
export type {
  FreeCellAutoMoveStep,
  FreeCellGameState,
  FreeCellHint,
  FreeCellLaunchMode,
  FreeCellMove,
  FreeCellPile,
  FreeCellSaveState,
  FreeCellSnapshotBundle,
  FreeCellStats,
} from './types';
