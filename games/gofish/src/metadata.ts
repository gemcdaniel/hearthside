import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { GoFishLaunchMode, GoFishSaveState } from './types';

export const GOFISH_SCHEMA_VERSION = 1;
export const GOFISH_STATS_SCHEMA_VERSION = 1;

export interface GoFishStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const GOFISH_METADATA: GameMetadata = {
  id: 'gofish',
  name: 'Go Fish',
  description: 'Ask friends for matching ranks, dip into the pond, and collect the most books.',
  category: 'card',
  icon: 'cards',
  supportsOffline: true,
  engineVersion: '1.0.0',
  supportedModes: [
    { id: 'solo', label: 'Solo vs. CPU', description: 'Offline 2–4 player match against CPUs' },
    {
      id: 'online',
      label: 'Host / Join Table',
      description: 'Play online with family and CPU fillers',
    },
  ],
};

export function parseGoFishLaunchMode(modeId?: string): GoFishLaunchMode {
  if (modeId?.startsWith('online:') && modeId.length > 7) {
    return { mode: 'online', slot: 'online', roomCode: modeId.slice(7).toUpperCase() };
  }
  if (modeId === 'online') {
    return { mode: 'online', slot: 'online' };
  }
  return { mode: 'solo', slot: 'solo' };
}

export function formatGoFishSlotLabel(slot: string): string {
  return slot === 'online' ? 'Online Table' : 'Solo vs. CPU';
}

export function normalizeGoFishStats(raw: unknown): GoFishStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeGoFishStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: GoFishStats,
): GoFishStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'gofish' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'gofish').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const goFishPlugin: GamePlugin<GoFishSaveState | null> = {
  metadata: GOFISH_METADATA,
  schemaVersion: GOFISH_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as GoFishSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `gofish:${state.state.seed}` : 'gofish:none',
    completed: state ? state.state.status === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.turnCount ?? 0,
  }),
};
