import type { PuzzleRecordLogEntry } from '@hearthside/game-core';
import { describe, expect, it } from 'vitest';
import {
  recomputeWordsearchStatsFromRecords,
  summarizeWordsearchPlayerProgress,
} from './stats';

describe('Word Search stats & daily streaks', () => {
  it('recomputes best times, win counts, and daily streaks deterministically from records', () => {
    const records: PuzzleRecordLogEntry[] = [
      {
        profileId: 'p1',
        gameId: 'wordsearch',
        puzzleId: 'daily-2026-12-12-easy',
        difficulty: 'easy',
        mode: 'daily',
        dailyDate: '2026-12-12',
        status: 'completed',
        elapsedMs: 42_000,
        hintsUsed: 0,
        startedAt: '2026-12-12T10:00:00Z',
        completedAt: '2026-12-12T10:00:42Z',
        updatedAt: '2026-12-12T10:00:42Z',
      },
      {
        profileId: 'p1',
        gameId: 'wordsearch',
        puzzleId: 'daily-2026-12-13-easy',
        difficulty: 'easy',
        mode: 'daily',
        dailyDate: '2026-12-13',
        status: 'completed',
        elapsedMs: 31_000,
        hintsUsed: 0,
        startedAt: '2026-12-13T10:00:00Z',
        completedAt: '2026-12-13T10:00:31Z',
        updatedAt: '2026-12-13T10:00:31Z',
      },
      {
        profileId: 'p1',
        gameId: 'wordsearch',
        puzzleId: 'practice-med-1',
        difficulty: 'medium',
        mode: 'standard',
        status: 'started',
        elapsedMs: 5_000,
        hintsUsed: 0,
        startedAt: '2026-12-13T11:00:00Z',
        updatedAt: '2026-12-13T11:00:05Z',
      },
    ];

    const stats = recomputeWordsearchStatsFromRecords(records, undefined, '2026-12-13');
    expect(stats.gamesStarted).toBe(3);
    expect(stats.gamesWon).toBe(2);
    expect(stats.byDifficulty.easy.bestTimeMs).toBe(31_000);
    expect(stats.byDifficulty.medium.gamesStarted).toBe(1);
    expect(stats.byDifficulty.medium.gamesWon).toBe(0);
    expect(stats.currentDailyStreak).toBe(2);
    expect(stats.bestDailyStreak).toBe(2);

    const summary = summarizeWordsearchPlayerProgress(stats, {}, '2026-12-13');
    expect(summary.currentDailyStreak).toBe(2);
    expect(summary.dailyTiers?.find((t) => t.id === 'easy')?.status).toBe('solved');
    expect(summary.dailyTiers?.find((t) => t.id === 'medium')?.status).toBe('not_started');
  });
});
