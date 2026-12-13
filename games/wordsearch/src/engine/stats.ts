import {
  mergePuzzleRecordLists,
  type GameDailyTierStatus,
  type GamePlayerSummary,
  type PuzzleRecordLogEntry,
  type SaveSlotSummary,
} from '@hearthside/game-core';
import {
  WORDSEARCH_DIFFICULTIES,
  formatWordsearchShortDifficultyLabel,
  getLocalDateString,
  isValidDateKey,
  isWordsearchDifficulty,
  wordsearchDailySlotKey,
} from './daily';
import type { WordsearchDifficulty } from './types';

export const WORDSEARCH_STATS_SCHEMA_VERSION = 1;

export interface WordsearchDifficultyStats {
  readonly gamesStarted: number;
  readonly gamesWon: number;
  readonly totalTimeMs: number;
  readonly bestTimeMs: number | null;
}

export interface WordsearchProfileStats {
  readonly schemaVersion: number;
  readonly gamesStarted: number;
  readonly gamesWon: number;
  readonly totalPlayMs: number;
  readonly byDifficulty: {
    readonly easy: WordsearchDifficultyStats;
    readonly medium: WordsearchDifficultyStats;
    readonly hard: WordsearchDifficultyStats;
  };
  readonly dailyCompletedDates: readonly string[];
  readonly dailySolvedKeys: Readonly<Record<string, number>>;
  readonly currentDailyStreak: number;
  readonly bestDailyStreak: number;
}

function emptyDifficultyStats(): WordsearchDifficultyStats {
  return {
    gamesStarted: 0,
    gamesWon: 0,
    totalTimeMs: 0,
    bestTimeMs: null,
  };
}

export function createEmptyWordsearchStats(): WordsearchProfileStats {
  return {
    schemaVersion: WORDSEARCH_STATS_SCHEMA_VERSION,
    gamesStarted: 0,
    gamesWon: 0,
    totalPlayMs: 0,
    byDifficulty: {
      easy: emptyDifficultyStats(),
      medium: emptyDifficultyStats(),
      hard: emptyDifficultyStats(),
    },
    dailyCompletedDates: [],
    dailySolvedKeys: {},
    currentDailyStreak: 0,
    bestDailyStreak: 0,
  };
}

function normalizeDifficultyStats(raw: unknown): WordsearchDifficultyStats {
  if (typeof raw !== 'object' || raw === null) {
    return emptyDifficultyStats();
  }
  const r = raw as Record<string, unknown>;
  return {
    gamesStarted:
      typeof r.gamesStarted === 'number' && Number.isFinite(r.gamesStarted) && r.gamesStarted >= 0
        ? Math.floor(r.gamesStarted)
        : 0,
    gamesWon:
      typeof r.gamesWon === 'number' && Number.isFinite(r.gamesWon) && r.gamesWon >= 0
        ? Math.floor(r.gamesWon)
        : 0,
    totalTimeMs:
      typeof r.totalTimeMs === 'number' && Number.isFinite(r.totalTimeMs) && r.totalTimeMs >= 0
        ? r.totalTimeMs
        : 0,
    bestTimeMs:
      typeof r.bestTimeMs === 'number' && Number.isFinite(r.bestTimeMs) && r.bestTimeMs >= 0
        ? r.bestTimeMs
        : null,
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

export function normalizeWordsearchStats(
  raw: unknown,
  todayDate = getLocalDateString(),
): WordsearchProfileStats {
  if (typeof raw !== 'object' || raw === null) {
    return createEmptyWordsearchStats();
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
            (val): val is string => typeof val === 'string' && isValidDateKey(val),
          ),
        ),
      ).sort()
    : [];

  const dailySolvedKeys: Record<string, number> = {};
  if (typeof r.dailySolvedKeys === 'object' && r.dailySolvedKeys !== null) {
    for (const [k, v] of Object.entries(r.dailySolvedKeys)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        dailySolvedKeys[k] = v;
      }
    }
  }

  const streaks = computeDailyStreaks(dailyCompletedDates, todayDate);

  return {
    schemaVersion: WORDSEARCH_STATS_SCHEMA_VERSION,
    gamesStarted:
      typeof r.gamesStarted === 'number' && Number.isFinite(r.gamesStarted) && r.gamesStarted >= 0
        ? Math.floor(r.gamesStarted)
        : 0,
    gamesWon:
      typeof r.gamesWon === 'number' && Number.isFinite(r.gamesWon) && r.gamesWon >= 0
        ? Math.floor(r.gamesWon)
        : 0,
    totalPlayMs:
      typeof r.totalPlayMs === 'number' && Number.isFinite(r.totalPlayMs) && r.totalPlayMs >= 0
        ? r.totalPlayMs
        : 0,
    byDifficulty: {
      easy: normalizeDifficultyStats(byDiffRaw.easy),
      medium: normalizeDifficultyStats(byDiffRaw.medium),
      hard: normalizeDifficultyStats(byDiffRaw.hard),
    },
    dailyCompletedDates,
    dailySolvedKeys,
    currentDailyStreak: streaks.current,
    bestDailyStreak: Math.max(
      streaks.best,
      typeof r.bestDailyStreak === 'number' && Number.isFinite(r.bestDailyStreak)
        ? Math.floor(r.bestDailyStreak)
        : 0,
    ),
  };
}

