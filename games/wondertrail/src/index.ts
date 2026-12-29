export {
  WONDERTRAIL_METADATA,
  WONDERTRAIL_SCHEMA_VERSION,
  WONDERTRAIL_STATS_SCHEMA_VERSION,
  formatWonderTrailSlotLabel,
  normalizeWonderTrailStats,
  parseWonderTrailLaunchMode,
  recomputeWonderTrailStatsFromRecords,
  wonderTrailPlugin,
  type WonderTrailStats,
} from './metadata';
export { WonderTrailGame } from './ui/WonderTrailGame';
export { computePawnClusterOffsets, getBoardPathPoints } from './ui/boardGeometry';
export {
  DEFAULT_TRAIL_OPTIONS,
  TRAIL_THEMES,
  getThemeMeta,
  type TrailAction,
  type TrailBoardDef,
  type TrailCard,
  type TrailColor,
  type TrailGameState,
  type TrailLaunchMode,
  type TrailMoveResult,
  type TrailOptions,
  type TrailSaveState,
  type TrailSeat,
  type TrailSeatSnapshot,
  type TrailShape,
  type TrailTheme,
} from './types';
