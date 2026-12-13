import type { GamePlugin } from '@hearthside/game-core';
import { wordtilesMetadata } from '../metadata';
import { createWordtilesState, reduceWordtiles } from './reducer';
import {
  WORDTILES_STATE_SCHEMA_VERSION,
  deserializeWordtilesState,
  extractWordtilesSaveSummary,
  serializeWordtilesState,
} from './serialization';
import type { WordtilesEvent, WordtilesState } from './types';

const FALLBACK_PUZZLE = {
  id: 'wordtiles:fallback:5-letter',
  mode: '5-letter' as const,
  wordLength: 5,
  boardCount: 1,
  maxGuesses: 6,
  seed: 1,
  engineVersion: '1.0.0',
  targets: ['HEARTH'.slice(0, 5)],
};

export const wordtilesPlugin: GamePlugin<WordtilesState, WordtilesEvent, WordtilesState> = {
  metadata: wordtilesMetadata,
  schemaVersion: WORDTILES_STATE_SCHEMA_VERSION,
  createInitialState: () => createWordtilesState(FALLBACK_PUZZLE),
  reduce: reduceWordtiles,
  serializeState: serializeWordtilesState,
  deserializeState: deserializeWordtilesState,
  extractStats: (state) => state,
  extractSaveSummary: extractWordtilesSaveSummary,
};
