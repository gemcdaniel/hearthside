import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { DominoLaunchMode, DominoSaveState } from './types';

export const DOMINOES_SCHEMA_VERSION = 1;
export const DOMINOES_STATS_SCHEMA_VERSION = 1;

export interface DominoesStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const DOMINOES_METADATA: GameMetadata = {
  id: 'dominoes',
  name: 'Dominoes',
  description: 'Match carved ivory Double-6 tiles across Draw, Block, and All Fives modes.',
  category: 'board',
  icon: 'board',
  playerBadge: '2–4 Players',
  supportsOffline: true,
  engineVersion: '3.3.0-dominoes',
  supportedModes: [
    { id: 'solo', label: 'Solo vs. CPU', description: 'Offline 2–4 player match vs. CPU' },
    { id: 'pass_and_play', label: 'Pass & Play', description: 'Pass device between 2–4 players' },
    { id: 'online', label: 'Host / Join Table', description: 'Play online with family' },
  ],
};

export function parseDominoesLaunchMode(modeId?: string): DominoLaunchMode {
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

export function formatDominoesSlotLabel(slot: string): string {
  if (slot === 'online') return 'Online Table';
  if (slot === 'pass_and_play') return 'Pass & Play';
  return 'Solo vs. CPU';
}

export function normalizeDominoesStats(raw: unknown): DominoesStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeDominoesStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: DominoesStats,
): DominoesStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'dominoes' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'dominoes').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const dominoesPlugin: GamePlugin<DominoSaveState | null> = {
  metadata: DOMINOES_METADATA,
  schemaVersion: DOMINOES_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as DominoSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `dominoes:${state.state.seed}` : 'dominoes:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.moveCount ?? 0,
  }),
};
