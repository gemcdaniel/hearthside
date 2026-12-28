import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { Rummy500LaunchMode, Rummy500SaveState } from './types';

export const RUMMY500_SCHEMA_VERSION = 1;
export const RUMMY500_STATS_SCHEMA_VERSION = 1;

export interface Rummy500Stats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const RUMMY500_METADATA: GameMetadata = {
  id: 'rummy500',
  name: 'Rummy 500',
  description:
    'Pick up fanned discards, lay down sets and runs, lay off on any meld, and race to 500 points.',
  category: 'card',
  icon: 'cards',
  supportsOffline: true,
  engineVersion: '0.1.0-v3.1',
  supportedModes: [
    { id: 'solo', label: 'Solo vs. CPU', description: 'Offline 2–4 player match against CPUs' },
    { id: 'online', label: 'Host / Join Table', description: 'Play online with family' },
  ],
};

export function parseRummy500LaunchMode(modeId?: string): Rummy500LaunchMode {
  if (modeId?.startsWith('online:') && modeId.length > 7) {
    return { mode: 'online', slot: 'online', roomCode: modeId.slice(7).toUpperCase() };
  }
  if (modeId === 'online') {
    return { mode: 'online', slot: 'online' };
  }
  return { mode: 'solo', slot: 'solo' };
}

export function formatRummy500SlotLabel(slot: string): string {
  return slot === 'online' ? 'Online Table' : 'Solo vs. CPU';
}

export function normalizeRummy500Stats(raw: unknown): Rummy500Stats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeRummy500StatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: Rummy500Stats,
): Rummy500Stats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'rummy500' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'rummy500').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const rummy500Plugin: GamePlugin<Rummy500SaveState | null> = {
  metadata: RUMMY500_METADATA,
  schemaVersion: RUMMY500_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as Rummy500SaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `rummy500:${state.state.seed}` : 'rummy500:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.handNumber ?? 0,
  }),
};
