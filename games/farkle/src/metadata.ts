import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { FarkleLaunchMode, FarkleSaveState } from './types';

export const FARKLE_SCHEMA_VERSION = 1;
export const FARKLE_STATS_SCHEMA_VERSION = 1;

export interface FarkleStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const FARKLE_METADATA: GameMetadata = {
  id: 'farkle',
  name: 'Farkle',
  description:
    'Push your luck with 6 dice — lock scoring combos, chase Hot Dice, and bank before you bust!',
  category: 'dice',
  icon: 'dice',
  playerBadge: '2–4 Players · Dice',
  supportsOffline: true,
  engineVersion: '0.1.0-v3.3',
  supportedModes: [
    { id: 'solo', label: 'Solo vs. CPU', description: 'Race 1–3 Hearthside CPUs offline' },
    { id: 'pass_and_play', label: 'Pass & Play', description: '2–4 players share one device' },
    {
      id: 'online',
      label: 'Host / Join Table',
      description: 'Play 2–4 players online with family',
    },
  ],
};

export function parseFarkleLaunchMode(modeId?: string): FarkleLaunchMode {
  if (modeId?.startsWith('online:') && modeId.length > 7) {
    return { mode: 'online', slot: 'online', roomCode: modeId.slice(7).toUpperCase() };
  }
  if (modeId === 'online') return { mode: 'online', slot: 'online' };
  if (modeId === 'pass_and_play') return { mode: 'pass_and_play', slot: 'pass_and_play' };
  return { mode: 'solo', slot: 'solo' };
}

export function formatFarkleSlotLabel(slot: string): string {
  if (slot === 'online') return 'Online Table';
  if (slot === 'pass_and_play') return 'Pass & Play';
  return 'Solo vs. CPU';
}

export function normalizeFarkleStats(raw: unknown): FarkleStats {
  if (typeof raw !== 'object' || raw === null) return { gamesPlayed: 0, gamesWon: 0 };
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeFarkleStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: FarkleStats,
): FarkleStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'farkle' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'farkle').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const farklePlugin: GamePlugin<FarkleSaveState | null> = {
  metadata: FARKLE_METADATA,
  schemaVersion: FARKLE_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as FarkleSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `farkle:${state.state.seed}` : 'farkle:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.moveCount ?? 0,
  }),
};
