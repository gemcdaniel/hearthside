import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { EuchreLaunchMode, EuchreSaveState } from './types';

export const EUCHRE_SCHEMA_VERSION = 1;
export const EUCHRE_STATS_SCHEMA_VERSION = 1;

export interface EuchreStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const EUCHRE_METADATA: GameMetadata = {
  id: 'euchre',
  name: 'Euchre',
  description: 'Team up 2v2, call trump with Right & Left Bowers, or go alone for 4 points.',
  category: 'card',
  icon: 'cards',
  supportsOffline: true,
  engineVersion: '1.0.0',
  supportedModes: [
    { id: 'solo', label: 'Solo vs. CPU', description: 'Offline 2v2 match with a CPU partner' },
    {
      id: 'online',
      label: 'Host / Join Table',
      description: 'Play 2v2 online with family and CPU fillers',
    },
  ],
};

export function parseEuchreLaunchMode(modeId?: string): EuchreLaunchMode {
  if (modeId?.startsWith('online:') && modeId.length > 7) {
    return { mode: 'online', slot: 'online', roomCode: modeId.slice(7).toUpperCase() };
  }
  if (modeId === 'online') {
    return { mode: 'online', slot: 'online' };
  }
  return { mode: 'solo', slot: 'solo' };
}

export function formatEuchreSlotLabel(slot: string): string {
  return slot === 'online' ? 'Online Table' : 'Solo vs. CPU';
}

export function normalizeEuchreStats(raw: unknown): EuchreStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeEuchreStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: EuchreStats,
): EuchreStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'euchre' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'euchre').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const euchrePlugin: GamePlugin<EuchreSaveState | null> = {
  metadata: EUCHRE_METADATA,
  schemaVersion: EUCHRE_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as EuchreSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `euchre:${state.state.seed}` : 'euchre:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.turnCount ?? 0,
  }),
};
