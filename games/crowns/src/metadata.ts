import type { GameMetadata } from '@hearthside/game-core';

export const CROWNS_ENGINE_VERSION = '1.0.0';

export const crownsMetadata: GameMetadata = {
  id: 'crowns',
  name: 'Crowns',
  description: 'Place one crown per row, column, and colored region — no two touching.',
  category: 'puzzle',
  icon: 'crowns-grid',
  supportedModes: [
    { id: 'easy', label: 'Easy (6×6)', description: '6×6 regions with 6 crowns' },
    { id: 'medium', label: 'Medium (8×8)', description: '8×8 regions with 8 crowns' },
    { id: 'hard', label: 'Hard (10×10)', description: '10×10 regions with 10 crowns' },
  ],
  supportsOffline: true,
  engineVersion: CROWNS_ENGINE_VERSION,
};
