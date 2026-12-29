import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { ConnectFourLaunchMode, ConnectFourSaveState } from './types';

export const CONNECTFOUR_SCHEMA_VERSION = 1;
export const CONNECTFOUR_STATS_SCHEMA_VERSION = 1;

export interface ConnectFourStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const CONNECTFOUR_METADATA: GameMetadata = {
  id: 'connectfour',
  name: 'Connect Four',
  description: 'Drop ceramic discs down the wooden rack and align four in a row before your rival.',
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

export function parseConnectFourLaunchMode(modeId?: string): ConnectFourLaunchMode {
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

export function formatConnectFourSlotLabel(slot: string): string {
  if (slot === 'online') return 'Online Table';
  if (slot === 'pass_and_play') return 'Pass & Play';
  return 'Solo vs. CPU';
}

export function normalizeConnectFourStats(raw: unknown): ConnectFourStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeConnectFourStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: ConnectFourStats,
): ConnectFourStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'connectfour' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(
      base.gamesPlayed,
      records.filter((r) => r.gameId === 'connectfour').length,
    ),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const connectFourPlugin: GamePlugin<ConnectFourSaveState | null> = {
  metadata: CONNECTFOUR_METADATA,
  schemaVersion: CONNECTFOUR_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as ConnectFourSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `connectfour:${state.state.seed}` : 'connectfour:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.moveCount ?? 0,
  }),
};
