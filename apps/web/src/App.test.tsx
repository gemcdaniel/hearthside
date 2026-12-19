import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { audioService } from './audio/audioService';
import {
  DEFAULT_PROFILE_ID,
  createGameStorageService,
  ensureInitialized,
  resetHearthsideDbForTests,
} from './storage/hearthsideDb';
import { clearThemePreference } from './storage/themeStorage';

describe('Hearthside AIO Shell (Phase 6.5 4-Destination Architecture)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
      }),
    );
  });

  afterEach(async () => {
    cleanup();
    vi.unstubAllGlobals();
    audioService.resetForTests();
    await resetHearthsideDbForTests();
    await clearThemePreference();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.mode;
    window.history.replaceState({}, '', '/');
  });

  it('offers Welcome onboarding to new users with custom avatar/name or sign in, and allows editing the initial profile later', async () => {
    const { container } = render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Welcome to Hearthside' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Create Local Profile' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Sign In or Create Account' })).toBeInTheDocument();

    const welcomeForm = screen.getByRole('form', { name: 'Create Initial Profile' });
    fireEvent.change(within(welcomeForm).getByLabelText('Nickname (optional)'), {
      target: { value: 'Robin' },
    });
    fireEvent.click(within(welcomeForm).getByRole('button', { name: 'Welcome avatar owl' }));
    fireEvent.click(within(welcomeForm).getByRole('button', { name: 'Create Profile & Play' }));

    expect(await screen.findByText('Welcome, Robin')).toBeInTheDocument();

    // Edit the initial profile's avatar and name later on Family
    fireEvent.click(screen.getByRole('button', { name: /Active profile: Robin/ }));
    const familyScreen = await screen.findByRole('region', { name: 'Family' });
    fireEvent.click(within(familyScreen).getByRole('button', { name: 'Edit Robin' }));
    fireEvent.change(within(familyScreen).getByLabelText('Edit name for Robin'), {
      target: { value: 'Captain Robin' },
    });
    fireEvent.click(within(familyScreen).getByRole('button', { name: 'Robin avatar bear' }));
    fireEvent.click(within(familyScreen).getByRole('button', { name: 'Save Profile' }));

    expect(
      await screen.findByRole('button', { name: /Active profile: Captain Robin/ }),
    ).toBeInTheDocument();
    expect(container.querySelector('.hs-header .hs-avatar-img')?.getAttribute('src')).toContain(
      'bear',
    );
  });

  it('renders Play with Daily hero & art slots, hides primary nav during active Sudoku play, and shows Continue Playing on return', async () => {
    const { container } = render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Quick Start Offline' }));
    expect(await screen.findByText('Welcome, Player 1')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sudoku' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Wordtiles' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Word Search' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Nonograms' })).toBeInTheDocument();
    expect(
      container.querySelector('[data-art-slot="daily-banner"] img.hs-art-img-daily'),
    ).toBeInTheDocument();
    expect(
      container.querySelector('[data-art-slot="sudoku-cover"] img.hs-art-img-cover'),
    ).toBeInTheDocument();
    expect(
      container.querySelector('[data-art-slot="wordtiles-cover"] img.hs-art-img-cover'),
    ).toBeInTheDocument();
    expect(
      container.querySelector('[data-art-slot="wordsearch-cover"] img.hs-art-img-cover'),
    ).toBeInTheDocument();
    expect(
      container.querySelector('[data-art-slot="nonograms-cover"] img.hs-art-img-cover'),
    ).toBeInTheDocument();
    expect(container.querySelector('.hs-emblem-img')).toBeInTheDocument();

    const dailyRegion = screen.getByRole('region', { name: 'Daily Puzzle' });
    const dailyTabs = within(dailyRegion).getByRole('tablist', { name: 'Daily puzzle game' });
    expect(within(dailyTabs).getByRole('tab', { name: /^Sudoku/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      within(dailyRegion).getByRole('group', { name: 'Sudoku daily tiers' }),
    ).toBeInTheDocument();

    fireEvent.click(within(dailyTabs).getByRole('tab', { name: /^Wordtiles/ }));
    expect(
      within(dailyRegion).getByRole('group', { name: 'Wordtiles daily tiers' }),
    ).toBeInTheDocument();
    expect(within(dailyRegion).getByRole('button', { name: /^4-Letter/ })).toBeInTheDocument();

    fireEvent.click(within(dailyTabs).getByRole('tab', { name: /^Word Search/ }));
    expect(
      within(dailyRegion).getByRole('group', { name: 'Word Search daily tiers' }),
    ).toBeInTheDocument();
    expect(within(dailyRegion).getByRole('button', { name: /^Easy/ })).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('button', { name: 'Play' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('button', { name: 'Leaderboards' })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Family' })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Settings' })).toBeInTheDocument();

    // Launch Sudoku -> primary nav disappears cleanly for 100dvh board
    fireEvent.click(screen.getByRole('button', { name: /^Easy$/ }));
    expect(await screen.findByRole('button', { name: 'Back to Library' })).toBeInTheDocument();
    expect(screen.getByRole('grid', { name: '9 by 9 Sudoku board' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument();

    // Return to shell -> primary nav returns and Continue Playing card reflects the saved game
    fireEvent.click(screen.getByRole('button', { name: 'Back to Library' }));
    expect(await screen.findByText('Welcome, Player 1')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
    const continueSection = await screen.findByRole('region', { name: 'Continue Playing' });
    expect(within(continueSection).getByRole('button', { name: 'Resume' })).toBeInTheDocument();
  });

  it('switches themes and light/dark modes in Settings Look & Sound and persists across remount', async () => {
    await ensureInitialized();
    const firstRender = render(<App />);
    await screen.findByText('Welcome, Player 1');
    expect(document.documentElement.dataset.theme).toBe('clean-minimal');
    expect(document.documentElement.dataset.mode).toBe('light');

    const nav = screen.getByRole('navigation', { name: 'Primary' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Settings' }));
    expect(within(nav).getByRole('button', { name: 'Settings' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const lookAndSound = await screen.findByRole('region', { name: 'Look and Sound' });
    expect(screen.getByRole('region', { name: 'Gameplay' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Account and Sync' })).toBeInTheDocument();
    const dataAccordion = screen.getByRole('region', { name: 'Data and Diagnostics' });
    expect(dataAccordion.querySelector('details.hs-settings-accordion')).not.toHaveAttribute(
      'open',
    );

    fireEvent.click(within(lookAndSound).getByRole('button', { name: 'Warm Hearthside' }));
    fireEvent.click(within(lookAndSound).getByRole('button', { name: 'Dark' }));

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('warm-hearthside');
      expect(document.documentElement.dataset.mode).toBe('dark');
    });

    firstRender.unmount();

    render(<App />);
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('warm-hearthside');
      expect(document.documentElement.dataset.mode).toBe('dark');
    });

    const remountNav = await screen.findByRole('navigation', { name: 'Primary' });
    fireEvent.click(
      within(remountNav).getByRole('button', {
        name: 'Settings',
      }),
    );
    const remountLook = await screen.findByRole('region', { name: 'Look and Sound' });
    expect(within(remountLook).getByRole('button', { name: 'Warm Hearthside' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(remountLook).getByRole('button', { name: 'Dark' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('switches and isolates theme, mode, and D21 toggles across players on the Family tab', async () => {
    await ensureInitialized();
    render(<App />);
    await screen.findByText('Welcome, Player 1');

    // Header player pill jumps straight to Family tab
    fireEvent.click(screen.getByRole('button', { name: /Active profile: Player 1/ }));
    const familyScreen = await screen.findByRole('region', { name: 'Family' });
    expect(within(familyScreen).getByRole('region', { name: 'Player Stats' })).toBeInTheDocument();

    fireEvent.click(within(familyScreen).getByRole('button', { name: '+ Add Local Profile' }));
    fireEvent.change(within(familyScreen).getByLabelText('New profile name'), {
      target: { value: 'Alex' },
    });
    fireEvent.click(within(familyScreen).getByRole('button', { name: 'Add Profile' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Active profile: Alex/ })).toBeInTheDocument();
    });

    // Customize Alex in Settings
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Settings' }));
    const look = await screen.findByRole('region', { name: 'Look and Sound' });
    fireEvent.click(within(look).getByRole('button', { name: 'Warm Hearthside' }));
    fireEvent.click(within(look).getByRole('button', { name: 'Dark' }));

    const gameplay = screen.getByRole('region', { name: 'Gameplay' });
    const wrongToggle = within(gameplay).getByLabelText('Flag wrong values live (kid-friendly)');
    expect(wrongToggle).not.toBeChecked();
    fireEvent.click(wrongToggle);
    expect(wrongToggle).toBeChecked();

    const noteHighlightToggle = within(gameplay).getByLabelText(
      'Highlight matching notes for selected number',
    );
    expect(noteHighlightToggle).toBeChecked();
    fireEvent.click(noteHighlightToggle);
    expect(noteHighlightToggle).not.toBeChecked();

    const hardModeToggle = within(gameplay).getByLabelText(
      'Hard Mode (revealed hints must be used in subsequent guesses)',
    );
    expect(hardModeToggle).not.toBeChecked();
    fireEvent.click(hardModeToggle);
    expect(hardModeToggle).toBeChecked();

    const flagWrongCellToggle = within(gameplay).getByLabelText(
      'Flag Wrong Cell (gently highlight filled cells that do not match the solution)',
    );
    expect(flagWrongCellToggle).not.toBeChecked();
    fireEvent.click(flagWrongCellToggle);
    expect(flagWrongCellToggle).toBeChecked();

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('warm-hearthside');
      expect(document.documentElement.dataset.mode).toBe('dark');
    });

    // Switch back to Player 1 on Family tab
    fireEvent.click(within(nav).getByRole('button', { name: 'Family' }));
    const whosPlaying = await screen.findByRole('region', { name: "Who's Playing" });
    fireEvent.click(within(whosPlaying).getByRole('button', { name: /^Player 1/ }));

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('clean-minimal');
      expect(document.documentElement.dataset.mode).toBe('light');
    });

    fireEvent.click(within(nav).getByRole('button', { name: 'Settings' }));
    const p1Gameplay = await screen.findByRole('region', { name: 'Gameplay' });
    expect(
      within(p1Gameplay).getByLabelText('Flag duplicate conflicts in row, column, or box'),
    ).toBeChecked();
    expect(
      within(p1Gameplay).getByLabelText('Flag wrong values live (kid-friendly)'),
    ).not.toBeChecked();
    expect(
      within(p1Gameplay).getByLabelText('Highlight matching notes for selected number'),
    ).toBeChecked();
    expect(
      within(p1Gameplay).getByLabelText(
        'Hard Mode (revealed hints must be used in subsequent guesses)',
      ),
    ).not.toBeChecked();
    expect(
      within(p1Gameplay).getByLabelText(
        'Flag Wrong Cell (gently highlight filled cells that do not match the solution)',
      ),
    ).not.toBeChecked();
  });

  it('enables Background music & SFX sliders and keeps Data & Diagnostics accordion collapsed until opened', async () => {
    await ensureInitialized();
    render(<App />);
    await screen.findByText('Welcome, Player 1');

    const remountNav = await screen.findByRole('navigation', { name: 'Primary' });
    fireEvent.click(
      within(remountNav).getByRole('button', {
        name: 'Settings',
      }),
    );

    const lookAndSound = await screen.findByRole('region', { name: 'Look and Sound' });
    expect(within(lookAndSound).getByLabelText('Sound effects (SFX)')).toBeEnabled();
    expect(within(lookAndSound).getByLabelText(/SFX volume/)).toBeEnabled();

    const musicToggle = within(lookAndSound).getByLabelText('Background music');
    const musicSlider = within(lookAndSound).getByLabelText(/Music volume/);
    expect(musicToggle).toBeEnabled();
    expect(musicToggle).not.toBeChecked();

    fireEvent.click(musicToggle);
    fireEvent.change(musicSlider, { target: { value: '65' } });
    expect(musicToggle).toBeChecked();

    await waitFor(() => {
      expect(audioService.getSnapshot().musicEnabled).toBe(true);
      expect(audioService.getSnapshot().musicVolume).toBeCloseTo(0.65, 2);
      expect(audioService.getSnapshot().activeMusicTrack).toBe('clean-minimal');
    });

    fireEvent.click(within(lookAndSound).getByRole('button', { name: 'Warm Hearthside' }));
    await waitFor(() => {
      expect(audioService.getSnapshot().activeMusicTrack).toBe('warm-hearthside');
    });

    // Data & Diagnostics accordion is collapsed by default; opening shows versions
    const dataCard = screen.getByRole('region', { name: 'Data and Diagnostics' });
    fireEvent.click(within(dataCard).getByText('Data & Diagnostics'));
    expect(within(dataCard).getByText('Hearthside v2.2.0')).toBeInTheDocument();
    expect(within(dataCard).getByText('Go Engine v0.1.0-dev')).toBeInTheDocument();
  });

  it('strips ?invite token from URL, prefills Redeem Invite on Welcome when new, and routes returning users to Settings', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/v1/auth/providers') {
          return new Response(
            JSON.stringify({
              bootstrapRequired: false,
              emailEnabled: true,
              oidcEnabled: false,
              oidcProviderName: '',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      }),
    );

    window.history.replaceState({}, '', '/?invite=tok-family-123');
    const first = render(<App />);

    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
    expect(
      await screen.findByRole('heading', { name: 'Welcome to Hearthside' }),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('Invite code')).toHaveValue('tok-family-123');
    first.unmount();

    await ensureInitialized();
    window.history.replaceState({}, '', '/?invite=tok-family-456');
    render(<App />);

    await waitFor(() => {
      expect(window.location.search).toBe('');
    });

    const nav = await screen.findByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('button', { name: 'Settings' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await screen.findByLabelText('Invite code')).toHaveValue('tok-family-456');
  });

  it('shows Solved instead of Resume on completed mode buttons and hides completed saves from Continue Playing', async () => {
    await ensureInitialized();
    const storage = createGameStorageService(DEFAULT_PROFILE_ID, 'wordtiles');
    await storage.saveGame({
      schemaVersion: 1,
      profileId: DEFAULT_PROFILE_ID,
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
    await screen.findByText('Welcome, Player 1');

    const gamesRegion = screen.getByRole('region', { name: 'Games' });
    const fiveLetterBtn = within(gamesRegion).getByRole('button', { name: /^5-Letter/ });
    expect(await within(fiveLetterBtn).findByText('Solved · 01:05')).toBeInTheDocument();
    expect(within(fiveLetterBtn).queryByText(/Resume/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Continue Playing' })).not.toBeInTheDocument();
  });

  it('renders Lettergrid alongside Sudoku, Wordtiles, and Word Search on the Play screen', async () => {
    await ensureInitialized();
    render(<App />);
    await screen.findByText('Welcome, Player 1');

    const dailyTablist = screen.getByRole('tablist', { name: 'Daily puzzle game' });
    expect(within(dailyTablist).getByRole('tab', { name: /Sudoku/ })).toBeInTheDocument();
    expect(within(dailyTablist).getByRole('tab', { name: /Wordtiles/ })).toBeInTheDocument();
    expect(within(dailyTablist).getByRole('tab', { name: /Word Search/ })).toBeInTheDocument();
    expect(within(dailyTablist).getByRole('tab', { name: /Lettergrid/ })).toBeInTheDocument();

    const gamesRegion = screen.getByRole('region', { name: 'Games' });
    expect(within(gamesRegion).getByRole('heading', { name: 'Sudoku' })).toBeInTheDocument();
    expect(within(gamesRegion).getByRole('heading', { name: 'Wordtiles' })).toBeInTheDocument();
    expect(within(gamesRegion).getByRole('heading', { name: 'Word Search' })).toBeInTheDocument();
    expect(within(gamesRegion).getByRole('heading', { name: 'Lettergrid' })).toBeInTheDocument();
    expect(
      within(gamesRegion).getByRole('button', { name: /^Easy \(4×4 · 2m\)/ }),
    ).toBeInTheDocument();
    expect(
      within(gamesRegion).getByRole('button', { name: /^Hard \(5×5 · 3m\)/ }),
    ).toBeInTheDocument();
  });

  it('renders Clearings alongside the other five games on the Play screen', async () => {
    await ensureInitialized();
    render(<App />);
    await screen.findByText('Welcome, Player 1');

    const dailyTablist = screen.getByRole('tablist', { name: 'Daily puzzle game' });
    expect(within(dailyTablist).getByRole('tab', { name: /Nonograms/ })).toBeInTheDocument();
    expect(within(dailyTablist).getByRole('tab', { name: /Clearings/ })).toBeInTheDocument();

    const gamesRegion = screen.getByRole('region', { name: 'Games' });
    expect(within(gamesRegion).getByRole('heading', { name: 'Nonograms' })).toBeInTheDocument();
    const clearingsHeading = within(gamesRegion).getByRole('heading', { name: 'Clearings' });
    expect(clearingsHeading).toBeInTheDocument();
    const clearingsCard = clearingsHeading.closest('article')!;
    expect(
      within(clearingsCard).getByRole('button', { name: /^Easy \(8×8\)/ }),
    ).toBeInTheDocument();
    expect(
      within(clearingsCard).getByRole('button', { name: /^Medium \(12×12\)/ }),
    ).toBeInTheDocument();
    expect(
      within(clearingsCard).getByRole('button', { name: /^Hard \(16×16\)/ }),
    ).toBeInTheDocument();
  });

  it('renders Crowns alongside all other games on Play and persists Auto-Cross / Highlight Conflicts in Settings', async () => {
    await ensureInitialized();
    render(<App />);
    await screen.findByText('Welcome, Player 1');

    const dailyTablist = screen.getByRole('tablist', { name: 'Daily puzzle game' });
    expect(within(dailyTablist).getByRole('tab', { name: /Crowns/ })).toBeInTheDocument();

    const gamesRegion = screen.getByRole('region', { name: 'Games' });
    const crownsHeading = within(gamesRegion).getByRole('heading', { name: 'Crowns' });
    const crownsCard = crownsHeading.closest('article')!;
    expect(within(crownsCard).getByRole('button', { name: /^Easy \(6×6\)/ })).toBeInTheDocument();
    expect(within(crownsCard).getByRole('button', { name: /^Medium \(8×8\)/ })).toBeInTheDocument();
    expect(within(crownsCard).getByRole('button', { name: /^Hard \(10×10\)/ })).toBeInTheDocument();

    // Open Settings -> Gameplay and toggle Crowns assists.
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const autoCross = await screen.findByLabelText(/Auto-Cross/i);
    const highlightConflicts = screen.getByLabelText(/Highlight Conflicts/i);
    expect(autoCross).not.toBeChecked();
    expect(highlightConflicts).toBeChecked();

    fireEvent.click(autoCross);
    fireEvent.click(highlightConflicts);
    expect(autoCross).toBeChecked();
    expect(highlightConflicts).not.toBeChecked();
  });
});
