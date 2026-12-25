import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { GinRummyLaunchMode, GinRummySaveState } from './types';

export const GINRUMMY_SCHEMA_VERSION = 1;
export const GINRUMMY_STATS_SCHEMA_VERSION = 1;

export interface GinRummyStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const GINRUMMY_METADATA: GameMetadata = {
  id: 'ginrummy',
  name: 'Gin Rummy',
  description: 'Build sets and runs, trim deadwood, and knock or go Gin to claim the match.',
  category: 'card',
  icon: 'cards',
  supportsOffline: true,
  engineVersion: '1.0.0',
  supportedModes: [
    { id: 'solo', label: 'Solo vs. CPU', description: 'Offline 1v1 match against a CPU' },
    {
      id: 'online',
      label: 'Host / Join Table',
      description: 'Play 1v1 online with family',
    },
  ],
};

export function parseGinRummyLaunchMode(modeId?: string): GinRummyLaunchMode {
  if (modeId?.startsWith('online:') && modeId.length > 7) {
    return { mode: 'online', slot: 'online', roomCode: modeId.slice(7).toUpperCase() };
  }
  if (modeId === 'online') {
    return { mode: 'online', slot: 'online' };
  }
  return { mode: 'solo', slot: 'solo' };
}

export function formatGinRummySlotLabel(slot: string): string {
  return slot === 'online' ? 'Online Table' : 'Solo vs. CPU';
}

export function normalizeGinRummyStats(raw: unknown): GinRummyStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeGinRummyStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: GinRummyStats,
): GinRummyStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'ginrummy' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'ginrummy').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const ginRummyPlugin: GamePlugin<GinRummySaveState | null> = {
  metadata: GINRUMMY_METADATA,
  schemaVersion: GINRUMMY_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as GinRummySaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `ginrummy:${state.state.seed}` : 'ginrummy:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.turnCount ?? 0,
  }),
};
