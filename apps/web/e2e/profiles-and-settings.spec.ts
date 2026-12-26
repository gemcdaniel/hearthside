import { expect, test } from '@playwright/test';
import { completeOfflineOnboarding, goToTab, openSettingsTab } from './helpers/shell';

test.describe('Guest Settings Persistence (v3.0.0)', () => {
  test('enters Just Play offline guest mode, persists mode/gameplay/audio across reload, and exposes Sign in with Google card', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Welcome to Hearthside' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Just Play (Offline)' })).toBeVisible();

    await completeOfflineOnboarding(page);
    await expect(page.getByText('Welcome, Guest')).toBeVisible();

    const nav = page.getByRole('navigation', { name: 'Primary' });
    await expect(nav.getByRole('button', { name: 'Leaderboards' })).toHaveCount(0);
    await expect(nav.getByRole('button', { name: 'Family' })).toHaveCount(0);

    await goToTab(page, 'Settings');
    await expect(page.getByRole('button', { name: 'Clean Minimal' })).toHaveCount(0);
    const darkBtn = page.getByRole('button', { name: 'Dark' });
    await darkBtn.click();
    await expect(darkBtn).toHaveAttribute('aria-pressed', 'true');

    await openSettingsTab(page, 'Sound, Music & Voices');
    const musicToggle = page.getByLabel('Background music');
    await expect(musicToggle).toBeEnabled();
    await expect(page.getByLabel(/Music volume/)).toBeEnabled();
    await musicToggle.check();
    await expect(musicToggle).toBeChecked();

    await openSettingsTab(page, 'Gameplay & Pacing');
    const gameplay = page.getByRole('region', { name: 'Gameplay' });
    const wrongToggle = gameplay.getByLabel('Flag wrong values live (kid-friendly)');
    await wrongToggle.check();
    await expect(wrongToggle).toBeChecked();

    await openSettingsTab(page, 'Profile & Account');
    await expect(page.getByRole('region', { name: 'Sign in with Google' })).toBeVisible();
    await page.waitForTimeout(150);

    await page.reload();
    await expect(page.getByText('Welcome, Guest')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'warm-hearthside');
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');

    await goToTab(page, 'Settings');
    await openSettingsTab(page, 'Sound, Music & Voices');
    await expect(page.getByLabel('Background music')).toBeChecked();

    await openSettingsTab(page, 'Gameplay & Pacing');
    await expect(page.getByLabel('Flag wrong values live (kid-friendly)')).toBeChecked();

    await goToTab(page, 'Play');
    await expect(page.getByText('Welcome, Guest')).toBeVisible();
  });
});
