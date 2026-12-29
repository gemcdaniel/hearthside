import type { GameMetadata, GamePlugin } from '@hearthside/game-core';
import type { FreeCellLaunchMode, FreeCellSaveState } from './types';

export const FREECELL_SCHEMA_VERSION = 1;

export function getLocalDateYYYYMMDD(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const FREECELL_METADATA: GameMetadata = {
  id: 'freecell',
  name: 'FreeCell',
  description: 'Plan ahead across 4 open free cells and all face-up cards with daily deals.',
  category: 'card',
  icon: 'cards',
  playerBadge: 'Solo · Daily',
  supportsOffline: true,
  engineVersion: '3.3.0-freecell',
  supportedModes: [
    { id: 'freeplay', label: 'Free Play', description: 'Random or numbered offline deals' },
    { id: 'daily', label: 'Daily Deal', description: 'Shared date-seeded family deal' },
  ],
};

export function parseFreeCellLaunchMode(modeId?: string): FreeCellLaunchMode {
  if (modeId?.startsWith('daily:')) {
    const parts = modeId.split(':');
    const dt = parts[1] && /^\d{4}-\d{2}-\d{2}$/.test(parts[1]) ? parts[1] : getLocalDateYYYYMMDD();
    return { mode: 'daily', slot: `daily:${dt}:daily`, dailyDate: dt };
  }
  if (modeId === 'daily') {
    const dt = getLocalDateYYYYMMDD();
    return { mode: 'daily', slot: `daily:${dt}:daily`, dailyDate: dt };
  }
  return { mode: 'freeplay', slot: 'solo' };
}

export function formatFreeCellSlotLabel(slot: string): string {
  if (slot.startsWith('daily:')) {
    const dt = slot.split(':')[1] ?? '';
    return dt ? `Daily ${dt}` : 'Daily Deal';
  }
  return 'Free Play';
}

export const freecellPlugin: GamePlugin<FreeCellSaveState | null> = {
  metadata: FREECELL_METADATA,
  schemaVersion: FREECELL_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as FreeCellSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, wins: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state?.dailyDate
      ? `freecell:daily:${state.dailyDate}`
      : `freecell:${state?.state.seed ?? 0}`,
    completed: Boolean(state?.state.won),
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.moves ?? 0,
  }),
};
