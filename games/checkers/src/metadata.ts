import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { CheckersLaunchMode, CheckersSaveState } from './types';

export const CHECKERS_SCHEMA_VERSION = 1;
export const CHECKERS_STATS_SCHEMA_VERSION = 1;

export interface CheckersStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const CHECKERS_METADATA: GameMetadata = {
  id: 'checkers',
  name: 'Checkers',
  description: 'Jump across the walnut-and-maple board, chain captures, and crown your Kings.',
  category: 'board',
  icon: 'board',
  supportsOffline: true,
  engineVersion: '0.1.0-v3.1',
  supportedModes: [
    { id: 'solo', label: 'Solo vs. CPU', description: 'Offline 1v1 match against a CPU' },
    { id: 'pass_and_play', label: 'Pass & Play', description: 'Play 2 players on one device' },
    { id: 'online', label: 'Host / Join Table', description: 'Play 1v1 online with family' },
  ],
};

export function parseCheckersLaunchMode(modeId?: string): CheckersLaunchMode {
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

export function formatCheckersSlotLabel(slot: string): string {
  if (slot === 'online') return 'Online Table';
  if (slot === 'pass_and_play') return 'Pass & Play';
  return 'Solo vs. CPU';
}

export function normalizeCheckersStats(raw: unknown): CheckersStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeCheckersStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: CheckersStats,
): CheckersStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'checkers' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'checkers').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const checkersPlugin: GamePlugin<CheckersSaveState | null> = {
  metadata: CHECKERS_METADATA,
  schemaVersion: CHECKERS_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as CheckersSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `checkers:${state.state.seed}` : 'checkers:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.moveCount ?? 0,
  }),
};
