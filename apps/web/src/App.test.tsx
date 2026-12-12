import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { audioService } from './audio/audioService';
import { ensureInitialized, resetHearthsideDbForTests } from './storage/hearthsideDb';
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
    expect(
      container.querySelector('[data-art-slot="daily-banner"] img.hs-art-img-daily'),
    ).toBeInTheDocument();
    expect(
      container.querySelector('[data-art-slot="sudoku-cover"] img.hs-art-img-cover'),
    ).toBeInTheDocument();
    expect(container.querySelector('.hs-emblem-img')).toBeInTheDocument();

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
    expect(within(dataCard).getByText('Hearthside v2.0.0')).toBeInTheDocument();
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
});
