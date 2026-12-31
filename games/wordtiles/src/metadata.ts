import type { GameMetadata } from '@hearthside/game-core';
import { WORDTILES_ENGINE_VERSION } from './engine/daily';

export const wordtilesMetadata: GameMetadata = {
  id: 'wordtiles',
  name: 'Word Tiles',
  description:
    'Guess hidden 4-, 5-, or 6-letter words in 6 tries, or tackle 4-board Quordle in 9 tries.',
  category: 'puzzle',
  icon: 'wordtiles-grid',
  supportedModes: [
    { id: '4-letter', label: '4-Letter', description: 'Kid-friendly 4-letter words' },
    { id: '5-letter', label: '5-Letter', description: 'Classic 5-letter word puzzle' },
    { id: '6-letter', label: '6-Letter', description: 'Extended 6-letter challenge' },
    { id: 'quordle', label: 'Quordle', description: '4 simultaneous 5-letter boards in 9 tries' },
  ],
  supportsOffline: true,
  engineVersion: WORDTILES_ENGINE_VERSION,
};
