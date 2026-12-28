import type {
  GameDailyTierStatus,
  GameMetadata,
  GamePlayerSummary,
  GamePlugin,
  PuzzleRecordLogEntry,
  SaveSlotSummary,
} from '@hearthside/game-core';
import type { SolitaireLaunchMode, SolitaireSaveState, SolitaireStats } from './types';

export const SOLITAIRE_SCHEMA_VERSION = 1;
export const SOLITAIRE_STATS_SCHEMA_VERSION = 1;

export const SOLITAIRE_METADATA: GameMetadata = {
  id: 'solitaire',
  name: 'Klondike Solitaire',
  description:
    'A calm, tactile solo card sanctuary with Draw 1/3, Vegas scoring, hints, undo, and a shared Daily Deal.',
  category: 'card',
  icon: 'card',
  supportsOffline: true,
  engineVersion: '3.2.0-solitaire',
  supportedModes: [
    { id: 'daily', label: 'Daily Deal', description: 'Same shuffle for the whole family today' },
    { id: 'solo', label: 'Free Play', description: 'Draw 1/3 · Standard or Vegas scoring' },
  ],
};

function todayUTC(): string {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseSolitaireLaunchMode(modeId?: string): SolitaireLaunchMode {
  if (!modeId || modeId === 'solo') {
    return { mode: 'solo', slot: 'solo' };
  }
  if (modeId === 'daily') {
    const dt = todayUTC();
    return { mode: 'daily', slot: `daily:${dt}`, dailyDate: dt };
  }
  if (modeId.startsWith('daily:')) {
    const parts = modeId.split(':');
    const datePart = parts[1] ?? '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
      return { mode: 'daily', slot: `daily:${datePart}`, dailyDate: datePart };
    }
  }
  return { mode: 'solo', slot: 'solo' };
}

export function formatSolitaireSlotLabel(slot: string): string {
  if (slot.startsWith('daily:')) {
    return `Daily Deal (${slot.slice(6)})`;
  }
  return 'Free Play';
}

export function createEmptySolitaireStats(): SolitaireStats {
  return {
    gamesPlayed: 0,
    wins: 0,
    bestTimeMs: null,
    fewestMoves: null,
    highScore: 0,
    dailyStreak: 0,
    bestDailyStreak: 0,
    lastDailyDate: '',
    solvedDailyDates: [],
  };
}

export function normalizeSolitaireStats(raw: unknown): SolitaireStats {
  if (typeof raw !== 'object' || raw === null) {
    return createEmptySolitaireStats();
  }
  const rec = raw as Record<string, unknown>;
  const solvedRaw = rec['solvedDailyDates'];
  const solvedDailyDates = Array.isArray(solvedRaw)
    ? solvedRaw.filter((d): d is string => typeof d === 'string')
    : [];
  return {
    gamesPlayed: typeof rec['gamesPlayed'] === 'number' ? rec['gamesPlayed'] : 0,
    wins: typeof rec['wins'] === 'number' ? rec['wins'] : 0,
    bestTimeMs: typeof rec['bestTimeMs'] === 'number' ? rec['bestTimeMs'] : null,
    fewestMoves: typeof rec['fewestMoves'] === 'number' ? rec['fewestMoves'] : null,
    highScore: typeof rec['highScore'] === 'number' ? rec['highScore'] : 0,
    dailyStreak: typeof rec['dailyStreak'] === 'number' ? rec['dailyStreak'] : 0,
    bestDailyStreak: typeof rec['bestDailyStreak'] === 'number' ? rec['bestDailyStreak'] : 0,
    lastDailyDate: typeof rec['lastDailyDate'] === 'string' ? rec['lastDailyDate'] : '',
    solvedDailyDates,
  };
}

export function recomputeSolitaireStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: SolitaireStats,
): SolitaireStats {
  const base = baseline ?? createEmptySolitaireStats();
  const solRecords = records.filter((r) => r.gameId === 'solitaire');
  const completed = solRecords.filter((r) => r.status === 'completed');
  let bestTimeMs = base.bestTimeMs;
  for (const r of completed) {
    if (bestTimeMs === null || r.elapsedMs < bestTimeMs) {
      bestTimeMs = r.elapsedMs;
    }
  }
  return {
    ...base,
    gamesPlayed: Math.max(base.gamesPlayed, solRecords.length),
    wins: Math.max(base.wins, completed.length),
    bestTimeMs,
  };
}

export function summarizeSolitairePlayerProgress(
  rawStats: unknown,
  savedSlots: Readonly<Record<string, SaveSlotSummary>>,
  todayDate: string,
): GamePlayerSummary {
  const stats = normalizeSolitaireStats(rawStats);
  const slot = `daily:${todayDate}`;
  const save = savedSlots[slot];
  const isSolved = stats.solvedDailyDates.includes(todayDate) || Boolean(save?.completed);
  const status: GameDailyTierStatus['status'] = isSolved
    ? 'solved'
    : save
      ? 'in_progress'
      : 'not_started';
  return {
    gamesStarted: stats.gamesPlayed,
    gamesWon: stats.wins,
    winRatePercent: stats.gamesPlayed > 0 ? Math.round((stats.wins / stats.gamesPlayed) * 100) : 0,
    currentDailyStreak: stats.dailyStreak,
    bestDailyStreak: stats.bestDailyStreak,
    bestTimes: [
      {
        id: 'daily',
        label: 'Daily Deal',
        bestTimeMs: stats.bestTimeMs,
        gamesWon: stats.wins,
      },
    ],
    dailyDate: todayDate,
    dailyTiers: [
      {
        id: 'daily',
        label: 'Daily Deal',
        slot,
        status,
        elapsedMs: save?.elapsedMs,
      },
    ],
    totalCells: 52,
  };
}

export const solitairePlugin: GamePlugin<SolitaireSaveState | null> = {
  metadata: SOLITAIRE_METADATA,
  schemaVersion: SOLITAIRE_SCHEMA_VERSION,
  createInitialState: () => null,
  reduce: (state) => state,
  serializeState: (state) => JSON.stringify(state),
  deserializeState: (raw) => JSON.parse(raw) as SolitaireSaveState | null,
  extractStats: () => createEmptySolitaireStats(),
  extractSaveSummary: (save) => {
    const foundCount = save
      ? save.state.foundations.reduce((acc, pile) => acc + pile.length, 0)
      : 0;
    return {
      puzzleId: save
        ? save.state.dailyDate
          ? `solitaire:daily:${save.state.dailyDate}`
          : `solitaire:${save.state.seed}`
        : 'solitaire:none',
      completed: save ? save.state.phase === 'won' : false,
      elapsedMs: save?.elapsedMs ?? 0,
      filledCells: foundCount,
      totalCells: 52,
      progressLabel: `${foundCount}/52 foundation`,
    };
  },
};
