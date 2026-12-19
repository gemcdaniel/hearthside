import type {
  GameDailyTierStatus,
  GamePlayerSummary,
  PuzzleRecordLogEntry,
  SaveSlotSummary,
} from '@hearthside/game-core';
import type { ClearingsDifficulty } from './types';

export const CLEARINGS_STATS_SCHEMA_VERSION = 1;

export interface ClearingsDifficultyStats {
  readonly gamesStarted: number;
  readonly gamesWon: number;
  readonly bestTimeMs: number | null;
  readonly totalTimeMs: number;
}

export interface ClearingsProfileStats {
  readonly gamesStarted: number;
  readonly gamesWon: number;
  readonly currentDailyStreak: number;
  readonly bestDailyStreak: number;
  readonly lastDailyDate: string | null;
  readonly byDifficulty: Readonly<Record<ClearingsDifficulty, ClearingsDifficultyStats>>;
}

function emptyDiffStats(): ClearingsDifficultyStats {
  return { gamesStarted: 0, gamesWon: 0, bestTimeMs: null, totalTimeMs: 0 };
}

export function createEmptyClearingsStats(): ClearingsProfileStats {
  return {
    gamesStarted: 0,
    gamesWon: 0,
    currentDailyStreak: 0,
    bestDailyStreak: 0,
    lastDailyDate: null,
    byDifficulty: {
      easy: emptyDiffStats(),
      medium: emptyDiffStats(),
      hard: emptyDiffStats(),
    },
  };
}

function normalizeDiffStats(raw: unknown): ClearingsDifficultyStats {
  if (!raw || typeof raw !== 'object') {
    return emptyDiffStats();
  }
  const obj = raw as Partial<ClearingsDifficultyStats>;
  return {
    gamesStarted: typeof obj.gamesStarted === 'number' && obj.gamesStarted >= 0 ? obj.gamesStarted : 0,
    gamesWon: typeof obj.gamesWon === 'number' && obj.gamesWon >= 0 ? obj.gamesWon : 0,
    bestTimeMs:
      typeof obj.bestTimeMs === 'number' && Number.isFinite(obj.bestTimeMs) && obj.bestTimeMs >= 0
        ? obj.bestTimeMs
        : null,
    totalTimeMs: typeof obj.totalTimeMs === 'number' && obj.totalTimeMs >= 0 ? obj.totalTimeMs : 0,
  };
}

export function normalizeClearingsStats(raw: unknown): ClearingsProfileStats {
  if (!raw || typeof raw !== 'object') {
    return createEmptyClearingsStats();
  }
  const obj = raw as Partial<ClearingsProfileStats>;
  const byDiff = obj.byDifficulty;
  return {
    gamesStarted: typeof obj.gamesStarted === 'number' && obj.gamesStarted >= 0 ? obj.gamesStarted : 0,
    gamesWon: typeof obj.gamesWon === 'number' && obj.gamesWon >= 0 ? obj.gamesWon : 0,
    currentDailyStreak:
      typeof obj.currentDailyStreak === 'number' && obj.currentDailyStreak >= 0
        ? obj.currentDailyStreak
        : 0,
    bestDailyStreak:
      typeof obj.bestDailyStreak === 'number' && obj.bestDailyStreak >= 0 ? obj.bestDailyStreak : 0,
    lastDailyDate: typeof obj.lastDailyDate === 'string' ? obj.lastDailyDate : null,
    byDifficulty: {
      easy: normalizeDiffStats(byDiff?.easy),
      medium: normalizeDiffStats(byDiff?.medium),
      hard: normalizeDiffStats(byDiff?.hard),
    },
  };
}

function isNextDay(prevDate: string, nextDate: string): boolean {
  const prev = Date.parse(`${prevDate}T00:00:00Z`);
  const next = Date.parse(`${nextDate}T00:00:00Z`);
  if (!Number.isFinite(prev) || !Number.isFinite(next)) {
    return false;
  }
  return Math.round((next - prev) / 86_400_000) === 1;
}

export function recordClearingsGameStarted(
  stats: ClearingsProfileStats,
  difficulty: ClearingsDifficulty,
): ClearingsProfileStats {
  const diff = stats.byDifficulty[difficulty];
  return {
    ...stats,
    gamesStarted: stats.gamesStarted + 1,
    byDifficulty: {
      ...stats.byDifficulty,
      [difficulty]: { ...diff, gamesStarted: diff.gamesStarted + 1 },
    },
  };
}

