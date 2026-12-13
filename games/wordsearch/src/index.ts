export { wordsearchMetadata } from './metadata';
export {
  WORDSEARCH_DIFFICULTIES,
  WORDSEARCH_ENGINE_VERSION,
  WORDSEARCH_THEMES,
  formatWordsearchDifficultyLabel,
  formatWordsearchShortDifficultyLabel,
  formatWordsearchSlotLabel,
  generatePracticeSeed,
  getLocalDateString,
  isValidDateKey,
  isWordsearchDifficulty,
  parseWordsearchLaunchMode,
  wordsearchDailyCacheKey,
  wordsearchDailySlotKey,
  type ParsedWordsearchLaunch,
} from './engine/daily';
export {
  clampCoord,
  enumerateLineCells,
  extractSelectionWord,
  isValidStraightLine,
  snapLineSelection,
} from './engine/geometry';
export { wordsearchPlugin } from './engine/plugin';
export {
  WORDSEARCH_PALETTE_SIZE,
  createWordsearchState,
  reduceWordsearch,
  wordsearchActions,
  type CreateWordsearchStateOptions,
} from './engine/reducer';
export {
  WORDSEARCH_STATE_SCHEMA_VERSION,
  deserializeWordsearchState,
  extractWordsearchSaveSummary,
  serializeWordsearchState,
  tryDeserializeWordsearchState,
} from './engine/serialization';
export {
  WORDSEARCH_STATS_SCHEMA_VERSION,
  computeDailyStreaks,
  createEmptyWordsearchStats,
  normalizeWordsearchStats,
  recomputeWordsearchStatsFromRecords,
  recordWordsearchGameStarted,
  recordWordsearchGameWon,
  summarizeWordsearchPlayerProgress,
  type RecordWordsearchWinInput,
  type WordsearchDifficultyStats,
  type WordsearchProfileStats,
} from './engine/stats';
export type {
  FoundWordEntry,
  GridCoord,
  WordsearchDifficulty,
  WordsearchEvent,
  WordsearchGameStatus,
  WordsearchPlacement,
  WordsearchPlayType,
  WordsearchPuzzle,
  WordsearchSelection,
  WordsearchState,
  WordsearchThemeInfo,
} from './engine/types';
export { WordsearchBoard, type WordsearchBoardProps } from './ui/WordsearchBoard';
export { WordsearchCardExtras } from './ui/WordsearchCardExtras';
export { WordsearchGame, type WordsearchGameProps } from './ui/WordsearchGame';
export {
  WordsearchSummaryModal,
  type WordsearchSummaryModalProps,
} from './ui/WordsearchSummaryModal';
export {
  getDefaultWordsearchWasmClient,
  type WordsearchWasmClient,
} from './wasm/wordsearchWasmClient';
