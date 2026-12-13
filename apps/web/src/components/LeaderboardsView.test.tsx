import type { DailyLeaderboardResponse, HouseholdDailySummary } from '@hearthside/game-core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FamilyDailyCard } from './FamilyDailyCard';
import { LeaderboardsView } from './LeaderboardsView';

const HOUSEHOLD_DAILY_RESPONSE: DailyLeaderboardResponse = {
  scope: 'household',
  noHintsOnly: false,
  gameId: 'sudoku',
  date: '2026-11-28',
  difficulty: 'easy',
  entries: [
    {
      rank: 1,
      profileId: 'remote-p1',
      profileName: 'Alex',
      avatarId: 'hearth',
      accentColor: 'cobalt',
      isChild: false,
      householdName: 'Oakwood',
      isOwnHousehold: true,
      elapsedMs: 65_000,
      hintsUsed: 0,
      completedAt: '2026-11-28T09:00:00.000Z',
    },
    {
      rank: 2,
      profileId: 'remote-child-1',
      profileName: 'Sunny Otter',
      avatarId: 'owl',
      accentColor: 'cobalt',
      isChild: true,
      householdName: 'Oakwood',
      isOwnHousehold: true,
      elapsedMs: 95_000,
      hintsUsed: 2,
      completedAt: '2026-11-28T09:05:00.000Z',
    },
  ],
};

const FRIENDS_NO_HINTS_RESPONSE: DailyLeaderboardResponse = {
  scope: 'friends',
  noHintsOnly: true,
  gameId: 'sudoku',
  date: '2026-11-28',
  difficulty: 'easy',
  entries: [
    {
      rank: 1,
      profileId: 'remote-friend-1',
      profileName: 'Clever Owl',
      avatarId: 'owl',
      accentColor: 'amber',
      isChild: false,
      householdName: 'Birch Lane',
      isOwnHousehold: false,
      elapsedMs: 58_000,
      hintsUsed: 0,
      completedAt: '2026-11-28T08:30:00.000Z',
    },
  ],
};

const FAMILY_SUMMARY: HouseholdDailySummary = {
  gameId: 'sudoku',
  date: '2026-11-28',
  householdName: 'Oakwood',
  profiles: [
    {
      profileId: 'remote-p1',
      profileName: 'Alex',
      avatarId: 'hearth',
      accentColor: 'cobalt',
      isChild: false,
      friendsVisible: true,
      easy: { solved: true, elapsedMs: 65_000, hintsUsed: 0 },
      medium: { solved: false },
      hard: { solved: false },
    },
    {
      profileId: 'remote-child-1',
      profileName: 'Sunny Otter',
      avatarId: 'owl',
      accentColor: 'cobalt',
      isChild: true,
      friendsVisible: false,
      easy: { solved: true, elapsedMs: 95_000, hintsUsed: 2 },
      medium: { solved: false },
      hard: { solved: false },
    },
  ],
};

