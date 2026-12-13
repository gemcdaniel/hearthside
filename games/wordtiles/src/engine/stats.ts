import {
  mergePuzzleRecordLists,
  type GameDailyTierStatus,
  type GamePlayerSummary,
  type PuzzleRecordLogEntry,
  type SaveSlotSummary,
} from '@hearthside/game-core';
import {
  WORDTILES_MAX_GUESSES,
  WORDTILES_MODES,
  formatWordtilesModeLabel,
  getLocalDateString,
  isValidDateKey,
  isWordtilesMode,
  maxGuessesForMode,
  wordtilesDailySlotKey,
} from './daily';
import type { WordtilesMode, WordtilesPlayType } from './types';

export const WORDTILES_STATS_SCHEMA_VERSION = 1;

export interface WordtilesModeStats {
  readonly gamesStarted: number;
  readonly gamesWon: number;
  readonly totalTimeMs: number;
  readonly bestTimeMs: number | null;
  /** Counts of wins in 1..6 guesses (or 1..9 for Quordle). */
  readonly guessDistribution: readonly number[];
}

export interface WordtilesProfileStats {
  readonly schemaVersion: number;
  readonly gamesStarted: number;
  readonly gamesWon: number;
  readonly totalPlayMs: number;
  readonly byMode: {
    readonly '4-letter': WordtilesModeStats;
    readonly '5-letter': WordtilesModeStats;
    readonly '6-letter': WordtilesModeStats;
    readonly quordle: WordtilesModeStats;
  };
  readonly dailyCompletedDates: readonly string[];
  /** Maps `${YYYY-MM-DD}:${mode}` -> best solve elapsedMs for that daily entry. */
  readonly dailySolvedKeys: Readonly<Record<string, number>>;
  readonly currentDailyStreak: number;
  readonly bestDailyStreak: number;
}

function emptyModeStats(bucketCount = WORDTILES_MAX_GUESSES): WordtilesModeStats {
  return {
    gamesStarted: 0,
    gamesWon: 0,
    totalTimeMs: 0,
    bestTimeMs: null,
    guessDistribution: Array.from({ length: bucketCount }, () => 0),
  };
}

export function createEmptyWordtilesStats(): WordtilesProfileStats {
  return {
    schemaVersion: WORDTILES_STATS_SCHEMA_VERSION,
    gamesStarted: 0,
    gamesWon: 0,
    totalPlayMs: 0,
    byMode: {
      '4-letter': emptyModeStats(maxGuessesForMode('4-letter')),
      '5-letter': emptyModeStats(maxGuessesForMode('5-letter')),
      '6-letter': emptyModeStats(maxGuessesForMode('6-letter')),
      quordle: emptyModeStats(maxGuessesForMode('quordle')),
    },
    dailyCompletedDates: [],
    dailySolvedKeys: {},
    currentDailyStreak: 0,
    bestDailyStreak: 0,
  };
}

function normalizeDistribution(raw: unknown, bucketCount: number): readonly number[] {
  const vals = Array.from({ length: bucketCount }, () => 0);
  if (!Array.isArray(raw)) {
    return vals;
  }
  for (let i = 0; i < bucketCount; i += 1) {
    const v = raw[i];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      vals[i] = Math.floor(v);
    }
  }
  return vals;
}

