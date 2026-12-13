import type { GameMetadata } from '@hearthside/game-core';
import { WORDTILES_ENGINE_VERSION } from './engine/daily';

export const wordtilesMetadata: GameMetadata = {
  id: 'wordtiles',
  name: 'Wordtiles',
  description: 'Guess the hidden 4-, 5-, or 6-letter word in 6 tries with tactile ceramic tiles.',
  category: 'puzzle',
  icon: 'wordtiles-grid',
  supportedModes: [
    { id: '4-letter', label: '4-Letter', description: 'Kid-friendly 4-letter words' },
    { id: '5-letter', label: '5-Letter', description: 'Classic 5-letter word puzzle' },
    { id: '6-letter', label: '6-Letter', description: 'Extended 6-letter challenge' },
  ],
  supportsOffline: true,
  engineVersion: WORDTILES_ENGINE_VERSION,
};