export function recordWordsearchGameStarted(
  stats: WordsearchProfileStats,
  difficulty: WordsearchDifficulty,
): WordsearchProfileStats {
  const prevDiff = stats.byDifficulty[difficulty];
  return {
    ...stats,
    gamesStarted: stats.gamesStarted + 1,
    byDifficulty: {
      ...stats.byDifficulty,
      [difficulty]: {
        ...prevDiff,
        gamesStarted: prevDiff.gamesStarted + 1,
      },
    },
  };
}

export interface RecordWordsearchWinInput {
  readonly difficulty: WordsearchDifficulty;
  readonly elapsedMs: number;
  readonly isDaily: boolean;
  readonly dailyDate?: string;
}

export function recordWordsearchGameWon(
  stats: WordsearchProfileStats,
  input: RecordWordsearchWinInput,
  todayDate = getLocalDateString(),
): { readonly stats: WordsearchProfileStats; readonly isNewPersonalBest: boolean } {
  const safeElapsedMs = Math.max(0, input.elapsedMs);
  const prevDiff = stats.byDifficulty[input.difficulty];
  const isNewPersonalBest =
    prevDiff.bestTimeMs === null || safeElapsedMs < prevDiff.bestTimeMs;

  const nextBestTimeMs = isNewPersonalBest ? safeElapsedMs : prevDiff.bestTimeMs;

  let nextDailyCompletedDates = stats.dailyCompletedDates;
  let nextDailySolvedKeys = stats.dailySolvedKeys;
  if (input.isDaily && input.dailyDate && isValidDateKey(input.dailyDate)) {
    if (!nextDailyCompletedDates.includes(input.dailyDate)) {
      nextDailyCompletedDates = [...nextDailyCompletedDates, input.dailyDate].sort();
    }
    const key = `${input.dailyDate}:${input.difficulty}`;
    const existing = nextDailySolvedKeys[key];
    if (existing === undefined || safeElapsedMs < existing) {
      nextDailySolvedKeys = {
        ...nextDailySolvedKeys,
        [key]: safeElapsedMs,
      };
    }
  }

  const streaks = computeDailyStreaks(nextDailyCompletedDates, todayDate);

  return {
    isNewPersonalBest,
    stats: {
      ...stats,
      gamesWon: stats.gamesWon + 1,
      totalPlayMs: stats.totalPlayMs + safeElapsedMs,
      byDifficulty: {
        ...stats.byDifficulty,
        [input.difficulty]: {
          ...prevDiff,
          gamesWon: prevDiff.gamesWon + 1,
          totalTimeMs: prevDiff.totalTimeMs + safeElapsedMs,
          bestTimeMs: nextBestTimeMs,
        },
      },
      dailyCompletedDates: nextDailyCompletedDates,
      dailySolvedKeys: nextDailySolvedKeys,
      currentDailyStreak: streaks.current,
      bestDailyStreak: Math.max(stats.bestDailyStreak, streaks.best),
    },
  };
}

