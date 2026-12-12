import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHARACTER_AVATAR_IDS } from '@hearthside/game-core';
import { expect, test } from '@playwright/test';
import {
  completeOfflineOnboarding,
  ensureServiceWorkerReady,
  expectAllVisibleImagesLoaded,
  goToTab,
  launchStandardSudoku,
} from './helpers/shell';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(CURRENT_DIR, '../../..');
const DIST_SW_PATH = path.resolve(REPO_ROOT, 'apps/web/dist/sw.js');

test.describe('PWA Offline, Theme-Color Sync & Performance Hardening', () => {
  test('makes zero external network requests and dynamically syncs meta[name="theme-color"]', async ({
    page,
  }) => {
    const externalUrls: string[] = [];
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        if (url.origin !== 'http://localhost:4173') {
          externalUrls.push(req.url());
        }
      }
    });

    await page.goto('/');
    await completeOfflineOnboarding(page);

    const metaThemeColor = page.locator('meta[name="theme-color"]');
    await expect(metaThemeColor).toHaveAttribute('content', '#f8fafc');

    // Switch through all 4 theme x mode pairs in Settings and confirm dynamic meta[name="theme-color"]
    await goToTab(page, 'Settings');
    const lookAndSound = page.getByRole('region', { name: 'Look and Sound' });

    await lookAndSound.getByRole('button', { name: 'Dark' }).click();
    await expect(metaThemeColor).toHaveAttribute('content', '#0b1120');

    await lookAndSound.getByRole('button', { name: 'Warm Hearthside' }).click();
    await expect(metaThemeColor).toHaveAttribute('content', '#1c1917');

    await lookAndSound.getByRole('button', { name: 'Light' }).click();
    await expect(metaThemeColor).toHaveAttribute('content', '#faf7f2');

    await goToTab(page, 'Play');

    // Launch Sudoku & run WASM hint to confirm all fonts, assets, and WASM come from localhost only
    await launchStandardSudoku(page, 'Easy');
    await page.getByRole('button', { name: 'Hint' }).click();
    await expect(page.getByTestId('sudoku-hint-card')).toBeVisible({ timeout: 15_000 });

    expect(externalUrls).toEqual([]);
  });

  test('precaches .webp art + PWA icons in sw.js and cold-starts offline across all 4 tabs', async ({
    page,
  }) => {
    const swSource = fs.readFileSync(DIST_SW_PATH, 'utf8');
    expect(swSource).toContain('icons/icon-192.png');
    expect(swSource).toContain('icons/icon-512.png');
    expect(swSource).toContain('icons/icon-maskable-512.png');
    expect(swSource).toMatch(/daily-banner-[^"]+\.webp/);
    expect(swSource).toMatch(/sudoku-cover-[^"]+\.webp/);
    expect(swSource).toMatch(/hearthside-mark-[^"]+\.webp/);
    for (const avatarId of CHARACTER_AVATAR_IDS) {
      expect(swSource).toMatch(new RegExp(`${avatarId}-[^"]+\\.webp`));
    }

    await page.goto('/');
    await completeOfflineOnboarding(page);
    await ensureServiceWorkerReady(page);
    await expect(page.getByText('Welcome, Player 1')).toBeVisible();
    await expectAllVisibleImagesLoaded(page, 'Pre-offline Play artwork');

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedRequests: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('requestfailed', (req) => {
      failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
    });

    // Cut network completely and cold-reload across all 4 tabs
    await page.context().setOffline(true);
    await page.reload();
    await expect(page.getByText('Welcome, Player 1')).toBeVisible({ timeout: 15_000 });
    await expectAllVisibleImagesLoaded(page, 'Offline Play artwork');

    await goToTab(page, 'Leaderboards');
    await expect(
      page.getByText(/Sign in to a household account in Settings to view Household/),
    ).toBeVisible();

    await goToTab(page, 'Family');
    await page.getByRole('button', { name: '+ Add Local Profile' }).click();
    await expect(
      page.getByRole('form', { name: 'Add Local Profile' }).locator('img.hs-avatar-img'),
    ).toHaveCount(CHARACTER_AVATAR_IDS.length);
    await expectAllVisibleImagesLoaded(page, 'Offline Family avatars');

    await goToTab(page, 'Settings');
    const dataCard = page.getByRole('region', { name: 'Data and Diagnostics' });
    await dataCard.getByText('Data & Diagnostics').click();
    await dataCard.getByText('Developer Diagnostics').click();
    await expect(dataCard.getByText('Hearthside v2.1.0')).toBeVisible();

    await goToTab(page, 'Play');
    await launchStandardSudoku(page, 'Easy');
    const grid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
    await expect(grid).toBeVisible();

    await page.getByRole('button', { name: 'Hint' }).click();
    await expect(page.getByTestId('sudoku-hint-card')).toBeVisible({ timeout: 15_000 });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedRequests).toEqual([]);
  });

  for (const motion of ['reduce', 'no-preference'] as const) {
    for (const vp of [
      { name: 'Phone Portrait', width: 390, height: 844 },
      { name: 'Desktop', width: 1440, height: 900 },
    ] as const) {
      test(`keeps zero scroll and 0px board shift under reducedMotion="${motion}" on ${vp.name}`, async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion: motion });
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto('/');
        await completeOfflineOnboarding(page);
        await launchStandardSudoku(page, 'Easy');

        const frame = page.locator('.hs-sudoku-frame');
        await expect(frame).toBeVisible();

        const before = await page.evaluate(() => {
          const rect = document.querySelector('.hs-sudoku-frame')?.getBoundingClientRect();
          return {
            scrollHeight: document.documentElement.scrollHeight,
            innerHeight: window.innerHeight,
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            top: rect?.top ?? -1,
          };
        });

        expect(before.scrollHeight).toBeLessThanOrEqual(before.innerHeight);
        expect(before.scrollWidth).toBeLessThanOrEqual(before.innerWidth);

        await page.getByRole('button', { name: 'Auto-Show' }).click();
        await page.getByRole('button', { name: 'Hint' }).click();
        await expect(page.getByTestId('sudoku-hint-card')).toBeVisible({ timeout: 15_000 });

        const after = await page.evaluate(() => ({
          scrollHeight: document.documentElement.scrollHeight,
          innerHeight: window.innerHeight,
          top: document.querySelector('.hs-sudoku-frame')?.getBoundingClientRect().top ?? -1,
        }));
        expect(after.scrollHeight).toBeLessThanOrEqual(after.innerHeight);
        expect(Math.abs(after.top - before.top)).toBe(0);
      });
    }
  }
});
