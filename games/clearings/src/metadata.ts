import type { GameMetadata } from '@hearthside/game-core';

export const CLEARINGS_ENGINE_VERSION = '1.0.0';

export const clearingsMetadata: GameMetadata = {
  id: 'clearings',
  name: 'Clearings',
  description: 'Clear calm, 100% no-guess meadows with a guaranteed safe opening tile.',
  category: 'puzzle',
  icon: 'clearings-grid',
  supportedModes: [
    { id: 'easy', label: 'Easy (8×8)', description: '8×8 meadow with 10 mines' },
    { id: 'medium', label: 'Medium (12×12)', description: '12×12 meadow with 24 mines' },
    { id: 'hard', label: 'Hard (16×16)', description: '16×16 meadow with 48 mines' },
  ],
  supportsOffline: true,
  engineVersion: CLEARINGS_ENGINE_VERSION,
};
