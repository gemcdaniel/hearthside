import {
  mergePuzzleRecordLists,
  type GameDailyTierStatus,
  type GamePlayerSummary,
  type PuzzleRecordLogEntry,
  type SaveSlotSummary,
} from '@hearthside/game-core';
import {
  LETTERGRID_DIFFICULTIES,
  formatLettergridShortDifficultyLabel,
  getLocalDateString,
  isLettergridDifficulty,
  isValidDateKey,
  lettergridDailySlotKey,
} from './daily';
import type { LettergridDifficulty } from './types';

export const LETTERGRID_STATS_SCHEMA_VERSION = 1;

export interface LettergridDifficultyStats {
  readonly gamesStarted: number;
  readonly gamesCompleted: number;
  readonly bestScore: number;
  readonly totalScore: number;
  readonly bestWordsFound: number;
  readonly totalWordsFound: number;
  readonly totalPlayMs: number;
}

export interface LettergridProfileStats {
  readonly schemaVersion: number;
  readonly gamesStarted: number;
  readonly gamesCompleted: number;
  readonly bestScore: number;
  readonly totalPlayMs: number;
  readonly byDifficulty: {
    readonly easy: LettergridDifficultyStats;
    readonly hard: LettergridDifficultyStats;
  };
  readonly dailyCompletedDates: readonly string[];
  readonly dailySolvedKeys: Readonly<Record<string, number>>;
  readonly currentDailyStreak: number;
  readonly bestDailyStreak: number;
}

function emptyDifficultyStats(): LettergridDifficultyStats {
  return {
    gamesStarted: 0,
    gamesCompleted: 0,
    bestScore: 0,
    totalScore: 0,
    bestWordsFound: 0,
    totalWordsFound: 0,
    totalPlayMs: 0,
  };
}

export function createEmptyLettergridStats(): LettergridProfileStats {
  return {
    schemaVersion: LETTERGRID_STATS_SCHEMA_VERSION,
    gamesStarted: 0,
    gamesCompleted: 0,
    bestScore: 0,
    totalPlayMs: 0,
    byDifficulty: {
      easy: emptyDifficultyStats(),
      hard: emptyDifficultyStats(),
    },
    dailyCompletedDates: [],
    dailySolvedKeys: {},
    currentDailyStreak: 0,
    bestDailyStreak: 0,
  };
}

function safeNonNegInt(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 0;
}

function normalizeDifficultyStats(raw: unknown): LettergridDifficultyStats {
  if (typeof raw !== 'object' || raw === null) {
    return emptyDifficultyStats();
  }
  const r = raw as Record<string, unknown>;
  return {
    gamesStarted: safeNonNegInt(r.gamesStarted),
    gamesCompleted: safeNonNegInt(r.gamesCompleted),
    bestScore: safeNonNegInt(r.bestScore),
    totalScore: safeNonNegInt(r.totalScore),
    bestWordsFound: safeNonNegInt(r.bestWordsFound),
    totalWordsFound: safeNonNegInt(r.totalWordsFound),
    totalPlayMs:
      typeof r.totalPlayMs === 'number' && Number.isFinite(r.totalPlayMs) && r.totalPlayMs >= 0
        ? r.totalPlayMs
        : 0,
  };
}

function dateKeyToDayNumber(dateStr: string): number | null {
  if (!isValidDateKey(dateStr)) {
    return null;
  }
  const ms = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(ms)) {
    return null;
  }
  return Math.floor(ms / 86_400_000);
}

