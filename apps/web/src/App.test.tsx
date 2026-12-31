import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { RemoteUser } from './api/types';
import { audioService } from './audio/audioService';
import {
  GUEST_PROFILE_ID,
  createGameStorageService,
  resetHearthsideDbForTests,
  saveCachedMe,
  setGuestModeEnabled,
} from './storage/hearthsideDb';
import { clearThemePreference } from './storage/themeStorage';

const APPROVED_ADMIN: RemoteUser = {
  id: 'user-admin-1',
  email: 'admin@example.com',
  nickname: 'Jordan',
  role: 'admin',
  status: 'approved',
  isChild: false,
  avatarSource: 'preset',
  presetAvatarId: 'fox',
  accent: 'terracotta',
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
};

const APPROVED_MEMBER: RemoteUser = {
  id: 'user-member-1',
  email: 'sam@example.com',
  nickname: 'Sam',
  role: 'member',
  status: 'approved',
  isChild: false,
  avatarSource: 'preset',
  presetAvatarId: 'owl',
  accent: 'cobalt',
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
};

const PENDING_USER: RemoteUser = {
  ...APPROVED_MEMBER,
  id: 'user-pending-1',
  status: 'pending',
};

const DENIED_USER: RemoteUser = {
  ...APPROVED_MEMBER,
  id: 'user-denied-1',
  status: 'denied',
};

