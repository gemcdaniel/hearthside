import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { SpadesLaunchMode, SpadesSaveState } from './types';

export const SPADES_SCHEMA_VERSION = 1;
export const SPADES_STATS_SCHEMA_VERSION = 1;

export interface SpadesStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const SPADES_METADATA: GameMetadata = {
  id: 'spades',
  name: 'Spades',
  description: 'Bid tricks with a partner, risk Nil for +100, and dodge sandbag penalties.',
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

export function parseSpadesLaunchMode(modeId?: string): SpadesLaunchMode {
  if (modeId?.startsWith('online:') && modeId.length > 7) {
    return { mode: 'online', slot: 'online', roomCode: modeId.slice(7).toUpperCase() };
  }
  if (modeId === 'online') {
    return { mode: 'online', slot: 'online' };
  }
  return { mode: 'solo', slot: 'solo' };
}

export function formatSpadesSlotLabel(slot: string): string {
  return slot === 'online' ? 'Online Table' : 'Solo vs. CPU';
}

export function normalizeSpadesStats(raw: unknown): SpadesStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeSpadesStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: SpadesStats,
): SpadesStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'spades' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'spades').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const spadesPlugin: GamePlugin<SpadesSaveState | null> = {
  metadata: SPADES_METADATA,
  schemaVersion: SPADES_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as SpadesSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `spades:${state.state.seed}` : 'spades:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.turnCount ?? 0,
  }),
};
