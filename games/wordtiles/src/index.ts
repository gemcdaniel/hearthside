import { getDefaultWordtilesWasmClient } from './wasm/wordtilesWasmClient';

export { wordtilesMetadata } from './metadata';
export {
  WORDTILES_ENGINE_VERSION,
  WORDTILES_MAX_GUESSES,
  WORDTILES_MODES,
  formatWordtilesModeLabel,
  formatWordtilesSlotLabel,
  generatePracticeSeed,
  getLocalDateString,
  isWordtilesMode,
  parseWordtilesLaunchMode,
  wordLengthForMode,
  wordtilesDailyCacheKey,
  wordtilesDailySlotKey,
  type ParsedWordtilesLaunch,
} from './engine/daily';
export { wordtilesPlugin } from './engine/plugin';
export {
  createWordtilesState,
  deriveKeyboardStates,
  reduceWordtiles,
  wordtilesActions,
  type CreateWordtilesStateOptions,
} from './engine/reducer';
export {
  WORDTILES_STATE_SCHEMA_VERSION,
  deserializeWordtilesState,
  extractWordtilesSaveSummary,
  serializeWordtilesState,
} from './engine/serialization';
export {
  DEFAULT_WORDTILES_SETTINGS,
  getWordtilesSettings,
  setWordtilesHardMode,
} from './engine/settings';
export {
  WORDTILES_STATS_SCHEMA_VERSION,
  computeDailyStreaks,
  createEmptyWordtilesStats,
  normalizeWordtilesStats,
  recomputeWordtilesStatsFromRecords,
  recordWordtilesGameStarted,
  recordWordtilesGameWon,
  summarizeWordtilesPlayerProgress,
  type RecordWordtilesWinInput,
  type WordtilesModeStats,
  type WordtilesProfileStats,
} from './engine/stats';
export type {
  EvaluatedGuess,
  HardModeViolation,
  KeyboardLetterState,
  TileState,
  WordtilesEvent,
  WordtilesGameStatus,
  WordtilesMode,
  WordtilesPlayType,
  WordtilesProfileSettings,
  WordtilesPuzzle,
  WordtilesState,
} from './engine/types';
export { WordtilesBoard, type WordtilesBoardProps } from './ui/WordtilesBoard';
export { WordtilesGame, type WordtilesGameProps } from './ui/WordtilesGame';
export { WordtilesGameplaySettings } from './ui/WordtilesGameplaySettings';
export { WordtilesKeyboard, type WordtilesKeyboardProps } from './ui/WordtilesKeyboard';
export { WordtilesSummaryModal, type WordtilesSummaryModalProps } from './ui/WordtilesSummaryModal';
export {
  getDefaultWordtilesWasmClient,
  type WordtilesWasmClient,
} from './wasm/wordtilesWasmClient';

export function validateWordtilesWord(length: number, word: string): Promise<boolean> {
  return getDefaultWordtilesWasmClient().isValidGuess(length, word);
}