function stubApiFetch(options: {
  readonly me?: RemoteUser | null;
  readonly oidcEnabled?: boolean;
  readonly oidcProviderName?: string;
}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/v1/auth/providers') {
        return new Response(
          JSON.stringify({
            oidcEnabled: options.oidcEnabled ?? true,
            oidcProviderName: options.oidcProviderName ?? 'Google',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/v1/me') {
        if (!options.me) {
          return new Response(JSON.stringify({ error: { code: 'unauthorized' } }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ user: options.me }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/v1/admin/users')) {
        return new Response(JSON.stringify({ users: [], preapproved: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/v1/sync/me')) {
        return new Response(
          JSON.stringify({
            userId: options.me?.id ?? 'u',
            saves: [],
            records: [],
            preferences: null,
            serverTime: '2026-12-20T00:00:00.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    }),
  );
}

describe('Hearthside v3.0.0 Shell (Phase 16 Run 2)', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { onLine: true });
    stubApiFetch({ me: null, oidcEnabled: true, oidcProviderName: 'Google' });
  });

  afterEach(async () => {
    cleanup();
    vi.unstubAllGlobals();
    audioService.resetForTests();
    await resetHearthsideDbForTests();
    await clearThemePreference();
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.mode;
    window.history.replaceState({}, '', '/');
  });

  it('shows Sign-In Gate with Google OIDC and Just Play (Offline), and enters guest mode hiding Leaderboards & H2H', async () => {
    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Welcome to Hearthside' }),
    ).toBeInTheDocument();
    const googleLink = screen.getByRole('link', { name: 'Sign in with Google' });
    expect(googleLink).toHaveAttribute('href', '/api/v1/auth/oidc/start');

    fireEvent.click(screen.getByRole('button', { name: 'Just Play (Offline)' }));
    expect(await screen.findByText('Welcome, Guest')).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: 'Leaderboards' })).not.toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Head-to-Head Race' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Family Word Challenges' }),
    ).not.toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Profile & Account' }));
    const signInCard = await screen.findByRole('region', { name: 'Sign in with Google' });
    expect(within(signInCard).getByText('Playing as Guest (Offline)')).toBeInTheDocument();
    expect(within(signInCard).getByRole('link', { name: 'Sign in with Google' })).toHaveAttribute(
      'href',
      '/api/v1/auth/oidc/start?redirect=%2Fsettings',
    );
    expect(screen.queryByRole('region', { name: 'Admin Controls' })).not.toBeInTheDocument();
  });

  it('renders Waiting for Approval for pending users and Access Denied for denied users', async () => {
    stubApiFetch({ me: PENDING_USER });
    const pendingRender = render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Waiting for Approval' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check Again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Just Play (Offline)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign Out' })).toBeInTheDocument();
    pendingRender.unmount();

    stubApiFetch({ me: DENIED_USER });
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check Again' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Just Play (Offline)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign Out' })).toBeInTheDocument();
  });

  it('boots offline into the cached approved user snapshot from IndexedDB', async () => {
    await saveCachedMe(APPROVED_MEMBER);
    vi.stubGlobal('navigator', { onLine: false });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    render(<App />);

    expect(await screen.findByText('Welcome, Sam')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('button', { name: 'Leaderboards' })).toBeInTheDocument();
  });

  it('shows Admin section strictly for approved admins and hides it for members', async () => {
    stubApiFetch({ me: APPROVED_MEMBER });
    const memberRender = render(<App />);
    await screen.findByText('Welcome, Sam');
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Profile & Account' }));
    expect(await screen.findByRole('region', { name: 'Profile Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Admin Access Control' })).not.toBeInTheDocument();
    memberRender.unmount();

    stubApiFetch({ me: APPROVED_ADMIN });
    render(<App />);
    await screen.findByText('Welcome, Jordan');
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Profile & Account' }));
    expect(await screen.findByRole('region', { name: 'Profile Settings' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Admin Access Control' })).toBeInTheDocument();
  });

  it('renders Play with all 7 games & art slots, hides primary nav during active Sudoku play, and shows Continue Playing on return', async () => {
    const { container } = render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Just Play (Offline)' }));
    expect(await screen.findByText('Welcome, Guest')).toBeInTheDocument();
    fireEvent.click(
      within(screen.getByRole('tablist', { name: 'Game categories' })).getByRole('tab', {
        name: 'All Games',
      }),
    );
    const gamesRegion = screen.getByRole('region', { name: 'Games' });
    expect(within(gamesRegion).getByRole('heading', { name: 'Sudoku' })).toBeInTheDocument();
    expect(within(gamesRegion).getByRole('heading', { name: 'Word Tiles' })).toBeInTheDocument();
    expect(within(gamesRegion).getByRole('heading', { name: 'Word Search' })).toBeInTheDocument();
    expect(within(gamesRegion).getByRole('heading', { name: 'Letter Grid' })).toBeInTheDocument();
    expect(within(gamesRegion).getByRole('heading', { name: 'Nonograms' })).toBeInTheDocument();
    expect(within(gamesRegion).getByRole('heading', { name: 'Clearings' })).toBeInTheDocument();
    expect(within(gamesRegion).getByRole('heading', { name: 'Crowns' })).toBeInTheDocument();

    expect(
      container.querySelector('[data-art-slot="daily-banner"] img.hs-art-img-daily'),
    ).toBeInTheDocument();
    expect(
      container.querySelector('[data-art-slot="sudoku-cover"] img.hs-art-img-cover'),
    ).toBeInTheDocument();
    expect(container.querySelector('.hs-emblem-img')).toBeInTheDocument();

    const dailyRegion = screen.getByRole('region', { name: 'Daily Puzzle' });
    const dailyTabs = within(dailyRegion).getByRole('tablist', { name: 'Daily puzzle game' });
    expect(within(dailyTabs).getByRole('tab', { name: /^Sudoku/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(within(dailyTabs).getByRole('tab', { name: /^Word Tiles/ }));
    expect(within(dailyRegion).getByRole('button', { name: /^4-Letter/ })).toBeInTheDocument();

    fireEvent.click(within(dailyTabs).getByRole('tab', { name: /^Word Search/ }));
    expect(within(dailyRegion).getByRole('button', { name: /^Easy/ })).toBeInTheDocument();

    // Launch Sudoku -> primary nav disappears cleanly for 100dvh board
    fireEvent.click(within(gamesRegion).getByRole('button', { name: /^Easy$/ }));
    expect(await screen.findByRole('button', { name: 'Back to Play' })).toBeInTheDocument();
    expect(screen.getByRole('grid', { name: '9 by 9 Sudoku board' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument();

    // Return to shell -> primary nav returns and Continue Playing card reflects the saved game
    fireEvent.click(screen.getByRole('button', { name: 'Back to Play' }));
    expect(await screen.findByText('Welcome, Guest')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
    const continueSection = await screen.findByRole('region', { name: 'Continue Playing' });
    expect(within(continueSection).getByRole('button', { name: 'Resume' })).toBeInTheDocument();
  });

  it('switches themes, modes, gameplay toggles, audio controls, and persists across remount', async () => {
    setGuestModeEnabled(true);
    const firstRender = render(<App />);
    await screen.findByText('Welcome, Guest');
    expect(document.documentElement.dataset.theme).toBe('warm-hearthside');
    expect(document.documentElement.dataset.mode).toBe('light');

    const nav = screen.getByRole('navigation', { name: 'Primary' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Settings' }));

    const appearance = await screen.findByRole('region', { name: 'Appearance' });
    const darkBtn = within(appearance).getByRole('button', { name: 'Dark' });
    fireEvent.click(darkBtn);
    await waitFor(() => {
      expect(darkBtn).toHaveAttribute('aria-pressed', 'true');
      expect(document.documentElement.dataset.theme).toBe('warm-hearthside');
      expect(document.documentElement.dataset.mode).toBe('dark');
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Gameplay & Pacing' }));
    const gameplay = await screen.findByRole('region', { name: 'Gameplay' });
    const wrongToggle = within(gameplay).getByLabelText('Flag wrong values live (kid-friendly)');
    expect(wrongToggle).not.toBeChecked();
    fireEvent.click(wrongToggle);
    expect(wrongToggle).toBeChecked();

    const hardModeToggle = within(gameplay).getByLabelText(
      'Hard Mode (revealed hints must be used in subsequent guesses)',
    );
    expect(hardModeToggle).not.toBeChecked();
    fireEvent.click(hardModeToggle);
    expect(hardModeToggle).toBeChecked();

    const autoCross = within(gameplay).getByLabelText(/Auto-Cross/i);
    expect(autoCross).not.toBeChecked();
    fireEvent.click(autoCross);
    expect(autoCross).toBeChecked();

    fireEvent.click(screen.getByRole('tab', { name: 'Sound, Music & Voices' }));
    const soundPanel = await screen.findByRole('region', { name: 'Sound, Music and Voices' });
    const musicToggle = within(soundPanel).getByLabelText('Background music');
    const musicSlider = within(soundPanel).getByLabelText(/Music volume/);
    fireEvent.click(musicToggle);
    fireEvent.change(musicSlider, { target: { value: '65' } });
    await waitFor(() => {
      expect(audioService.getSnapshot().musicEnabled).toBe(true);
      expect(audioService.getSnapshot().musicVolume).toBeCloseTo(0.65, 2);
      expect(audioService.getSnapshot().activeMusicTrack).toBeTruthy();
    });

    firstRender.unmount();

    render(<App />);
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('warm-hearthside');
      expect(document.documentElement.dataset.mode).toBe('dark');
    });

    const remountNav = await screen.findByRole('navigation', { name: 'Primary' });
    fireEvent.click(within(remountNav).getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Profile & Account' }));
    const dataCard = await screen.findByRole('region', { name: 'Data and Diagnostics' });
    expect(dataCard.querySelector('details.hs-settings-accordion')).not.toHaveAttribute('open');
    fireEvent.click(within(dataCard).getByText('Data & Diagnostics'));
    expect(within(dataCard).getByText('Hearthside v3.3.2')).toBeInTheDocument();
  });

  it('shows Solved instead of Resume on completed mode buttons and hides completed saves from Continue Playing', async () => {
    setGuestModeEnabled(true);
    const storage = createGameStorageService(GUEST_PROFILE_ID, 'wordtiles');
    await storage.saveGame({
      schemaVersion: 1,
      profileId: GUEST_PROFILE_ID,
      gameId: 'wordtiles',
      slot: '5-letter',
      updatedAt: '2026-12-13T10:00:00.000Z',
      summary: {
        elapsedMs: 65_000,
        label: '5-Letter',
        puzzleId: 'wordtiles:practice:5-letter:1:1.0.0',
        completed: true,
        filledCells: 3,
        progressLabel: '3/6 guesses (Solved)',
      },
      payload: JSON.stringify({
        schemaVersion: 1,
        puzzleId: 'wordtiles:practice:5-letter:1:1.0.0',
        mode: '5-letter',
        playType: 'standard',
        wordLength: 5,
        maxGuesses: 6,
        target: 'APPLE',
        hardMode: false,
        guesses: [
          { word: 'APPLE', states: ['correct', 'correct', 'correct', 'correct', 'correct'] },
        ],
        currentInput: '',
        status: 'won',
        elapsedMs: 65_000,
      }),
    });

    render(<App />);
    await screen.findByText('Welcome, Guest');
    fireEvent.click(
      within(screen.getByRole('tablist', { name: 'Game categories' })).getByRole('tab', {
        name: 'Word & Letter',
      }),
    );

    const gamesRegion = screen.getByRole('region', { name: 'Games' });
    const fiveLetterBtn = within(gamesRegion).getByRole('button', { name: /^5-Letter/ });
    expect(await within(fiveLetterBtn).findByText('Solved · 01:05')).toBeInTheDocument();
    expect(within(fiveLetterBtn).queryByText(/Resume/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Continue Playing' })).not.toBeInTheDocument();
  });

  it('preserves the selected game category filter when returning home from a game', async () => {
    setGuestModeEnabled(true);
    render(<App />);
    await screen.findByText('Welcome, Guest');

    const tabs = () => screen.getByRole('tablist', { name: 'Game categories' });
    fireEvent.click(within(tabs()).getByRole('tab', { name: 'Board Games' }));
    expect(within(tabs()).getByRole('tab', { name: 'Board Games' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    const boardRegion = screen.getByRole('region', { name: 'Board Games' });
    const checkersCard = boardRegion.querySelector('article');
    expect(checkersCard).not.toBeNull();
    fireEvent.click(within(checkersCard as HTMLElement).getAllByRole('button')[0]!);

    const homeButton = await screen.findByRole('button', { name: /Hearthside home/i });
    fireEvent.click(homeButton);

    expect(within(tabs()).getByRole('tab', { name: 'Board Games' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(tabs()).getByRole('tab', { name: 'Card Games' })).toHaveAttribute(
      'aria-selected',
      'false',
    );
  });

  it('shows invite-only banner for ?auth_error=invite_only, strips param, and keeps Guest play working', async () => {
    window.history.replaceState({}, '', '/?auth_error=invite_only');
    setGuestModeEnabled(true);
    render(<App />);

    const banner = await screen.findByTestId('invite-only-banner');
    expect(banner).toHaveTextContent(
      'Sign-in on this Hearthside server is invite-only. You can still play all games locally as a Guest, or ask the host to add your Google email.',
    );
    expect(window.location.search).not.toContain('auth_error');
    expect(await screen.findByText('Welcome, Guest')).toBeInTheDocument();

    fireEvent.click(within(banner).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('invite-only-banner')).not.toBeInTheDocument();

    // AdminInviteCard is completely hidden for Guest users
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('button', {
        name: 'Settings',
      }),
    );
    fireEvent.click(await screen.findByRole('tab', { name: 'Profile & Account' }));
    expect(screen.queryByRole('region', { name: 'Invite Access Control' })).not.toBeInTheDocument();
  });
});
