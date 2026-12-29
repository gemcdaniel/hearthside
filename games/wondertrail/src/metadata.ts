import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { TrailLaunchMode, TrailSaveState } from './types';

export const WONDERTRAIL_SCHEMA_VERSION = 1;
export const WONDERTRAIL_STATS_SCHEMA_VERSION = 1;

export interface WonderTrailStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const WONDERTRAIL_METADATA: GameMetadata = {
  id: 'wondertrail',
  name: 'Wonder Trail',
  description:
    'Race 2–4 pawns along illustrated candy, woodland, or cosmic trails using color cards, shortcuts, and landmarks.',
  category: 'board',
  icon: 'board',
  playerBadge: '2–4 Players · Family',
  supportsOffline: true,
  engineVersion: '0.1.0-v3.3',
  supportedModes: [
    { id: 'solo', label: 'Solo vs. CPU', description: 'Race against 1–3 Hearthside CPUs offline' },
    {
      id: 'pass_and_play',
      label: 'Pass & Play',
      description: '2–4 players share one device offline',
    },
    {
      id: 'online',
      label: 'Host / Join Table',
      description: 'Play 2–4 players online with family',
    },
  ],
};

export function parseWonderTrailLaunchMode(modeId?: string): TrailLaunchMode {
  if (modeId?.startsWith('online:') && modeId.length > 7) {
    return { mode: 'online', slot: 'online', roomCode: modeId.slice(7).toUpperCase() };
  }
  if (modeId === 'online') {
    return { mode: 'online', slot: 'online' };
  }
  if (modeId === 'pass_and_play') {
    return { mode: 'pass_and_play', slot: 'pass_and_play' };
  }
  return { mode: 'solo', slot: 'solo' };
}

export function formatWonderTrailSlotLabel(slot: string): string {
  if (slot === 'online') return 'Online Table';
  if (slot === 'pass_and_play') return 'Pass & Play';
  return 'Solo vs. CPU';
}

export function normalizeWonderTrailStats(raw: unknown): WonderTrailStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeWonderTrailStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: WonderTrailStats,
): WonderTrailStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'wondertrail' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(
      base.gamesPlayed,
      records.filter((r) => r.gameId === 'wondertrail').length,
    ),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const wonderTrailPlugin: GamePlugin<TrailSaveState | null> = {
  metadata: WONDERTRAIL_METADATA,
  schemaVersion: WONDERTRAIL_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as TrailSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `wondertrail:${state.state.seed}` : 'wondertrail:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.moveCount ?? 0,
  }),
};
