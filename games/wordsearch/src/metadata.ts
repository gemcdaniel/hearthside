import type { GameMetadata } from '@hearthside/game-core';
import { WORDSEARCH_ENGINE_VERSION } from './engine/daily';

export const wordsearchMetadata: GameMetadata = {
  id: 'wordsearch',
  name: 'Word Search',
  description:
    'Spot hidden words in themed ceramic letter grids across Easy, Medium, and Hard boards.',
  category: 'puzzle',
  icon: 'wordsearch-grid',
  supportedModes: [
    { id: 'easy', label: 'Easy (8×8)', description: '6–8 words, horizontal and vertical' },
    { id: 'medium', label: 'Medium (10×10)', description: '10–12 words, plus forward diagonals' },
    { id: 'hard', label: 'Hard (12×12)', description: '12–15 words, all 8 directions' },
  ],
  supportsOffline: true,
  engineVersion: WORDSEARCH_ENGINE_VERSION,
};
