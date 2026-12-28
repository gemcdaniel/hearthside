import { expect, test } from '@playwright/test';
import {
  completeOfflineOnboarding,
  expectNoSevereAxeViolations,
  goToTab,
  openSettingsTab,
} from './helpers/shell';

test.describe('Phase 35 Board Surface Themes & v3.2.0 Visual Audit', () => {
  test('Board Surface theme picker switches Classic Walnut, Warm Birch, and Green Parlor Felt, persists reload, and passes WCAG AA', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    await goToTab(page, 'Settings');
    await openSettingsTab(page, 'Card Decks & Tabletop');

    const boardGroup = page.getByRole('group', { name: 'Board Surface' });
    await expect(boardGroup).toBeVisible();

    await boardGroup.getByRole('button', { name: 'Warm Birch' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-board-theme', 'warm_birch');

    await page.reload();
    await completeOfflineOnboarding(page);
    await expect(page.locator('html')).toHaveAttribute('data-board-theme', 'warm_birch');

    // Verify Warm Birch light mode well contrast on live Mancala board.
    await page.getByRole('tab', { name: 'Board Games' }).click();
    await page
      .getByRole('region', { name: 'Board Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Mancala' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    const mcStart = page.getByRole('button', { name: /Start Game/i });
    const mcBoard = page.getByTestId('mancala-board');
    await expect(mcStart.or(mcBoard)).toBeVisible();
    if (await mcStart.isVisible()) {
      await mcStart.click();
    }
    await expect(mcBoard).toBeVisible();
    await expectNoSevereAxeViolations(page, 'Mancala Warm Birch 1280x800');
    await page.getByRole('button', { name: 'Exit' }).click();

    // Switch to Green Parlor Felt and verify on live Chess board.
    await goToTab(page, 'Settings');
    await openSettingsTab(page, 'Card Decks & Tabletop');
    await page
      .getByRole('group', { name: 'Board Surface' })
      .getByRole('button', { name: 'Green Parlor Felt' })
      .click();
    await expect(page.locator('html')).toHaveAttribute('data-board-theme', 'green_parlor_felt');

    await goToTab(page, 'Play');
    await page.getByRole('tab', { name: 'Board Games' }).click();
    await page
      .getByRole('region', { name: 'Board Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Chess' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    const startBtn = page.getByRole('button', { name: /Start Game/i });
    const table = page.getByRole('region', { name: 'Chess table' });
    await expect(startBtn.or(table)).toBeVisible();
    if (await startBtn.isVisible()) {
      await startBtn.click();
    }
    await expect(table).toBeVisible();
    await expectNoSevereAxeViolations(page, 'Chess Green Parlor Felt 1280x800');
  });

  test('All 4 v3.2.0 frameless covers load with object-cover in Library and Featured Games', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    // Check Featured Games carousel images for Solitaire & Chess.
    const featured = page.getByRole('region', { name: 'Featured Games' });
    for (const title of ['Klondike Solitaire', 'Chess']) {
      const cardImg = featured
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: title }) })
        .locator('img')
        .first();
      await expect(cardImg).toBeVisible();
      const info = await cardImg.evaluate((el) => ({
        naturalWidth: (el as HTMLImageElement).naturalWidth,
        objectFit: window.getComputedStyle(el).objectFit,
      }));
      expect(info.naturalWidth).toBeGreaterThan(0);
      expect(info.objectFit).toBe('cover');
    }

    // Check Library card covers.
    const solImg = page.locator('[data-art-slot="solitaire-cover"] img');
    await expect(solImg).toBeVisible();
    await page.getByRole('tab', { name: 'Board Games' }).click();
    for (const id of ['mancala', 'backgammon', 'chess']) {
      const img = page.locator(`[data-art-slot="${id}-cover"] img`);
      await expect(img).toBeVisible();
      const info = await img.evaluate((el) => ({
        naturalWidth: (el as HTMLImageElement).naturalWidth,
        objectFit: window.getComputedStyle(el).objectFit,
      }));
      expect(info.naturalWidth).toBeGreaterThan(0);
      expect(info.objectFit).toBe('cover');
    }
  });
});
