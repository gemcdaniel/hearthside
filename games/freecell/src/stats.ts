import type {
  GameDailyTierStatus,
  GamePlayerSummary,
  PuzzleRecordLogEntry,
  SaveSlotSummary,
} from '@hearthside/game-core';
import type { FreeCellStats } from './types';

export const FREECELL_STATS_SCHEMA_VERSION = 1;

export function createEmptyFreeCellStats(): FreeCellStats {
  return {
    gamesPlayed: 0,
    wins: 0,
    dailyStreak: 0,
    bestDailyStreak: 0,
    dailySolvedDates: [],
  };
}

export function normalizeFreeCellStats(raw: unknown): FreeCellStats {
  if (typeof raw !== 'object' || raw === null) {
    return createEmptyFreeCellStats();
  }
  const r = raw as Record<string, unknown>;
  return {
    gamesPlayed: typeof r['gamesPlayed'] === 'number' ? r['gamesPlayed'] : 0,
    wins: typeof r['wins'] === 'number' ? r['wins'] : 0,
    bestTimeMs: typeof r['bestTimeMs'] === 'number' ? r['bestTimeMs'] : undefined,
    fewestMoves: typeof r['fewestMoves'] === 'number' ? r['fewestMoves'] : undefined,
    dailyStreak: typeof r['dailyStreak'] === 'number' ? r['dailyStreak'] : 0,
    bestDailyStreak: typeof r['bestDailyStreak'] === 'number' ? r['bestDailyStreak'] : 0,
    lastDailyDate: typeof r['lastDailyDate'] === 'string' ? r['lastDailyDate'] : undefined,
    dailySolvedDates: Array.isArray(r['dailySolvedDates'])
      ? (r['dailySolvedDates'] as unknown[]).filter((x): x is string => typeof x === 'string')
      : [],
  };
}

function isConsecutiveDay(prev: string | undefined, next: string): boolean {
  if (!prev) return false;
  const p = Date.parse(`${prev}T00:00:00Z`);
  const n = Date.parse(`${next}T00:00:00Z`);
  if (!Number.isFinite(p) || !Number.isFinite(n)) return false;
  return n - p === 86_400_000;
}

export function applyFreeCellCompletionToStats(
  prev: FreeCellStats,
  opts: {
    readonly won: boolean;
    readonly moves: number;
    readonly elapsedMs: number;
    readonly dailyDate?: string;
  },
): FreeCellStats {
  let dailyStreak = prev.dailyStreak;
  let bestDailyStreak = prev.bestDailyStreak;
  let lastDailyDate = prev.lastDailyDate;
  const solvedSet = new Set(prev.dailySolvedDates);

  if (opts.won && opts.dailyDate) {
    solvedSet.add(opts.dailyDate);
    if (!lastDailyDate || opts.dailyDate > lastDailyDate) {
      dailyStreak = isConsecutiveDay(lastDailyDate, opts.dailyDate) ? dailyStreak + 1 : 1;
      if (dailyStreak > bestDailyStreak) bestDailyStreak = dailyStreak;
      lastDailyDate = opts.dailyDate;
    }
  }

  return {
    gamesPlayed: prev.gamesPlayed + 1,
    wins: prev.wins + (opts.won ? 1 : 0),
    bestTimeMs:
      opts.won && (prev.bestTimeMs === undefined || opts.elapsedMs < prev.bestTimeMs)
        ? opts.elapsedMs
        : prev.bestTimeMs,
    fewestMoves:
      opts.won && (prev.fewestMoves === undefined || opts.moves < prev.fewestMoves)
        ? opts.moves
        : prev.fewestMoves,
    dailyStreak,
    bestDailyStreak,
    lastDailyDate,
    dailySolvedDates: Array.from(solvedSet).sort(),
  };
}

export function recomputeFreeCellStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  baseline?: FreeCellStats,
): FreeCellStats {
  let stats = baseline ? normalizeFreeCellStats(baseline) : createEmptyFreeCellStats();
  const fcRecords = records
    .filter((r) => r.gameId === 'freecell')
    .sort((a, b) => (a.completedAt ?? '').localeCompare(b.completedAt ?? ''));
  for (const r of fcRecords) {
    stats = applyFreeCellCompletionToStats(stats, {
      won: r.status === 'completed',
      moves: 0,
      elapsedMs: r.elapsedMs ?? 0,
      dailyDate: r.dailyDate,
    });
  }
  return stats;
}

export function summarizeFreeCellPlayerProgress(
  rawStats: unknown,
  savedSlots: Readonly<Record<string, SaveSlotSummary>>,
  todayDate: string,
): GamePlayerSummary {
  const stats = normalizeFreeCellStats(rawStats);
  const dailySlot = `daily:${todayDate}:daily`;
  const save = savedSlots[dailySlot];
  const solved = stats.dailySolvedDates.includes(todayDate) || Boolean(save?.completed);
  const status: GameDailyTierStatus['status'] = solved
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
        bestTimeMs: stats.bestTimeMs ?? null,
        gamesWon: stats.wins,
      },
    ],
    dailyDate: todayDate,
    dailyTiers: [
      {
        id: 'daily',
        label: 'Daily Deal',
        slot: dailySlot,
        status,
        elapsedMs: save?.elapsedMs,
      },
    ],
    totalCells: 52,
  };
}
