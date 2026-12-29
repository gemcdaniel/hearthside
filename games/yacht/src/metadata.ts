import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { YachtLaunchMode, YachtSaveState } from './types';

export const YACHT_SCHEMA_VERSION = 1;
export const YACHT_STATS_SCHEMA_VERSION = 1;

export interface YachtStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const YACHT_METADATA: GameMetadata = {
  id: 'yacht',
  name: 'Yacht Dice',
  description:
    'Roll 5 dice across 13 classic categories, chase the +35 Upper Bonus, and lock in Five of a Kind.',
  category: 'dice',
  icon: 'dice',
  playerBadge: '1–4 Players · Dice',
  supportsOffline: true,
  engineVersion: '0.1.0-v3.3',
  supportedModes: [
    { id: 'solo', label: 'Solo / vs. CPU', description: 'High-score solo or 1–3 CPUs offline' },
    { id: 'pass_and_play', label: 'Pass & Play', description: '2–4 players share one device' },
    {
      id: 'online',
      label: 'Host / Join Table',
      description: 'Play 2–4 players online with family',
    },
  ],
};

export function parseYachtLaunchMode(modeId?: string): YachtLaunchMode {
  if (modeId?.startsWith('online:') && modeId.length > 7) {
    return { mode: 'online', slot: 'online', roomCode: modeId.slice(7).toUpperCase() };
  }
  if (modeId === 'online') return { mode: 'online', slot: 'online' };
  if (modeId === 'pass_and_play') return { mode: 'pass_and_play', slot: 'pass_and_play' };
  return { mode: 'solo', slot: 'solo' };
}

export function formatYachtSlotLabel(slot: string): string {
  if (slot === 'online') return 'Online Table';
  if (slot === 'pass_and_play') return 'Pass & Play';
  return 'Solo / vs. CPU';
}

export function normalizeYachtStats(raw: unknown): YachtStats {
  if (typeof raw !== 'object' || raw === null) return { gamesPlayed: 0, gamesWon: 0 };
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeYachtStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: YachtStats,
): YachtStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'yacht' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'yacht').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const yachtPlugin: GamePlugin<YachtSaveState | null> = {
  metadata: YACHT_METADATA,
  schemaVersion: YACHT_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as YachtSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `yacht:${state.state.seed}` : 'yacht:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.round ?? 0,
  }),
};
