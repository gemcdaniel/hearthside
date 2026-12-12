import { expect, test } from '@playwright/test';
import { goToTab } from './helpers/shell';

test.describe('Local Profiles & Isolated Settings', () => {
  test('onboards initial profile with custom avatar, edits initial profile later, switches players, and persists isolated settings across reload', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Welcome to Hearthside' })).toBeVisible();

    // First-run onboarding: choose custom nickname & owl portrait picture
    const welcomeForm = page.getByRole('form', { name: 'Create Initial Profile' });
    await welcomeForm.getByLabel('Nickname (optional)').fill('Robin');
    await welcomeForm.getByRole('button', { name: 'Welcome avatar owl' }).click();
    await welcomeForm.getByRole('button', { name: 'Create Profile & Play' }).click();
    await expect(page.getByText('Welcome, Robin')).toBeVisible();

    // Edit the initial profile on Family (change picture to bear + rename to Alex)
    await goToTab(page, 'Family');
    const whosPlayingInitial = page.getByRole('region', { name: "Who's Playing" });
    await whosPlayingInitial.getByRole('button', { name: 'Edit Robin' }).click();
    await whosPlayingInitial.getByLabel('Edit name for Robin').fill('Alex');
    await whosPlayingInitial.getByRole('button', { name: 'Robin avatar bear' }).click();
    await whosPlayingInitial.getByRole('button', { name: 'Save Profile' }).click();
    await expect(page.getByRole('button', { name: /Active profile: Alex/ })).toBeVisible();
    await expect(page.locator('.hs-header .hs-avatar-img')).toHaveAttribute('src', /bear/);

    // Create a second local profile ("Maya") on Family with an illustrated character avatar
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

    // Header active player pill routes to Family where Who's Playing switches back to Alex (edited initial profile)
    await page.getByRole('button', { name: /Active profile: Maya/ }).click();
    const whosPlaying = page.getByRole('region', { name: "Who's Playing" });
    await expect(whosPlaying).toBeVisible();
    await whosPlaying.getByRole('button', { name: /^Alex/ }).click();

    await expect(page.getByRole('button', { name: /Active profile: Alex/ })).toBeVisible();
    await expect(page.locator('.hs-header .hs-avatar-img')).toHaveAttribute('src', /bear/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'clean-minimal');
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');

    await goToTab(page, 'Settings');
    await expect(page.getByLabel('Flag wrong values live (kid-friendly)')).not.toBeChecked();
    await expect(page.getByLabel('Background music')).not.toBeChecked();

    await goToTab(page, 'Play');
    await expect(page.getByText('Welcome, Alex')).toBeVisible();
  });
});
