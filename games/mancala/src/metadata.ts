import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { MancalaLaunchMode, MancalaSaveState } from './types';

export const MANCALA_SCHEMA_VERSION = 1;
export const MANCALA_STATS_SCHEMA_VERSION = 1;

export interface MancalaStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const MANCALA_METADATA: GameMetadata = {
  id: 'mancala',
  name: 'Mancala',
  description: 'Sow glass stones counter-clockwise, chain extra turns, and capture opposite pits.',
  category: 'board',
  icon: 'board',
  supportsOffline: true,
  engineVersion: '0.1.0-v3.2',
  supportedModes: [
    { id: 'solo', label: 'Solo vs. CPU', description: 'Offline 1v1 Kalah match against a CPU' },
    { id: 'pass_and_play', label: 'Pass & Play', description: 'Play 2 players on one device' },
    { id: 'online', label: 'Host / Join Table', description: 'Play 1v1 online with family' },
  ],
};

export function parseMancalaLaunchMode(modeId?: string): MancalaLaunchMode {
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

export function formatMancalaSlotLabel(slot: string): string {
  if (slot === 'online') return 'Online Table';
  if (slot === 'pass_and_play') return 'Pass & Play';
  return 'Solo vs. CPU';
}

export function normalizeMancalaStats(raw: unknown): MancalaStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeMancalaStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: MancalaStats,
): MancalaStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'mancala' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'mancala').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const mancalaPlugin: GamePlugin<MancalaSaveState | null> = {
  metadata: MANCALA_METADATA,
  schemaVersion: MANCALA_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as MancalaSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `mancala:${state.state.seed}` : 'mancala:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.moveCount ?? 0,
  }),
};
