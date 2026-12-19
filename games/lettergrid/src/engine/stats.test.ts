import { describe, expect, it } from 'vitest';
import {
  createEmptyLettergridStats,
  recomputeLettergridStatsFromRecords,
  recordLettergridGameCompleted,
  recordLettergridGameStarted,
  summarizeLettergridPlayerProgress,
} from './stats';

describe('Lettergrid stats and cloud recomputation', () => {
  it('tracks high scores, daily streaks, and recomputes from puzzle records', () => {
    let stats = createEmptyLettergridStats();
    stats = recordLettergridGameStarted(stats, 'easy');
    const win1 = recordLettergridGameCompleted(stats, {
      difficulty: 'easy',
      score: 18,
      wordsFound: 10,
      elapsedMs: 120_000,
      isDaily: true,
      dailyDate: '2026-12-18',
      todayDate: '2026-12-19',
    });
    expect(win1.isNewHighScore).toBe(true);
    expect(win1.stats.currentDailyStreak).toBe(1);

    stats = recordLettergridGameStarted(win1.stats, 'easy');
    const win2 = recordLettergridGameCompleted(stats, {
      difficulty: 'easy',
      score: 26,
      wordsFound: 14,
      elapsedMs: 118_000,
      isDaily: true,
      dailyDate: '2026-12-19',
      todayDate: '2026-12-19',
    });
    expect(win2.isNewHighScore).toBe(true);
    expect(win2.stats.bestScore).toBe(26);
    expect(win2.stats.currentDailyStreak).toBe(2);

    const recomputed = recomputeLettergridStatsFromRecords(
      [
        {
          profileId: 'p1',
          gameId: 'lettergrid',
          puzzleId: 'lg-1',
          difficulty: 'easy',
          mode: 'daily',
          dailyDate: '2026-12-19',
          status: 'completed',
          elapsedMs: 120_000,
          hintsUsed: 32,
          startedAt: '2026-12-19T10:00:00Z',
          completedAt: '2026-12-19T10:02:00Z',
          updatedAt: '2026-12-19T10:02:00Z',
        },
      ],
      win2.stats,
      '2026-12-19',
    );
    expect(recomputed.bestScore).toBe(32);

    const summary = summarizeLettergridPlayerProgress(recomputed, {}, '2026-12-19');
    expect(summary.dailyTiers).toHaveLength(2);
    expect(summary.dailyTiers?.[0]?.status).toBe('solved');
    expect(summary.dailyTiers?.[1]?.status).toBe('not_started');
  });
});
