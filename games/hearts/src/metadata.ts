import type { GameMetadata, GamePlugin, PuzzleRecordLogEntry } from '@hearthside/game-core';
import type { HeartsLaunchMode, HeartsSaveState } from './types';

export const HEARTS_SCHEMA_VERSION = 1;
export const HEARTS_STATS_SCHEMA_VERSION = 1;

export interface HeartsStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
}

export const HEARTS_METADATA: GameMetadata = {
  id: 'hearts',
  name: 'Hearts',
  description: 'Pass 3 cards, dodge Hearts and the Queen of Spades, or shoot the moon.',
  category: 'card',
  icon: 'cards',
  supportsOffline: true,
  engineVersion: '1.0.0',
  supportedModes: [
    { id: 'solo', label: 'Solo vs. CPU', description: 'Offline 4-player match against CPUs' },
    {
      id: 'online',
      label: 'Host / Join Table',
      description: 'Play online with family and CPU fillers',
    },
  ],
};

export function parseHeartsLaunchMode(modeId?: string): HeartsLaunchMode {
  if (modeId?.startsWith('online:') && modeId.length > 7) {
    return { mode: 'online', slot: 'online', roomCode: modeId.slice(7).toUpperCase() };
  }
  if (modeId === 'online') {
    return { mode: 'online', slot: 'online' };
  }
  return { mode: 'solo', slot: 'solo' };
}

export function formatHeartsSlotLabel(slot: string): string {
  return slot === 'online' ? 'Online Table' : 'Solo vs. CPU';
}

export function normalizeHeartsStats(raw: unknown): HeartsStats {
  if (typeof raw !== 'object' || raw === null) {
    return { gamesPlayed: 0, gamesWon: 0 };
  }
  const rec = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    gamesWon: typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0,
  };
}

export function recomputeHeartsStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: HeartsStats,
): HeartsStats {
  const base = baseline ?? { gamesPlayed: 0, gamesWon: 0 };
  const won = records.filter((r) => r.gameId === 'hearts' && r.status === 'completed').length;
  return {
    gamesPlayed: Math.max(base.gamesPlayed, records.filter((r) => r.gameId === 'hearts').length),
    gamesWon: Math.max(base.gamesWon, won),
  };
}

export const heartsPlugin: GamePlugin<HeartsSaveState | null> = {
  metadata: HEARTS_METADATA,
  schemaVersion: HEARTS_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as HeartsSaveState | null,
  extractStats: () => ({ gamesPlayed: 0, gamesWon: 0 }),
  extractSaveSummary: (state) => ({
    puzzleId: state ? `hearts:${state.state.seed}` : 'hearts:none',
    completed: state ? state.state.phase === 'finished' : false,
    elapsedMs: state?.elapsedMs ?? 0,
    filledCells: state?.state.turnCount ?? 0,
  }),
};