export function recomputeWordsearchStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  legacyBaseline?: WordsearchProfileStats,
  todayDate = getLocalDateString(),
): WordsearchProfileStats {
  const deduped = mergePuzzleRecordLists(
    [],
    records.filter((r) => r.gameId === 'wordsearch'),
  );

  const byDiff: Record<WordsearchDifficulty, WordsearchDifficultyStats> = {
    easy: emptyDifficultyStats(),
    medium: emptyDifficultyStats(),
    hard: emptyDifficultyStats(),
  };

  let gamesStarted = 0;
  let gamesWon = 0;
  let totalPlayMs = 0;
  const dailyDateSet = new Set<string>();
  const dailySolvedKeys: Record<string, number> = {};

  for (const rec of deduped) {
    if (!isWordsearchDifficulty(rec.difficulty)) {
      continue;
    }
    const diff = rec.difficulty;
    gamesStarted += 1;
    const prev = byDiff[diff];
    let diffWon = prev.gamesWon;
    let diffTotalMs = prev.totalTimeMs;
    let diffBestMs = prev.bestTimeMs;

    if (rec.status === 'completed') {
      const elapsed = Math.max(0, rec.elapsedMs);
      gamesWon += 1;
      totalPlayMs += elapsed;
      diffWon += 1;
      diffTotalMs += elapsed;
      diffBestMs = diffBestMs === null || elapsed < diffBestMs ? elapsed : diffBestMs;

      if (rec.mode === 'daily' && rec.dailyDate && isValidDateKey(rec.dailyDate)) {
        dailyDateSet.add(rec.dailyDate);
        const key = `${rec.dailyDate}:${diff}`;
        const existing = dailySolvedKeys[key];
        if (existing === undefined || elapsed < existing) {
          dailySolvedKeys[key] = elapsed;
        }
      }
    }

    byDiff[diff] = {
      gamesStarted: prev.gamesStarted + 1,
      gamesWon: diffWon,
      totalTimeMs: diffTotalMs,
      bestTimeMs: diffBestMs,
    };
  }

  if (legacyBaseline) {
    for (const diff of WORDSEARCH_DIFFICULTIES) {
      const base = legacyBaseline.byDifficulty[diff];
      const cur = byDiff[diff];
      byDiff[diff] = {
        gamesStarted: Math.max(cur.gamesStarted, base.gamesStarted),
        gamesWon: Math.max(cur.gamesWon, base.gamesWon),
        totalTimeMs: Math.max(cur.totalTimeMs, base.totalTimeMs),
        bestTimeMs:
          cur.bestTimeMs === null
            ? base.bestTimeMs
            : base.bestTimeMs === null
              ? cur.bestTimeMs
              : Math.min(cur.bestTimeMs, base.bestTimeMs),
      };
    }
    gamesStarted = Math.max(gamesStarted, legacyBaseline.gamesStarted);
    gamesWon = Math.max(gamesWon, legacyBaseline.gamesWon);
    totalPlayMs = Math.max(totalPlayMs, legacyBaseline.totalPlayMs);
    for (const d of legacyBaseline.dailyCompletedDates) {
      if (isValidDateKey(d)) {
        dailyDateSet.add(d);
      }
    }
    for (const [k, v] of Object.entries(legacyBaseline.dailySolvedKeys)) {
      const cur = dailySolvedKeys[k];
      if (cur === undefined || v < cur) {
        dailySolvedKeys[k] = v;
      }
    }
  }

  const dailyCompletedDates = Array.from(dailyDateSet).sort();
  const streaks = computeDailyStreaks(dailyCompletedDates, todayDate);

  return {
    schemaVersion: WORDSEARCH_STATS_SCHEMA_VERSION,
    gamesStarted,
    gamesWon,
    totalPlayMs,
    byDifficulty: byDiff,
    dailyCompletedDates,
    dailySolvedKeys,
    currentDailyStreak: streaks.current,
    bestDailyStreak: Math.max(streaks.best, legacyBaseline?.bestDailyStreak ?? 0),
  };
}

export function summarizeWordsearchPlayerProgress(
  rawStats: unknown,
  savedSlots: Readonly<Record<string, SaveSlotSummary>>,
  todayDate = getLocalDateString(),
): GamePlayerSummary {
  const stats = normalizeWordsearchStats(rawStats, todayDate);
  const dailyTiers: GameDailyTierStatus[] = WORDSEARCH_DIFFICULTIES.map((difficulty) => {
    const slot = wordsearchDailySlotKey(todayDate, difficulty);
    const save = savedSlots[slot];
    const statsSolvedMs = stats.dailySolvedKeys[`${todayDate}:${difficulty}`];

    let status: GameDailyTierStatus['status'] = 'not_started';
    let elapsedMs: number | undefined;

    if (save?.completed) {
      status = 'solved';
      elapsedMs = save.elapsedMs;
    } else if (statsSolvedMs !== undefined) {
      status = 'solved';
      elapsedMs = statsSolvedMs;
    } else if (save) {
      status = 'in_progress';
      elapsedMs = save.elapsedMs;
    }

    return {
      id: difficulty,
      label: formatWordsearchShortDifficultyLabel(difficulty),
      slot,
      status,
      ...(elapsedMs !== undefined ? { elapsedMs } : {}),
    };
  });

  const winRatePercent =
    stats.gamesStarted > 0 ? Math.round((stats.gamesWon / stats.gamesStarted) * 100) : 0;

  return {
    gamesStarted: stats.gamesStarted,
    gamesWon: stats.gamesWon,
    winRatePercent,
    currentDailyStreak: stats.currentDailyStreak,
    bestDailyStreak: stats.bestDailyStreak,
    bestTimes: WORDSEARCH_DIFFICULTIES.map((difficulty) => ({
      id: difficulty,
      label: formatWordsearchShortDifficultyLabel(difficulty),
      bestTimeMs: stats.byDifficulty[difficulty].bestTimeMs,
      gamesWon: stats.byDifficulty[difficulty].gamesWon,
    })),
    dailyDate: todayDate,
    dailyTiers,
  };
}
