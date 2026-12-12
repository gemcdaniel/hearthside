import { expect, test } from '@playwright/test';
import { goToTab } from './helpers/shell';

test.describe('Local Profiles & Isolated Settings', () => {
  test('creates profiles on Family, switches players, and persists isolated theme and D21 settings across reload', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByText('Welcome, Player 1')).toBeVisible();

    // Create a second local profile ("Maya") on Family with an illustrated character avatar
    await goToTab(page, 'Family');
    await page.getByRole('button', { name: '+ Add Local Profile' }).click();
    const addProfileForm = page.getByRole('form', { name: 'Add Local Profile' });
    await addProfileForm.getByLabel('New profile name').fill('Maya');
    await addProfileForm.getByRole('button', { name: 'Avatar otter' }).click();
    await addProfileForm.getByRole('button', { name: 'Add Profile' }).click();

    await expect(page.getByRole('button', { name: /Active profile: Maya/ })).toBeVisible();

    // Configure Maya in Settings with Warm Hearthside + Dark + Kid-friendly wrong-value flagging + Music
    await goToTab(page, 'Settings');
    const lookAndSound = page.getByRole('region', { name: 'Look and Sound' });
    await lookAndSound.getByRole('button', { name: 'Warm Hearthside' }).click();
    await lookAndSound.getByRole('button', { name: 'Dark' }).click();

    const wrongToggle = page
      .getByRole('region', { name: 'Gameplay' })
      .getByLabel('Flag wrong values live (kid-friendly)');
    await wrongToggle.check();
    await expect(wrongToggle).toBeChecked();

    const musicToggle = lookAndSound.getByLabel('Background music');
    await expect(musicToggle).toBeEnabled();
    await expect(lookAndSound.getByLabel(/Music volume/)).toBeEnabled();
    await musicToggle.check();
    await expect(musicToggle).toBeChecked();

    // Reload and verify Maya's theme + mode + active profile persisted cleanly on Play
    await page.reload();
    await expect(page.getByText('Welcome, Maya')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'warm-hearthside');
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');

    // Header active player pill routes to Family where Who's Playing switches back to Player 1
    await page.getByRole('button', { name: /Active profile: Maya/ }).click();
    const whosPlaying = page.getByRole('region', { name: "Who's Playing" });
    await expect(whosPlaying).toBeVisible();
    await whosPlaying.getByRole('button', { name: /^Player 1/ }).click();

    await expect(page.getByRole('button', { name: /Active profile: Player 1/ })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'clean-minimal');
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');

    await goToTab(page, 'Settings');
    await expect(page.getByLabel('Flag wrong values live (kid-friendly)')).not.toBeChecked();
    await expect(page.getByLabel('Background music')).not.toBeChecked();

    await goToTab(page, 'Play');
    await expect(page.getByText('Welcome, Player 1')).toBeVisible();
  });
});