function normalizeModeStats(raw: unknown, bucketCount: number): WordtilesModeStats {
  if (typeof raw !== 'object' || raw === null) {
    return emptyModeStats(bucketCount);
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
    guessDistribution: normalizeDistribution(r.guessDistribution, bucketCount),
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

export function normalizeWordtilesStats(
  raw: unknown,
  todayDate = getLocalDateString(),
): WordtilesProfileStats {
  if (typeof raw !== 'object' || raw === null) {
    return createEmptyWordtilesStats();
  }
  const r = raw as Record<string, unknown>;
  const byModeRaw =
    typeof r.byMode === 'object' && r.byMode !== null
      ? (r.byMode as Record<string, unknown>)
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
        dailySolvedKeys[k] = v;
      }
    }
  }

  const streaks = computeDailyStreaks(dailyCompletedDates, todayDate);

  return {
    schemaVersion: WORDTILES_STATS_SCHEMA_VERSION,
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
    byMode: {
      '4-letter': normalizeModeStats(byModeRaw['4-letter'], maxGuessesForMode('4-letter')),
      '5-letter': normalizeModeStats(byModeRaw['5-letter'], maxGuessesForMode('5-letter')),
      '6-letter': normalizeModeStats(byModeRaw['6-letter'], maxGuessesForMode('6-letter')),
      quordle: normalizeModeStats(byModeRaw.quordle, maxGuessesForMode('quordle')),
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

export function recordWordtilesGameStarted(
  stats: WordtilesProfileStats,
  mode: WordtilesMode,
): WordtilesProfileStats {
  const prevMode = stats.byMode[mode];
  return {
    ...stats,
    gamesStarted: stats.gamesStarted + 1,
    byMode: {
      ...stats.byMode,
      [mode]: {
        ...prevMode,
        gamesStarted: prevMode.gamesStarted + 1,
      },
    },
  };
}

export interface RecordWordtilesWinInput {
  readonly mode: WordtilesMode;
  readonly playType: WordtilesPlayType;
  readonly dailyDate?: string;
  readonly guessCount: number;
  readonly elapsedMs: number;
  readonly todayDate?: string;
}

export function recordWordtilesGameWon(
  stats: WordtilesProfileStats,
  input: RecordWordtilesWinInput,
): { readonly stats: WordtilesProfileStats; readonly isNewPersonalBest: boolean } {
  const safeElapsed = Math.max(0, Math.floor(input.elapsedMs));
  const modeMax = maxGuessesForMode(input.mode);
  const clampedGuesses = Math.max(1, Math.min(modeMax, Math.floor(input.guessCount)));
  const prevMode = stats.byMode[input.mode];
  const isNewPersonalBest = prevMode.bestTimeMs === null || safeElapsed < prevMode.bestTimeMs;
  const nextBestTimeMs = isNewPersonalBest ? safeElapsed : prevMode.bestTimeMs;

  const dist = normalizeDistribution(prevMode.guessDistribution, modeMax).slice();
  dist[clampedGuesses - 1] = (dist[clampedGuesses - 1] ?? 0) + 1;

  let nextDates = stats.dailyCompletedDates;
  let nextSolvedKeys = stats.dailySolvedKeys;
  if (input.playType === 'daily' && input.dailyDate && isValidDateKey(input.dailyDate)) {
    if (!nextDates.includes(input.dailyDate)) {
      nextDates = [...nextDates, input.dailyDate].sort();
    }
    const key = `${input.dailyDate}:${input.mode}`;
    const prevBest = nextSolvedKeys[key];
    nextSolvedKeys = {
      ...nextSolvedKeys,
      [key]: prevBest !== undefined ? Math.min(prevBest, safeElapsed) : safeElapsed,
    };
  }

  const streaks = computeDailyStreaks(nextDates, input.todayDate ?? getLocalDateString());

  return {
    isNewPersonalBest,
    stats: {
      ...stats,
      gamesWon: stats.gamesWon + 1,
      totalPlayMs: stats.totalPlayMs + safeElapsed,
      byMode: {
        ...stats.byMode,
        [input.mode]: {
          gamesStarted: Math.max(prevMode.gamesStarted, prevMode.gamesWon + 1),
          gamesWon: prevMode.gamesWon + 1,
          totalTimeMs: prevMode.totalTimeMs + safeElapsed,
          bestTimeMs: nextBestTimeMs,
          guessDistribution: dist,
        },
      },
      dailyCompletedDates: nextDates,
      dailySolvedKeys: nextSolvedKeys,
      currentDailyStreak: streaks.current,
      bestDailyStreak: Math.max(stats.bestDailyStreak, streaks.best),
    },
  };
}

/**
 * Losslessly recomputes Wordtiles profile stats from deduplicated immutable puzzle records (D31).
 * For Wordtiles wins (`status: 'completed'`), `entry.hintsUsed` encodes the winning guess count (`1..6`)
 * so guess distribution and fewest-guesses tiebreakers stay preserved across devices.
 */
export function recomputeWordtilesStatsFromRecords(
  records: readonly PuzzleRecordLogEntry[],
  legacyBaseline?: WordtilesProfileStats,
  todayDate = getLocalDateString(),
): WordtilesProfileStats {
  const deduped = mergePuzzleRecordLists(records, []).filter(
    (entry): entry is PuzzleRecordLogEntry & { readonly difficulty: WordtilesMode } =>
      entry.gameId === 'wordtiles' && isWordtilesMode(entry.difficulty),
  );

  const buckets: Record<
    WordtilesMode,
    {
      started: number;
      won: number;
      totalTimeMs: number;
      bestTimeMs: number | null;
      dist: number[];
    }
  > = {
    '4-letter': {
      started: 0,
      won: 0,
      totalTimeMs: 0,
      bestTimeMs: null,
      dist: Array.from({ length: maxGuessesForMode('4-letter') }, () => 0),
    },
    '5-letter': {
      started: 0,
      won: 0,
      totalTimeMs: 0,
      bestTimeMs: null,
      dist: Array.from({ length: maxGuessesForMode('5-letter') }, () => 0),
    },
    '6-letter': {
      started: 0,
      won: 0,
      totalTimeMs: 0,
      bestTimeMs: null,
      dist: Array.from({ length: maxGuessesForMode('6-letter') }, () => 0),
    },
    quordle: {
      started: 0,
      won: 0,
      totalTimeMs: 0,
      bestTimeMs: null,
      dist: Array.from({ length: maxGuessesForMode('quordle') }, () => 0),
    },
  };

  let totalPlayMs = 0;
  const dailyDateSet = new Set<string>(legacyBaseline?.dailyCompletedDates ?? []);
  const dailySolvedKeys: Record<string, number> = {
    ...(legacyBaseline?.dailySolvedKeys ?? {}),
  };

  for (const entry of deduped) {
    const bucket = buckets[entry.difficulty];
    bucket.started += 1;

    if (entry.status === 'completed') {
      const safeElapsed = Math.max(0, Math.floor(entry.elapsedMs));
      bucket.won += 1;
      bucket.totalTimeMs += safeElapsed;
      bucket.bestTimeMs =
        bucket.bestTimeMs === null ? safeElapsed : Math.min(bucket.bestTimeMs, safeElapsed);
      totalPlayMs += safeElapsed;

      const modeMax = maxGuessesForMode(entry.difficulty);
      if (entry.hintsUsed >= 1 && entry.hintsUsed <= modeMax) {
        const idx = Math.floor(entry.hintsUsed) - 1;
        bucket.dist[idx] = (bucket.dist[idx] ?? 0) + 1;
      }

      if (entry.mode === 'daily' && entry.dailyDate && isValidDateKey(entry.dailyDate)) {
        dailyDateSet.add(entry.dailyDate);
        const dailyKey = `${entry.dailyDate}:${entry.difficulty}`;
        const prevBest = dailySolvedKeys[dailyKey];
        dailySolvedKeys[dailyKey] =
          prevBest !== undefined ? Math.min(prevBest, safeElapsed) : safeElapsed;
      }
    }
  }

  const finalizeMode = (mode: WordtilesMode): WordtilesModeStats => {
    const recBucket = buckets[mode];
    const baseBucket = legacyBaseline?.byMode[mode];
    const useLegacy = baseBucket !== undefined && baseBucket.gamesWon > recBucket.won;

    const gamesWon = useLegacy ? baseBucket.gamesWon : recBucket.won;
    const totalTimeMs = useLegacy ? baseBucket.totalTimeMs : recBucket.totalTimeMs;
    const bestTimeMs = useLegacy
      ? baseBucket.bestTimeMs === null
        ? recBucket.bestTimeMs
        : recBucket.bestTimeMs === null
          ? baseBucket.bestTimeMs
          : Math.min(baseBucket.bestTimeMs, recBucket.bestTimeMs)
      : recBucket.bestTimeMs;
    const gamesStarted = Math.max(
      recBucket.started,
      gamesWon,
      baseBucket?.gamesStarted ?? 0,
    );

    return {
      gamesStarted,
      gamesWon,
      totalTimeMs,
      bestTimeMs,
      guessDistribution: useLegacy ? baseBucket.guessDistribution : recBucket.dist,
    };
  };

  const m4 = finalizeMode('4-letter');
  const m5 = finalizeMode('5-letter');
  const m6 = finalizeMode('6-letter');
  const mq = finalizeMode('quordle');

  const dailyCompletedDates = Array.from(dailyDateSet).filter(isValidDateKey).sort();
  const streaks = computeDailyStreaks(dailyCompletedDates, todayDate);

  const gamesStarted = Math.max(
    m4.gamesStarted + m5.gamesStarted + m6.gamesStarted + mq.gamesStarted,
    legacyBaseline?.gamesStarted ?? 0,
  );
  const gamesWon = m4.gamesWon + m5.gamesWon + m6.gamesWon + mq.gamesWon;

  return {
    schemaVersion: WORDTILES_STATS_SCHEMA_VERSION,
    gamesStarted,
    gamesWon,
    totalPlayMs: Math.max(
      totalPlayMs,
      m4.totalTimeMs + m5.totalTimeMs + m6.totalTimeMs + mq.totalTimeMs,
    ),
    byMode: {
      '4-letter': m4,
      '5-letter': m5,
      '6-letter': m6,
      quordle: mq,
    },
    dailyCompletedDates,
    dailySolvedKeys,
    currentDailyStreak: streaks.current,
    bestDailyStreak: Math.max(streaks.best, legacyBaseline?.bestDailyStreak ?? 0),
  };
}

export function summarizeWordtilesPlayerProgress(
  rawStats: unknown,
  savedSlots: Readonly<Record<string, SaveSlotSummary>>,
  todayDate = getLocalDateString(),
): GamePlayerSummary {
  const stats = normalizeWordtilesStats(rawStats, todayDate);
  const winRatePercent =
    stats.gamesStarted <= 0
      ? 0
      : Math.min(100, Math.round((stats.gamesWon / stats.gamesStarted) * 100));

  const dailyTiers: GameDailyTierStatus[] = WORDTILES_MODES.map((mode) => {
    const slot = wordtilesDailySlotKey(todayDate, mode);
    const save = savedSlots[slot];
    const solvedKey = `${todayDate}:${mode}`;
    const solvedMs = stats.dailySolvedKeys[solvedKey];

    if (save?.completed || solvedMs !== undefined) {
      return {
        id: mode,
        label: formatWordtilesModeLabel(mode),
        slot,
        status: 'solved',
        elapsedMs: save?.elapsedMs ?? solvedMs,
        filledCells: save?.filledCells,
      };
    }

    if (save) {
      return {
        id: mode,
        label: formatWordtilesModeLabel(mode),
        slot,
        status: 'in_progress',
        elapsedMs: save.elapsedMs,
        filledCells: save.filledCells,
      };
    }

    return {
      id: mode,
      label: formatWordtilesModeLabel(mode),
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
    bestTimes: WORDTILES_MODES.map((mode) => ({
      id: mode,
      label: formatWordtilesModeLabel(mode),
      bestTimeMs: stats.byMode[mode].bestTimeMs,
      gamesWon: stats.byMode[mode].gamesWon,
    })),
    dailyDate: todayDate,
    dailyTiers,
    totalCells: WORDTILES_MAX_GUESSES,
  };
}
