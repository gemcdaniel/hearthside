import type { GameMetadata } from '@hearthside/game-core';
import { LETTERGRID_ENGINE_VERSION } from './engine/daily';

export const lettergridMetadata: GameMetadata = {
  id: 'lettergrid',
  name: 'Letter Grid',
  description: 'Race the clock to trace connected words across ceramic letter cubes with Qu tiles.',
  category: 'puzzle',
  icon: 'lettergrid-cubes',
  supportedModes: [
    { id: 'easy', label: 'Easy (4×4 · 2m)', description: '3+ letters, 2-minute round' },
    { id: 'hard', label: 'Hard (5×5 · 3m)', description: '4+ letters, 3-minute round' },
  ],
  supportsOffline: true,
  engineVersion: LETTERGRID_ENGINE_VERSION,
};