export function recordClearingsGameCompleted(
  stats: ClearingsProfileStats,
  info: {
    readonly difficulty: ClearingsDifficulty;
    readonly elapsedMs: number;
    readonly isDaily: boolean;
    readonly dailyDate?: string;
  },
): { readonly stats: ClearingsProfileStats; readonly isNewPersonalBest: boolean } {
  const diff = stats.byDifficulty[info.difficulty];
  const isNewPersonalBest = diff.bestTimeMs === null || info.elapsedMs < diff.bestTimeMs;

  let currentDailyStreak = stats.currentDailyStreak;
  let bestDailyStreak = stats.bestDailyStreak;
  let lastDailyDate = stats.lastDailyDate;
  if (info.isDaily && info.dailyDate) {
    if (lastDailyDate === info.dailyDate) {
      // Same day already counted.
    } else if (lastDailyDate && isNextDay(lastDailyDate, info.dailyDate)) {
      currentDailyStreak += 1;
    } else {
      currentDailyStreak = 1;
    }
    bestDailyStreak = Math.max(bestDailyStreak, currentDailyStreak);
    lastDailyDate = info.dailyDate;
  }

  return {
    isNewPersonalBest,
    stats: {
      ...stats,
      gamesWon: stats.gamesWon + 1,
      currentDailyStreak,
      bestDailyStreak,
      lastDailyDate,
      byDifficulty: {
        ...stats.byDifficulty,
        [info.difficulty]: {
          ...diff,
          gamesWon: diff.gamesWon + 1,
          bestTimeMs: isNewPersonalBest ? info.elapsedMs : diff.bestTimeMs,
          totalTimeMs: diff.totalTimeMs + info.elapsedMs,
        },
      },
    },
  };
}

export function recomputeClearingsStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  legacyBaseline?: ClearingsProfileStats,
): ClearingsProfileStats {
  const base = legacyBaseline ?? createEmptyClearingsStats();
  const relevant = records
    .filter((r) => r.gameId === 'clearings')
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  if (relevant.length === 0) {
    return base;
  }

  let out = createEmptyClearingsStats();
  const dailyDates = new Set<string>();

  for (const rec of relevant) {
    const diff: ClearingsDifficulty =
      rec.difficulty === 'medium' || rec.difficulty === 'hard' ? rec.difficulty : 'easy';
    out = recordClearingsGameStarted(out, diff);
    if (rec.status === 'completed') {
      const outcome = recordClearingsGameCompleted(out, {
        difficulty: diff,
        elapsedMs: rec.elapsedMs,
        isDaily: rec.mode === 'daily',
        dailyDate: rec.dailyDate,
      });
      out = outcome.stats;
      if (rec.mode === 'daily' && rec.dailyDate) {
        dailyDates.add(rec.dailyDate);
      }
    }
  }

  const sortedDates = Array.from(dailyDates).sort();
  let curStreak = 0;
  let bestStreak = 0;
  for (let i = 0; i < sortedDates.length; i += 1) {
    const d = sortedDates[i];
    const prev = sortedDates[i - 1];
    if (!d) continue;
    curStreak = prev && isNextDay(prev, d) ? curStreak + 1 : 1;
    bestStreak = Math.max(bestStreak, curStreak);
  }

  return {
    ...out,
    currentDailyStreak: curStreak,
    bestDailyStreak: Math.max(bestStreak, base.bestDailyStreak),
    lastDailyDate: sortedDates[sortedDates.length - 1] ?? base.lastDailyDate,
  };
}

export function summarizeClearingsPlayerProgress(
  rawStats: unknown,
  savedSlots: Readonly<Record<string, SaveSlotSummary>>,
  todayDate: string,
): GamePlayerSummary {
  const stats = normalizeClearingsStats(rawStats);
  const winRatePercent =
    stats.gamesStarted <= 0
      ? 0
      : Math.min(100, Math.round((stats.gamesWon / stats.gamesStarted) * 100));

  const tiers: GameDailyTierStatus[] = (['easy', 'medium', 'hard'] as const).map((tier) => {
    const slot = `daily:${todayDate}:${tier}`;
    const save = savedSlots[slot];
    const label = tier === 'easy' ? '8×8' : tier === 'medium' ? '12×12' : '16×16';
    if (save?.completed) {
      return {
        id: tier,
        label,
        slot,
        status: 'solved',
        elapsedMs: save.elapsedMs,
        filledCells: save.filledCells,
      };
    }
    if (save) {
      return {
        id: tier,
        label,
        slot,
        status: 'in_progress',
        elapsedMs: save.elapsedMs,
        filledCells: save.filledCells,
      };
    }
    return {
      id: tier,
      label,
      slot,
      status: 'not_started',
    };
  });

  return {
    gamesStarted: stats.gamesStarted,
    gamesWon: stats.gamesWon,
    winRatePercent,
    currentDailyStreak: stats.currentDailyStreak,
    bestDailyStreak: stats.bestDailyStreak,
    bestTimes: (['easy', 'medium', 'hard'] as const).map((tier) => ({
      id: tier,
      label: tier === 'easy' ? '8×8' : tier === 'medium' ? '12×12' : '16×16',
      bestTimeMs: stats.byDifficulty[tier].bestTimeMs,
      gamesWon: stats.byDifficulty[tier].gamesWon,
    })),
    dailyDate: todayDate,
    dailyTiers: tiers,
  };
}
