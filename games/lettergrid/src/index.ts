export { lettergridMetadata } from './metadata';
export {
  LETTERGRID_DIFFICULTIES,
  LETTERGRID_ENGINE_VERSION,
  formatLettergridDifficultyLabel,
  formatLettergridShortDifficultyLabel,
  formatLettergridSlotLabel,
  generatePracticeSeed,
  getLocalDateString,
  isLettergridDifficulty,
  isValidDateKey,
  lettergridDailyCacheKey,
  lettergridDailySlotKey,
  parseLettergridLaunchMode,
  type ParsedLettergridLaunch,
} from './engine/daily';
export {
  applyDragStep,
  applyTapStep,
  areCellsAdjacent,
  findPathForTypedPrefix,
  isCellInPath,
  resolveGridCellWithForgiveness,
  sameCell,
  scoreLettergridLength,
  spellPathWord,
  type GridRectLike,
} from './engine/path';
export { lettergridPlugin } from './engine/plugin';
export {
  createLettergridState,
  lettergridActions,
  reduceLettergrid,
  type CreateLettergridStateOptions,
} from './engine/reducer';
export {
  LETTERGRID_STATE_SCHEMA_VERSION,
  deserializeLettergridState,
  extractLettergridSaveSummary,
  serializeLettergridState,
  tryDeserializeLettergridState,
} from './engine/serialization';
export {
  LETTERGRID_STATS_SCHEMA_VERSION,
  computeDailyStreaks,
  createEmptyLettergridStats,
  normalizeLettergridStats,
  recomputeLettergridStatsFromRecords,
  recordLettergridGameCompleted,
  recordLettergridGameStarted,
  summarizeLettergridPlayerProgress,
  type LettergridDifficultyStats,
  type LettergridProfileStats,
  type RecordLettergridCompletionInput,
} from './engine/stats';
export type {
  CellCoord,
  FoundLettergridWord,
  LettergridDifficulty,
  LettergridEvent,
  LettergridFeedback,
  LettergridFeedbackTone,
  LettergridPlayType,
  LettergridPuzzle,
  LettergridState,
  LettergridStatus,
  SolvedWord,
} from './engine/types';
export { LettergridGame, type LettergridGameProps } from './ui/LettergridGame';
export {
  LettergridSummaryModal,
  type LettergridSummaryModalProps,
} from './ui/LettergridSummaryModal';
export {
  getDefaultLettergridWasmClient,
  type LettergridWasmClient,
} from './wasm/lettergridWasmClient';