describe('LeaderboardsView & FamilyDailyCard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('switches Household vs Friends tabs, toggles No-Hint Only, steps dates with Today reset, and handles offline/signed-out states', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/household/daily-summary')) {
        return new Response(JSON.stringify(FAMILY_SUMMARY), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('scope=friends') && url.includes('noHintsOnly=true')) {
        return new Response(JSON.stringify(FRIENDS_NO_HINTS_RESPONSE), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('scope=friends')) {
        return new Response(JSON.stringify({ ...FRIENDS_NO_HINTS_RESPONSE, noHintsOnly: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(HOUSEHOLD_DAILY_RESPONSE), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', { onLine: true });

    const onOpenAccountSettings = vi.fn();
    const { rerender } = render(
      <LeaderboardsView
        signedIn={true}
        activeRemoteProfileId="remote-p1"
        initialTarget={{ kind: 'daily', date: '2026-11-28', difficulty: 'easy' }}
        todayDateYYYYMMDD="2026-11-28"
        onOpenAccountSettings={onOpenAccountSettings}
      />,
    );

    const view = screen.getByRole('region', { name: 'Leaderboards' });
    const standings = within(view).getByRole('region', { name: 'Leaderboard Standings' });
    await within(standings).findByText('Alex');
    expect(within(standings).getByText('Sunny Otter')).toBeInTheDocument();
    expect(within(standings).getByText('Clean')).toBeInTheDocument();
    expect(within(standings).getByText('2 hints')).toBeInTheDocument();
    expect(within(standings).getByText('01:05')).toBeInTheDocument();
    expect(within(view).queryByText(/@/)).not.toBeInTheDocument();

    // Switch to Friends tab and toggle No-Hint Only
    fireEvent.click(within(standings).getByRole('tab', { name: 'Friends' }));
    fireEvent.click(within(standings).getByRole('button', { name: 'No-Hint Only' }));

    await waitFor(() => {
      expect(within(standings).getByText('Clever Owl')).toBeInTheDocument();
      expect(within(standings).getByText('Birch Lane')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('scope=friends&noHintsOnly=true'),
      expect.any(Object),
    );

    // Date navigation -> shows Today reset button when browsing past days
    fireEvent.click(within(standings).getByRole('button', { name: 'Previous Day' }));
    expect(within(standings).getByText('2026-11-27')).toBeInTheDocument();
    fireEvent.click(within(standings).getByRole('button', { name: 'Today' }));
    expect(within(standings).getByText('2026-11-28')).toBeInTheDocument();

    // Offline banner state
    vi.stubGlobal('navigator', { onLine: false });
    rerender(
      <LeaderboardsView
        signedIn={true}
        activeRemoteProfileId="remote-p1"
        initialTarget={{ kind: 'daily', date: '2026-11-28', difficulty: 'hard' }}
        todayDateYYYYMMDD="2026-11-28"
        refreshVersion={1}
        onOpenAccountSettings={onOpenAccountSettings}
      />,
    );
    expect(
      await within(view).findByText(
        'Offline — connect to your home server to load leaderboard standings.',
      ),
    ).toBeInTheDocument();

    // Signed-out state offers Settings jump
    rerender(
      <LeaderboardsView
        signedIn={false}
        initialTarget={{ kind: 'daily', date: '2026-11-28', difficulty: 'easy' }}
        todayDateYYYYMMDD="2026-11-28"
        onOpenAccountSettings={onOpenAccountSettings}
      />,
    );
    expect(
      within(view).getByText(/Sign in to a household account in Settings/i),
    ).toBeInTheDocument();
    fireEvent.click(within(view).getByRole('button', { name: /Open Account & Sync/i }));
    expect(onOpenAccountSettings).toHaveBeenCalledTimes(1);
  });

  it("renders Today's Family Daily pills cleanly, handles offline fallback, and stays hidden when signed out", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(FAMILY_SUMMARY), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', { onLine: true });

    const onOpenLeaderboard = vi.fn();
    const { container, rerender } = render(
      <FamilyDailyCard
        signedIn={true}
        activeRemoteProfileId="remote-p1"
        dateYYYYMMDD="2026-11-28"
        refreshVersion={0}
        onOpenLeaderboard={onOpenLeaderboard}
      />,
    );

    const section = screen.getByRole('region', { name: "Today's Family Daily" });
    await within(section).findByText('Alex');
    expect(within(section).getByText('Sunny Otter')).toBeInTheDocument();
    expect(within(section).getByLabelText('Easy: Solved in 01:05, clean')).toBeInTheDocument();
    expect(within(section).getByLabelText('Easy: Solved in 01:35, 2 hints')).toBeInTheDocument();
    expect(within(section).getAllByLabelText('Med: Not solved')).toHaveLength(2);

    fireEvent.click(within(section).getByRole('button', { name: 'Leaderboards' }));
    expect(onOpenLeaderboard).toHaveBeenCalledWith({
      kind: 'daily',
      date: '2026-11-28',
      difficulty: 'easy',
    });

    // Signed out -> renders nothing at all
    rerender(
      <FamilyDailyCard
        signedIn={false}
        dateYYYYMMDD="2026-11-28"
        refreshVersion={0}
        onOpenLeaderboard={onOpenLeaderboard}
      />,
    );
    expect(container).toBeEmptyDOMElement();

    // Signed in while offline -> calm notice
    vi.stubGlobal('navigator', { onLine: false });
    rerender(
      <FamilyDailyCard
        signedIn={true}
        activeRemoteProfileId="remote-p1"
        dateYYYYMMDD="2026-11-29"
        refreshVersion={1}
        onOpenLeaderboard={onOpenLeaderboard}
      />,
    );
    expect(
      await screen.findByText(/Offline — connect to your home server to refresh/i),
    ).toBeInTheDocument();
  });

  it('switches to Wordtiles tab, displays guesses/max and Hard badge, and filters by Hard Mode Only', async () => {
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/household/daily-summary') && url.includes('gameId=wordtiles')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              gameId: 'wordtiles',
              date: '2026-12-13',
              householdName: 'Cedar Home',
              profiles: [
                {
                  profileId: 'remote-p1',
                  profileName: 'Alex',
                  avatarId: 'hearth',
                  accentColor: 'cobalt',
                  isChild: false,
                  friendsVisible: true,
                  easy: { solved: false },
                  medium: { solved: false },
                  hard: { solved: false },
                  tiers: {
                    '4-letter': { solved: false },
                    '5-letter': {
                      solved: true,
                      elapsedMs: 42_000,
                      guessesUsed: 3,
                      maxGuesses: 6,
                      hardMode: true,
                    },
                    '6-letter': { solved: false },
                    quordle: {
                      solved: true,
                      elapsedMs: 95_000,
                      guessesUsed: 7,
                      maxGuesses: 9,
                      hardMode: false,
                    },
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.includes('/household/daily-summary')) {
        return Promise.resolve(
          new Response(JSON.stringify(FAMILY_SUMMARY), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.includes('gameId=wordtiles') && url.includes('hardModeOnly=true')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              gameId: 'wordtiles',
              date: '2026-12-13',
              difficulty: 'quordle',
              scope: 'household',
              noHintsOnly: false,
              hardModeOnly: true,
              entries: [
                {
                  rank: 1,
                  profileId: 'remote-p1',
                  profileName: 'Alex',
                  avatarId: 'hearth',
                  accentColor: 'cobalt',
                  isChild: false,
                  householdName: 'Cedar Home',
                  isOwnHousehold: true,
                  elapsedMs: 95_000,
                  hintsUsed: 0,
                  guessesUsed: 7,
                  maxGuesses: 9,
                  hardMode: true,
                  completedAt: '2026-12-13T10:00:00Z',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            gameId: 'wordtiles',
            date: '2026-12-13',
            difficulty: '5-letter',
            scope: 'household',
            noHintsOnly: false,
            entries: [
              {
                rank: 1,
                profileId: 'remote-p1',
                profileName: 'Alex',
                avatarId: 'hearth',
                accentColor: 'cobalt',
                isChild: false,
                householdName: 'Cedar Home',
                isOwnHousehold: true,
                elapsedMs: 42_000,
                hintsUsed: 0,
                guessesUsed: 3,
                maxGuesses: 6,
                hardMode: true,
                completedAt: '2026-12-13T10:00:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', { onLine: true });

    render(
      <LeaderboardsView
        signedIn={true}
        activeRemoteProfileId="remote-p1"
        initialTarget={{ kind: 'daily', gameId: 'sudoku', date: '2026-12-13', difficulty: 'easy' }}
        todayDateYYYYMMDD="2026-12-13"
      />,
    );

    const view = screen.getByRole('region', { name: 'Leaderboards' });
    fireEvent.click(within(view).getByRole('tab', { name: 'Wordtiles' }));

    await within(view).findAllByText('3/6');
    expect(
      within(view).getByLabelText('5L: Solved in 3/6 guesses, 00:42, Hard Mode'),
    ).toBeInTheDocument();
    expect(
      within(view).getByLabelText('Quordle: Solved in 7/9 guesses, 01:35'),
    ).toBeInTheDocument();

    fireEvent.click(within(view).getByRole('button', { name: 'Quordle' }));
    fireEvent.click(within(view).getByRole('button', { name: 'Hard Mode Only' }));
    await within(view).findAllByText('7/9');
  });
});
