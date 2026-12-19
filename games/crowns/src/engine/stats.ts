import type {
  GameDailyTierStatus,
  GamePlayerSummary,
  PuzzleRecordLogEntry,
  SaveSlotSummary,
} from '@hearthside/game-core';
import type { CrownsDifficulty } from './types';

export const CROWNS_STATS_SCHEMA_VERSION = 1;

export interface CrownsDifficultyStats {
  readonly gamesStarted: number;
  readonly gamesWon: number;
  readonly bestTimeMs: number | null;
  readonly totalTimeMs: number;
}

export interface CrownsProfileStats {
  readonly gamesStarted: number;
  readonly gamesWon: number;
  readonly currentDailyStreak: number;
  readonly bestDailyStreak: number;
  readonly lastDailyDate: string | null;
  readonly byDifficulty: Readonly<Record<CrownsDifficulty, CrownsDifficultyStats>>;
}

function emptyDiffStats(): CrownsDifficultyStats {
  return { gamesStarted: 0, gamesWon: 0, bestTimeMs: null, totalTimeMs: 0 };
}

export function createEmptyCrownsStats(): CrownsProfileStats {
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

function normalizeDiffStats(raw: unknown): CrownsDifficultyStats {
  if (!raw || typeof raw !== 'object') return emptyDiffStats();
  const obj = raw as Partial<CrownsDifficultyStats>;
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

export function normalizeCrownsStats(raw: unknown): CrownsProfileStats {
  if (!raw || typeof raw !== 'object') return createEmptyCrownsStats();
  const obj = raw as Partial<CrownsProfileStats>;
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
  if (!Number.isFinite(prev) || !Number.isFinite(next)) return false;
  return Math.round((next - prev) / 86_400_000) === 1;
}

export function recordCrownsGameStarted(
  stats: CrownsProfileStats,
  difficulty: CrownsDifficulty,
): CrownsProfileStats {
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

export function recordCrownsGameCompleted(
  stats: CrownsProfileStats,
  info: {
    readonly difficulty: CrownsDifficulty;
    readonly elapsedMs: number;
    readonly isDaily: boolean;
    readonly dailyDate?: string;
  },
): { readonly stats: CrownsProfileStats; readonly isNewPersonalBest: boolean } {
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

export function recomputeCrownsStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  legacyBaseline?: CrownsProfileStats,
): CrownsProfileStats {
  const base = legacyBaseline ?? createEmptyCrownsStats();
  const relevant = records
    .filter((r) => r.gameId === 'crowns')
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  if (relevant.length === 0) return base;

  let out = createEmptyCrownsStats();
  const dailyDates = new Set<string>();

  for (const rec of relevant) {
    const diff: CrownsDifficulty =
      rec.difficulty === 'medium' || rec.difficulty === 'hard' ? rec.difficulty : 'easy';
    out = recordCrownsGameStarted(out, diff);
    if (rec.status === 'completed') {
      const outcome = recordCrownsGameCompleted(out, {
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

export function summarizeCrownsPlayerProgress(
  rawStats: unknown,
  savedSlots: Readonly<Record<string, SaveSlotSummary>>,
  todayDate: string,
): GamePlayerSummary {
  const stats = normalizeCrownsStats(rawStats);
  const winRatePercent =
    stats.gamesStarted <= 0
      ? 0
      : Math.min(100, Math.round((stats.gamesWon / stats.gamesStarted) * 100));

  const tiers: GameDailyTierStatus[] = (['easy', 'medium', 'hard'] as const).map((tier) => {
    const slot = `daily:${todayDate}:${tier}`;
    const save = savedSlots[slot];
    const label = tier === 'easy' ? '6×6' : tier === 'medium' ? '8×8' : '10×10';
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
      label: tier === 'easy' ? '6×6' : tier === 'medium' ? '8×8' : '10×10',
      bestTimeMs: stats.byDifficulty[tier].bestTimeMs,
      gamesWon: stats.byDifficulty[tier].gamesWon,
    })),
    dailyDate: todayDate,
    dailyTiers: tiers,
  };
}
