export {
  DOMINOES_METADATA,
  DOMINOES_SCHEMA_VERSION,
  DOMINOES_STATS_SCHEMA_VERSION,
  dominoesPlugin,
  formatDominoesSlotLabel,
  normalizeDominoesStats,
  parseDominoesLaunchMode,
  recomputeDominoesStatsFromRecords,
  type DominoesStats,
} from './metadata';
export { DominoesGame, type DominoesGameProps } from './ui/DominoesGame';
export { DominoChain, computeSnakeChainLayout } from './ui/DominoChain';
export { DominoTileSvg } from './ui/DominoTileSvg';
export type {
  DominoAction,
  DominoEnd,
  DominoGameState,
  DominoLaunchMode,
  DominoMode,
  DominoOptions,
  DominoSaveState,
  DominoSeat,
  DominoSeatSnapshot,
  DominoTargetScore,
  DominoTile,
} from './types';