export function computeDailyStreaks(
  completedDates: readonly string[],
  todayDate = getLocalDateString(),
): { readonly current: number; readonly best: number } {
  const uniqueDays = Array.from(
    new Set(
      completedDates
        .filter(isValidDateKey)
        .map(dateKeyToDayNumber)
        .filter((d): d is number => d !== null),
    ),
  ).sort((a, b) => a - b);

  if (uniqueDays.length === 0) {
    return { current: 0, best: 0 };
  }

  let best = 0;
  let run = 0;
  let prevDay: number | null = null;
  for (const day of uniqueDays) {
    if (prevDay !== null && day === prevDay + 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > best) {
      best = run;
    }
    prevDay = day;
  }

  const todayNum = dateKeyToDayNumber(todayDate);
  if (todayNum === null) {
    return { current: 0, best };
  }

  const daySet = new Set(uniqueDays);
  let anchor: number | null = null;
  if (daySet.has(todayNum)) {
    anchor = todayNum;
  } else if (daySet.has(todayNum - 1)) {
    anchor = todayNum - 1;
  }

  if (anchor === null) {
    return { current: 0, best };
  }

  let current = 0;
  let cursor = anchor;
  while (daySet.has(cursor)) {
    current += 1;
    cursor -= 1;
  }

  return { current, best };
}

export function normalizeLettergridStats(
  raw: unknown,
  todayDate = getLocalDateString(),
): LettergridProfileStats {
  if (typeof raw !== 'object' || raw === null) {
    return createEmptyLettergridStats();
  }
  const r = raw as Record<string, unknown>;
  const byDiffRaw =
    typeof r.byDifficulty === 'object' && r.byDifficulty !== null
      ? (r.byDifficulty as Record<string, unknown>)
      : {};

  const dailyCompletedDates = Array.isArray(r.dailyCompletedDates)
    ? Array.from(
        new Set(
          r.dailyCompletedDates.filter(
            (d): d is string => typeof d === 'string' && isValidDateKey(d),
          ),
        ),
      ).sort()
    : [];

  const dailySolvedKeys: Record<string, number> = {};
  if (typeof r.dailySolvedKeys === 'object' && r.dailySolvedKeys !== null) {
    for (const [k, v] of Object.entries(r.dailySolvedKeys as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        dailySolvedKeys[k] = Math.floor(v);
      }
    }
  }

  const streaks = computeDailyStreaks(dailyCompletedDates, todayDate);
  const easy = normalizeDifficultyStats(byDiffRaw.easy);
  const hard = normalizeDifficultyStats(byDiffRaw.hard);

  return {
    schemaVersion: LETTERGRID_STATS_SCHEMA_VERSION,
    gamesStarted: Math.max(safeNonNegInt(r.gamesStarted), easy.gamesStarted + hard.gamesStarted),
    gamesCompleted: Math.max(
      safeNonNegInt(r.gamesCompleted),
      easy.gamesCompleted + hard.gamesCompleted,
    ),
    bestScore: Math.max(safeNonNegInt(r.bestScore), easy.bestScore, hard.bestScore),
    totalPlayMs:
      typeof r.totalPlayMs === 'number' && Number.isFinite(r.totalPlayMs) && r.totalPlayMs >= 0
        ? r.totalPlayMs
        : easy.totalPlayMs + hard.totalPlayMs,
    byDifficulty: { easy, hard },
    dailyCompletedDates,
    dailySolvedKeys,
    currentDailyStreak: streaks.current,
    bestDailyStreak: Math.max(streaks.best, safeNonNegInt(r.bestDailyStreak)),
  };
}

export function recordLettergridGameStarted(
  stats: LettergridProfileStats,
  difficulty: LettergridDifficulty,
): LettergridProfileStats {
  const prev = stats.byDifficulty[difficulty];
  return {
    ...stats,
    gamesStarted: stats.gamesStarted + 1,
    byDifficulty: {
      ...stats.byDifficulty,
      [difficulty]: {
        ...prev,
        gamesStarted: prev.gamesStarted + 1,
      },
    },
  };
}

export interface RecordLettergridCompletionInput {
  readonly difficulty: LettergridDifficulty;
  readonly score: number;
  readonly wordsFound: number;
  readonly elapsedMs: number;
  readonly isDaily: boolean;
  readonly dailyDate?: string;
  readonly todayDate?: string;
}

