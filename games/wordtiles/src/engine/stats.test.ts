import type { PuzzleRecordLogEntry } from '@hearthside/game-core';
import { describe, expect, it } from 'vitest';
import {
  createEmptyWordtilesStats,
  recomputeWordtilesStatsFromRecords,
  recordWordtilesGameStarted,
  recordWordtilesGameWon,
  summarizeWordtilesPlayerProgress,
} from './stats';

describe('Wordtiles stats & lossless record recomputation', () => {
  it('tracks started, won, guess distribution, and daily streaks locally', () => {
    let stats = createEmptyWordtilesStats();
    stats = recordWordtilesGameStarted(stats, '5-letter');
    const won = recordWordtilesGameWon(stats, {
      mode: '5-letter',
      playType: 'daily',
      dailyDate: '2026-12-13',
      guessCount: 3,
      elapsedMs: 42_000,
      todayDate: '2026-12-13',
    });

    expect(won.isNewPersonalBest).toBe(true);
    expect(won.stats.gamesStarted).toBe(1);
    expect(won.stats.gamesWon).toBe(1);
    expect(won.stats.byMode['5-letter'].guessDistribution).toEqual([0, 0, 1, 0, 0, 0]);
    expect(won.stats.currentDailyStreak).toBe(1);
    expect(won.stats.bestDailyStreak).toBe(1);
  });

  it('recomputes guess distribution and daily streaks deterministically from PuzzleRecordLogEntry[]', () => {
    const records: PuzzleRecordLogEntry[] = [
      {
        profileId: 'p1',
        gameId: 'wordtiles',
        puzzleId: 'wt-1',
        difficulty: '4-letter',
        mode: 'daily',
        dailyDate: '2026-12-12',
        status: 'completed',
        elapsedMs: 25_000,
        hintsUsed: 2,
        startedAt: '2026-12-12T10:00:00Z',
        completedAt: '2026-12-12T10:00:25Z',
        updatedAt: '2026-12-12T10:00:25Z',
      },
      {
        profileId: 'p1',
        gameId: 'wordtiles',
        puzzleId: 'wt-2',
        difficulty: '5-letter',
        mode: 'daily',
        dailyDate: '2026-12-13',
        status: 'completed',
        elapsedMs: 48_000,
        hintsUsed: 4,
        startedAt: '2026-12-13T09:00:00Z',
        completedAt: '2026-12-13T09:00:48Z',
        updatedAt: '2026-12-13T09:00:48Z',
      },
      {
        profileId: 'p1',
        gameId: 'wordtiles',
        puzzleId: 'wt-3',
        difficulty: '5-letter',
        mode: 'standard',
        status: 'started',
        elapsedMs: 12_000,
        hintsUsed: 0,
        startedAt: '2026-12-13T09:10:00Z',
        updatedAt: '2026-12-13T09:10:12Z',
      },
    ];

    const recomputed = recomputeWordtilesStatsFromRecords(records, undefined, '2026-12-13');
    expect(recomputed.gamesStarted).toBe(3);
    expect(recomputed.gamesWon).toBe(2);
    expect(recomputed.currentDailyStreak).toBe(2);
    expect(recomputed.byMode['4-letter'].guessDistribution).toEqual([0, 1, 0, 0, 0, 0]);
    expect(recomputed.byMode['5-letter'].guessDistribution).toEqual([0, 0, 0, 1, 0, 0]);

    const summary = summarizeWordtilesPlayerProgress(
      recomputed,
      {
        'daily:2026-12-13:6-letter': { elapsedMs: 11_000, filledCells: 2, completed: false },
      },
      '2026-12-13',
    );
    expect(summary.totalCells).toBe(6);
    expect(summary.dailyTiers?.map((t) => `${t.id}:${t.status}`)).toEqual([
      '4-letter:not_started',
      '5-letter:solved',
      '6-letter:in_progress',
      'quordle:not_started',
    ]);
  });

  it('tracks 9-bucket Quordle distribution and recomputes Quordle records cleanly', () => {
    let stats = createEmptyWordtilesStats();
    stats = recordWordtilesGameStarted(stats, 'quordle');
    const won = recordWordtilesGameWon(stats, {
      mode: 'quordle',
      playType: 'daily',
      dailyDate: '2026-12-13',
      guessCount: 7,
      elapsedMs: 92_000,
      todayDate: '2026-12-13',
    });
    expect(won.stats.byMode.quordle.guessDistribution).toEqual([0, 0, 0, 0, 0, 0, 1, 0, 0]);

    const recomputed = recomputeWordtilesStatsFromRecords(
      [
        {
          profileId: 'p1',
          gameId: 'wordtiles',
          puzzleId: 'wt-q-1',
          difficulty: 'quordle',
          mode: 'daily',
          dailyDate: '2026-12-13',
          status: 'completed',
          elapsedMs: 92_000,
          hintsUsed: 7,
          startedAt: '2026-12-13T10:00:00Z',
          completedAt: '2026-12-13T10:01:32Z',
          updatedAt: '2026-12-13T10:01:32Z',
        },
      ],
      undefined,
      '2026-12-13',
    );
    expect(recomputed.byMode.quordle.gamesWon).toBe(1);
    expect(recomputed.byMode.quordle.guessDistribution[6]).toBe(1);
  });
});
