import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { ChessLaunchMode, ChessSaveState } from './types';

export const CHESS_SCHEMA_VERSION = 1;
export const CHESS_STATS_SCHEMA_VERSION = 1;

export interface ChessStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const CHESS_METADATA: GameMetadata = {
  id: 'chess',
  name: 'Chess',
  description: 'Command carved Staunton pieces with castling, en passant, promotions, and checks.',
  category: 'board',
  icon: 'board',
  supportsOffline: true,
  engineVersion: '0.1.0-v3.2',
  supportedModes: [
    { id: 'solo', label: 'Solo vs. CPU', description: 'Offline standard Chess match vs. CPU' },
    { id: 'pass_and_play', label: 'Pass & Play', description: 'Play 2 players on one device' },
    { id: 'online', label: 'Host / Join Table', description: 'Play 1v1 online with family' },
  ],
};

export function parseChessLaunchMode(modeId?: string): ChessLaunchMode {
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

export function formatChessSlotLabel(slot: string): string {
  if (slot === 'online') return 'Online Table';
  if (slot === 'pass_and_play') return 'Pass & Play';
  return 'Solo vs. CPU';
}

export function normalizeChessStats(raw: unknown): ChessStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeChessStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: ChessStats,
): ChessStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'chess' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'chess').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const chessPlugin: GamePlugin<ChessSaveState | null> = {
  metadata: CHESS_METADATA,
  schemaVersion: CHESS_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as ChessSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `chess:${state.state.seed}` : 'chess:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.moveCount ?? 0,
  }),
};
