export {
  createEmptySolitaireStats,
  formatSolitaireSlotLabel,
  normalizeSolitaireStats,
  parseSolitaireLaunchMode,
  recomputeSolitaireStatsFromRecords,
  SOLITAIRE_METADATA,
  SOLITAIRE_SCHEMA_VERSION,
  SOLITAIRE_STATS_SCHEMA_VERSION,
  solitairePlugin,
  summarizeSolitairePlayerProgress,
} from './metadata';
export { computeColumnOffsets, SolitaireGame, type SolitaireGameProps } from './ui/SolitaireGame';
export { SolitaireSetup, type SolitaireSetupProps } from './ui/SolitaireSetup';
export type {
  SolitaireAction,
  SolitaireGameState,
  SolitaireHint,
  SolitaireLaunchMode,
  SolitaireMoveRef,
  SolitaireOptions,
  SolitairePhase,
  SolitaireSaveState,
  SolitaireScoringMode,
  SolitaireStats,
  SolitaireTableauCard,
  SolitaireUndoFrame,
  SolitaireZone,
} from './types';
