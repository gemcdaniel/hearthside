import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { CribbageLaunchMode, CribbageSaveState } from './types';

export const CRIBBAGE_SCHEMA_VERSION = 1;
export const CRIBBAGE_STATS_SCHEMA_VERSION = 1;

export interface CribbageStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const CRIBBAGE_METADATA: GameMetadata = {
  id: 'cribbage',
  name: 'Cribbage',
  description:
    'Discard to the crib, peg to 31, and score fifteens, runs, and flushes around the wooden track.',
  category: 'card',
  icon: 'cards',
  supportsOffline: true,
  engineVersion: '0.1.0-v3.1',
  supportedModes: [
    { id: 'solo', label: 'Solo vs. CPU', description: 'Offline 2–4 player match against CPUs' },
    { id: 'online', label: 'Host / Join Table', description: 'Play online with family' },
  ],
};

export function parseCribbageLaunchMode(modeId?: string): CribbageLaunchMode {
  if (modeId?.startsWith('online:') && modeId.length > 7) {
    return { mode: 'online', slot: 'online', roomCode: modeId.slice(7).toUpperCase() };
  }
  if (modeId === 'online') {
    return { mode: 'online', slot: 'online' };
  }
  return { mode: 'solo', slot: 'solo' };
}

export function formatCribbageSlotLabel(slot: string): string {
  return slot === 'online' ? 'Online Table' : 'Solo vs. CPU';
}

export function normalizeCribbageStats(raw: unknown): CribbageStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeCribbageStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: CribbageStats,
): CribbageStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'cribbage' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'cribbage').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const cribbagePlugin: GamePlugin<CribbageSaveState | null> = {
  metadata: CRIBBAGE_METADATA,
  schemaVersion: CRIBBAGE_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as CribbageSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `cribbage:${state.state.seed}` : 'cribbage:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.handNumber ?? 0,
  }),
};
