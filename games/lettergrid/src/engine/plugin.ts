import type { GamePlugin } from '@hearthside/game-core';
import { lettergridMetadata } from '../metadata';
import { createLettergridState, reduceLettergrid } from './reducer';
import {
  LETTERGRID_STATE_SCHEMA_VERSION,
  deserializeLettergridState,
  extractLettergridSaveSummary,
  serializeLettergridState,
} from './serialization';
import type { LettergridEvent, LettergridState } from './types';

const FALLBACK_PUZZLE = {
  id: 'lettergrid:fallback:easy',
  difficulty: 'easy' as const,
  size: 4,
  minWordLen: 3,
  durationSec: 120,
  cells: ['QU', 'E', 'S', 'T', 'I', 'E', 'T', 'I', 'T', 'N', 'O', 'O', 'C', 'A', 'T', 'N'],
  totalWords: 0,
  maxScore: 0,
  seed: 1,
  engineVersion: '1.0.0',
};

export const lettergridPlugin: GamePlugin<LettergridState, LettergridEvent, LettergridState> = {
  metadata: lettergridMetadata,
  schemaVersion: LETTERGRID_STATE_SCHEMA_VERSION,
  createInitialState: () => createLettergridState(FALLBACK_PUZZLE, { isDaily: false }),
  reduce: reduceLettergrid,
  serializeState: serializeLettergridState,
  deserializeState: deserializeLettergridState,
  extractStats: (state) => state,
  extractSaveSummary: extractLettergridSaveSummary,
};
