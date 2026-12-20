import { expect, test } from '@playwright/test';
import { completeOfflineOnboarding, goToTab } from './helpers/shell';

test.describe('Guest Settings Persistence (v3.0.0)', () => {
  test('enters Just Play offline guest mode, persists theme/mode/gameplay/audio across reload, and exposes Sign in with Google card', async ({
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
    await expect(page.getByRole('region', { name: 'Sign in with Google' })).toBeVisible();

    const lookAndSound = page.getByRole('region', { name: 'Look and Sound' });
    const warmBtn = lookAndSound.getByRole('button', { name: 'Warm Hearthside' });
    await warmBtn.click();
    await expect(warmBtn).toHaveAttribute('aria-pressed', 'true');
    const darkBtn = lookAndSound.getByRole('button', { name: 'Dark' });
    await darkBtn.click();
    await expect(darkBtn).toHaveAttribute('aria-pressed', 'true');

    const gameplay = page.getByRole('region', { name: 'Gameplay' });
    const wrongToggle = gameplay.getByLabel('Flag wrong values live (kid-friendly)');
    await wrongToggle.check();
    await expect(wrongToggle).toBeChecked();

    const musicToggle = lookAndSound.getByLabel('Background music');
    await expect(musicToggle).toBeEnabled();
    await expect(lookAndSound.getByLabel(/Music volume/)).toBeEnabled();
    await musicToggle.check();
    await expect(musicToggle).toBeChecked();
    await page.waitForTimeout(150);

    await page.reload();
    await expect(page.getByText('Welcome, Guest')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'warm-hearthside');
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');

    await goToTab(page, 'Settings');
    await expect(page.getByLabel('Flag wrong values live (kid-friendly)')).toBeChecked();
    await expect(page.getByLabel('Background music')).toBeChecked();

    await goToTab(page, 'Play');
    await expect(page.getByText('Welcome, Guest')).toBeVisible();
  });
});
