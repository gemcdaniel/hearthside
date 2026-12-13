import type { GamePlugin } from '@hearthside/game-core';
import { wordsearchMetadata } from '../metadata';
import { createWordsearchState, reduceWordsearch } from './reducer';
import {
  WORDSEARCH_STATE_SCHEMA_VERSION,
  deserializeWordsearchState,
  extractWordsearchSaveSummary,
  serializeWordsearchState,
} from './serialization';
import type { WordsearchEvent, WordsearchState } from './types';

const FALLBACK_PUZZLE = {
  id: 'wordsearch:fallback:easy',
  difficulty: 'easy' as const,
  theme: 'animals',
  themeName: 'Animals',
  rows: 4,
  cols: 4,
  grid: ['CATX', 'DOGX', 'XXXX', 'XXXX'],
  words: ['CAT', 'DOG'],
  seed: 1,
  engineVersion: '1.0.0',
};

export const wordsearchPlugin: GamePlugin<WordsearchState, WordsearchEvent, WordsearchState> = {
  metadata: wordsearchMetadata,
  schemaVersion: WORDSEARCH_STATE_SCHEMA_VERSION,
  createInitialState: () => createWordsearchState(FALLBACK_PUZZLE, { isDaily: false }),
  reduce: reduceWordsearch,
  serializeState: serializeWordsearchState,
  deserializeState: deserializeWordsearchState,
  extractStats: (state) => state,
  extractSaveSummary: extractWordsearchSaveSummary,
};
