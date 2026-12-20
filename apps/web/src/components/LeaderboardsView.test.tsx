import type { DailySummaryResponse, LeaderboardEntry } from '@hearthside/game-core';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LeaderboardsView } from './LeaderboardsView';

const getDailyLeaderboardMock = vi.fn();
const getPuzzleLeaderboardMock = vi.fn();
const getDailySummaryMock = vi.fn();

vi.mock('../api/client', () => ({
  isNavigatorOnline: () => true,
  getDailyLeaderboard: (...args: unknown[]) => getDailyLeaderboardMock(...args),
  getPuzzleLeaderboard: (...args: unknown[]) => getPuzzleLeaderboardMock(...args),
  getDailySummary: (...args: unknown[]) => getDailySummaryMock(...args),
}));

const ENTRIES: readonly LeaderboardEntry[] = [
  {
    rank: 1,
    userId: 'u-child',
    nickname: 'Maya',
    avatarSource: 'preset',
    presetAvatarId: 'owl',
    accent: 'teal',
    isChild: true,
    elapsedMs: 42_000,
    hintsUsed: 0,
    completedAt: '2026-12-20T12:00:00Z',
  },
  {
    rank: 2,
    userId: 'u-adult',
    nickname: 'Alex',
    avatarSource: 'google',
    presetAvatarId: 'fox',
    avatarUrl: '/api/v1/users/u-adult/avatar',
    accent: 'terracotta',
    isChild: false,
    elapsedMs: 55_000,
    hintsUsed: 1,
    completedAt: '2026-12-20T12:05:00Z',
  },
];

const SUMMARY: DailySummaryResponse = {
  gameId: 'sudoku',
  date: '2026-12-20',
  users: [
    {
      userId: 'u-child',
      nickname: 'Maya',
      avatarSource: 'preset',
      presetAvatarId: 'owl',
      accent: 'teal',
      isChild: true,
      easy: { solved: true, elapsedMs: 42_000, hintsUsed: 0 },
      medium: { solved: false },
      hard: { solved: false },
    },
  ],
};

describe('LeaderboardsView', () => {
  beforeEach(() => {
    getDailyLeaderboardMock.mockReset().mockResolvedValue({
      status: 'ok',
      data: {
        gameId: 'sudoku',
        date: '2026-12-20',
        difficulty: 'easy',
        noHintsOnly: false,
        entries: ENTRIES,
      },
    });
    getPuzzleLeaderboardMock.mockReset();
    getDailySummaryMock.mockReset().mockResolvedValue({ status: 'ok', data: SUMMARY });
  });

  it('renders a single unified Family Leaderboard without Household or Friends scope tabs', async () => {
    render(
      <LeaderboardsView
        signedIn
        activeRemoteProfileId="u-adult"
        initialTarget={{ kind: 'daily', gameId: 'sudoku', date: '2026-12-20', difficulty: 'easy' }}
        todayDateYYYYMMDD="2026-12-20"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Family Leaderboard')).toBeInTheDocument();
      expect(screen.getByText('#1')).toBeInTheDocument();
      expect(screen.getAllByText('00:42').length).toBeGreaterThanOrEqual(1);
    });

    expect(screen.queryByRole('tab', { name: 'Household' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Friends' })).not.toBeInTheDocument();
  });
});