export function recordLettergridGameCompleted(
  stats: LettergridProfileStats,
  input: RecordLettergridCompletionInput,
): { readonly stats: LettergridProfileStats; readonly isNewHighScore: boolean } {
  const safeScore = Math.max(0, Math.floor(input.score));
  const safeWords = Math.max(0, Math.floor(input.wordsFound));
  const safeElapsed = Math.max(0, Math.round(input.elapsedMs));
  const prev = stats.byDifficulty[input.difficulty];
  const isNewHighScore = safeScore > 0 && safeScore > prev.bestScore;

  const updatedDiff: LettergridDifficultyStats = {
    ...prev,
    gamesCompleted: prev.gamesCompleted + 1,
    bestScore: Math.max(prev.bestScore, safeScore),
    totalScore: prev.totalScore + safeScore,
    bestWordsFound: Math.max(prev.bestWordsFound, safeWords),
    totalWordsFound: prev.totalWordsFound + safeWords,
    totalPlayMs: prev.totalPlayMs + safeElapsed,
  };

  let dailyCompletedDates = stats.dailyCompletedDates;
  let dailySolvedKeys = stats.dailySolvedKeys;
  if (input.isDaily && input.dailyDate && isValidDateKey(input.dailyDate)) {
    dailyCompletedDates = Array.from(new Set([...dailyCompletedDates, input.dailyDate])).sort();
    const key = `${input.dailyDate}:${input.difficulty}`;
    const prevBest = dailySolvedKeys[key];
    dailySolvedKeys = {
      ...dailySolvedKeys,
      [key]: prevBest !== undefined ? Math.max(prevBest, safeScore) : safeScore,
    };
  }

  const streaks = computeDailyStreaks(dailyCompletedDates, input.todayDate ?? getLocalDateString());

  return {
    isNewHighScore,
    stats: {
      ...stats,
      gamesCompleted: stats.gamesCompleted + 1,
      bestScore: Math.max(stats.bestScore, safeScore),
      totalPlayMs: stats.totalPlayMs + safeElapsed,
      byDifficulty: {
        ...stats.byDifficulty,
        [input.difficulty]: updatedDiff,
      },
      dailyCompletedDates,
      dailySolvedKeys,
      currentDailyStreak: streaks.current,
      bestDailyStreak: Math.max(streaks.best, stats.bestDailyStreak),
    },
  };
}

