import { describe, expect, it } from 'vitest';
import {
  formatSolitaireSlotLabel,
  normalizeSolitaireStats,
  parseSolitaireLaunchMode,
  summarizeSolitairePlayerProgress,
} from './metadata';

describe('solitaire metadata', () => {
  it('parses solo and daily launch modes cleanly', () => {
    expect(parseSolitaireLaunchMode('solo')).toEqual({ mode: 'solo', slot: 'solo' });
    expect(parseSolitaireLaunchMode('daily:2026-12-28')).toEqual({
      mode: 'daily',
      slot: 'daily:2026-12-28',
      dailyDate: '2026-12-28',
    });
    expect(formatSolitaireSlotLabel('daily:2026-12-28')).toBe('Daily Deal (2026-12-28)');
    expect(formatSolitaireSlotLabel('solo')).toBe('Free Play');
  });

  it('summarizes daily completion and streak', () => {
    const stats = normalizeSolitaireStats({
      wins: 3,
      dailyStreak: 2,
      solvedDailyDates: ['2026-12-28'],
    });
    const summary = summarizeSolitairePlayerProgress(stats, {}, '2026-12-28');
    expect(summary.currentDailyStreak).toBe(2);
    expect(summary.dailyTiers?.[0]?.status).toBe('solved');
  });
});
