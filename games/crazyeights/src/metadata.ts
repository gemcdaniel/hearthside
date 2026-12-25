import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { CrazyEightsLaunchMode, CrazyEightsSaveState } from './types';

export const CRAZYEIGHTS_SCHEMA_VERSION = 1;
export const CRAZYEIGHTS_STATS_SCHEMA_VERSION = 1;

export interface CrazyEightsStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const CRAZYEIGHTS_METADATA: GameMetadata = {
  id: 'crazyeights',
  name: 'Crazy Eights',
  description: 'Match suits or ranks, drop wild 8s, and empty your hand first.',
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

export function parseCrazyEightsLaunchMode(modeId?: string): CrazyEightsLaunchMode {
  if (modeId?.startsWith('online:') && modeId.length > 7) {
    return { mode: 'online', slot: 'online', roomCode: modeId.slice(7).toUpperCase() };
  }
  if (modeId === 'online') {
    return { mode: 'online', slot: 'online' };
  }
  return { mode: 'solo', slot: 'solo' };
}

export function formatCrazyEightsSlotLabel(slot: string): string {
  return slot === 'online' ? 'Online Table' : 'Solo vs. CPU';
}

export function normalizeCrazyEightsStats(raw: unknown): CrazyEightsStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeCrazyEightsStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: CrazyEightsStats,
): CrazyEightsStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'crazyeights' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(
      base.gamesPlayed,
      records.filter((r) => r.gameId === 'crazyeights').length,
    ),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const crazyEightsPlugin: GamePlugin<CrazyEightsSaveState | null> = {
  metadata: CRAZYEIGHTS_METADATA,
  schemaVersion: CRAZYEIGHTS_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as CrazyEightsSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `crazyeights:${state.state.seed}` : 'crazyeights:none',
    completed: state ? state.state.status === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.turnCount ?? 0,
  }),
};