export function recomputeLettergridStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  legacyBaseline?: LettergridProfileStats,
  todayDate = getLocalDateString(),
): LettergridProfileStats {
  const merged = mergePuzzleRecordLists([], records).filter((r) => r.gameId === 'lettergrid');

  const buckets: Record<
    LettergridDifficulty,
    { started: number; completed: number; bestScore: number; totalScore: number; totalPlayMs: number }
  > = {
    easy: { started: 0, completed: 0, bestScore: 0, totalScore: 0, totalPlayMs: 0 },
    hard: { started: 0, completed: 0, bestScore: 0, totalScore: 0, totalPlayMs: 0 },
  };

  const dailyDateSet = new Set<string>(legacyBaseline?.dailyCompletedDates ?? []);
  const dailySolvedKeys: Record<string, number> = { ...(legacyBaseline?.dailySolvedKeys ?? {}) };
  let totalPlayMs = 0;

  for (const rec of merged) {
    const diff: LettergridDifficulty = isLettergridDifficulty(rec.difficulty)
      ? rec.difficulty
      : 'easy';
    const b = buckets[diff];
    b.started += 1;

    if (rec.status === 'completed') {
      const safeElapsed = Math.max(0, Math.round(rec.elapsedMs));
      const safeScore = Math.max(0, Math.floor(rec.hintsUsed));
      b.completed += 1;
      b.bestScore = Math.max(b.bestScore, safeScore);
      b.totalScore += safeScore;
      b.totalPlayMs += safeElapsed;
      totalPlayMs += safeElapsed;

      if (rec.mode === 'daily' && rec.dailyDate && isValidDateKey(rec.dailyDate)) {
        dailyDateSet.add(rec.dailyDate);
        const key = `${rec.dailyDate}:${diff}`;
        const prev = dailySolvedKeys[key];
        dailySolvedKeys[key] = prev !== undefined ? Math.max(prev, safeScore) : safeScore;
      }
    }
  }

  const finalize = (diff: LettergridDifficulty): LettergridDifficultyStats => {
    const recB = buckets[diff];
    const baseB = legacyBaseline?.byDifficulty[diff];
    const gamesCompleted = Math.max(recB.completed, baseB?.gamesCompleted ?? 0);
    return {
      gamesStarted: Math.max(recB.started, gamesCompleted, baseB?.gamesStarted ?? 0),
      gamesCompleted,
      bestScore: Math.max(recB.bestScore, baseB?.bestScore ?? 0),
      totalScore: Math.max(recB.totalScore, baseB?.totalScore ?? 0),
      bestWordsFound: baseB?.bestWordsFound ?? 0,
      totalWordsFound: baseB?.totalWordsFound ?? 0,
      totalPlayMs: Math.max(recB.totalPlayMs, baseB?.totalPlayMs ?? 0),
    };
  };

  const easy = finalize('easy');
  const hard = finalize('hard');
  const dailyCompletedDates = Array.from(dailyDateSet).filter(isValidDateKey).sort();
  const streaks = computeDailyStreaks(dailyCompletedDates, todayDate);

  return {
    schemaVersion: LETTERGRID_STATS_SCHEMA_VERSION,
    gamesStarted: Math.max(
      easy.gamesStarted + hard.gamesStarted,
      legacyBaseline?.gamesStarted ?? 0,
    ),
    gamesCompleted: easy.gamesCompleted + hard.gamesCompleted,
    bestScore: Math.max(easy.bestScore, hard.bestScore, legacyBaseline?.bestScore ?? 0),
    totalPlayMs: Math.max(totalPlayMs, easy.totalPlayMs + hard.totalPlayMs),
    byDifficulty: { easy, hard },
    dailyCompletedDates,
    dailySolvedKeys,
    currentDailyStreak: streaks.current,
    bestDailyStreak: Math.max(streaks.best, legacyBaseline?.bestDailyStreak ?? 0),
  };
}

export function summarizeLettergridPlayerProgress(
  rawStats: unknown,
  savedSlots: Readonly<Record<string, SaveSlotSummary>>,
  todayDate = getLocalDateString(),
): GamePlayerSummary {
  const stats = normalizeLettergridStats(rawStats, todayDate);
  const winRatePercent =
    stats.gamesStarted <= 0
      ? 0
      : Math.min(100, Math.round((stats.gamesCompleted / stats.gamesStarted) * 100));

  const dailyTiers: GameDailyTierStatus[] = LETTERGRID_DIFFICULTIES.map((diff) => {
    const slot = lettergridDailySlotKey(todayDate, diff);
    const save = savedSlots[slot];
    const solvedKey = `${todayDate}:${diff}`;
    const solvedScore = stats.dailySolvedKeys[solvedKey];

    if (save?.completed || solvedScore !== undefined) {
      return {
        id: diff,
        label: formatLettergridShortDifficultyLabel(diff),
        slot,
        status: 'solved',
        elapsedMs: save?.elapsedMs,
        filledCells: save?.filledCells,
      };
    }

    if (save) {
      return {
        id: diff,
        label: formatLettergridShortDifficultyLabel(diff),
        slot,
        status: 'in_progress',
        elapsedMs: save.elapsedMs,
        filledCells: save.filledCells,
      };
    }

    return {
      id: diff,
      label: formatLettergridShortDifficultyLabel(diff),
      slot,
      status: 'not_started',
    };
  });

  return {
    gamesStarted: stats.gamesStarted,
    gamesWon: stats.gamesCompleted,
    winRatePercent,
    currentDailyStreak: stats.currentDailyStreak,
    bestDailyStreak: stats.bestDailyStreak,
    bestTimes: LETTERGRID_DIFFICULTIES.map((diff) => ({
      id: diff,
      label: formatLettergridShortDifficultyLabel(diff),
      bestTimeMs: null,
      gamesWon: stats.byDifficulty[diff].gamesCompleted,
    })),
    dailyDate: todayDate,
    dailyTiers,
  };
}
