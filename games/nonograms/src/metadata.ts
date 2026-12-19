import type { GameMetadata } from '@hearthside/game-core';

export const NONOGRAMS_ENGINE_VERSION = '1.0.0';

export const nonogramsMetadata: GameMetadata = {
  id: 'nonograms',
  name: 'Nonograms',
  description: 'Paint cozy pixel-art pictures using pure row and column number clues.',
  category: 'puzzle',
  icon: 'nonograms-grid',
  supportedModes: [
    { id: 'easy', label: 'Easy (5×5)', description: 'Quick 5×5 picture grid' },
    { id: 'medium', label: 'Medium (10×10)', description: 'Classic 10×10 logic puzzle' },
    { id: 'hard', label: 'Hard (15×15)', description: 'Detailed 15×15 picture puzzle' },
  ],
  supportsOffline: true,
  engineVersion: NONOGRAMS_ENGINE_VERSION,
};
