import { CHARACTER_AVATAR_IDS } from '@hearthside/game-core';
import { expect, test } from '@playwright/test';
import {
  completeOfflineOnboarding,
  expectAllVisibleImagesLoaded,
  goToTab,
  launchStandardSudoku,
  type ShellTab,
} from './helpers/shell';

for (const vp of [
  { name: 'Phone Portrait', width: 390, height: 844 },
  { name: 'Desktop', width: 1440, height: 900 },
] as const) {
  test(`keeps zero scroll and zero board shift on ${vp.name} (${vp.width}x${vp.height})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/');
    await completeOfflineOnboarding(page);
    await launchStandardSudoku(page, 'Easy');

    const frame = page.locator('.hs-sudoku-frame');
    await expect(frame).toBeVisible();

    const metricsBefore = await page.evaluate(() => {
      const el = document.querySelector('.hs-sudoku-frame');
      const rect = el?.getBoundingClientRect();
      return {
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        top: rect?.top ?? -1,
        width: rect?.width ?? 0,
        height: rect?.height ?? 0,
      };
    });

    expect(metricsBefore.scrollHeight).toBeLessThanOrEqual(metricsBefore.innerHeight);
    expect(metricsBefore.scrollWidth).toBeLessThanOrEqual(metricsBefore.innerWidth);
    expect(Math.abs(metricsBefore.width - metricsBefore.height)).toBeLessThanOrEqual(2);

    // Toggle Auto-Show ON -> 0px vertical board shift and zero scroll
    await page.getByRole('button', { name: 'Auto-Show' }).click();
    const topAfterAutoShow = await page.evaluate(
      () => document.querySelector('.hs-sudoku-frame')?.getBoundingClientRect().top ?? -1,
    );
    expect(Math.abs(topAfterAutoShow - metricsBefore.top)).toBe(0);

    // Open WASM Hint -> 0px vertical board shift and zero scroll
    await page.getByRole('button', { name: 'Hint' }).click();
    await expect(page.getByTestId('sudoku-hint-card')).toBeVisible({ timeout: 15_000 });

    const metricsAfterHint = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      top: document.querySelector('.hs-sudoku-frame')?.getBoundingClientRect().top ?? -1,
    }));
    expect(metricsAfterHint.scrollHeight).toBeLessThanOrEqual(metricsAfterHint.innerHeight);
    expect(Math.abs(metricsAfterHint.top - metricsBefore.top)).toBe(0);
  });
}

test.describe('Responsive 4-Tab Shell, Artwork Integrity & Zero-Scroll Gameplay', () => {
  test('renders bottom tab bar on mobile portrait (< 768px), loads all artwork, and hides nav during Sudoku play', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const badResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('502 (Bad Gateway)')) {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('/api/')) {
        badResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Welcome to Hearthside' })).toBeVisible();
    const welcomeOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(welcomeOverflow.scrollWidth).toBeLessThanOrEqual(welcomeOverflow.innerWidth);
    await completeOfflineOnboarding(page);

    const nav = page.getByRole('navigation', { name: 'Primary' });
    await expect(nav).toBeVisible();

    const navGeometry = await nav.evaluate((el) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        position: style.position,
        bottom: rect.bottom,
        width: rect.width,
      };
    });
    expect(navGeometry.position).toBe('fixed');
    expect(navGeometry.bottom).toBeGreaterThanOrEqual(842);
    expect(navGeometry.width).toBeGreaterThanOrEqual(388);

    // Artwork integrity on Play: Daily banner, Sudoku cover, Hearthside emblem, and header avatar
    await expect(page.locator('[data-art-slot="daily-banner"] img.hs-art-img-daily')).toBeVisible();
    await expect(page.locator('[data-art-slot="sudoku-cover"] img.hs-art-img-cover')).toBeVisible();
    await expect(page.locator('header .hs-emblem-img')).toBeVisible();
    await expectAllVisibleImagesLoaded(page, 'Mobile Play');

    // Navigate all 4 tabs verifying aria-current="page" and 0px horizontal overflow
    for (const tab of [
      'Leaderboards',
      'Family',
      'Settings',
      'Play',
    ] as const satisfies ShellTab[]) {
      await goToTab(page, tab);
      if (tab === 'Family') {
        await page.getByRole('button', { name: '+ Add Local Profile' }).click();
        const addProfileForm = page.getByRole('form', { name: 'Add Local Profile' });
        await expect(addProfileForm.locator('img.hs-avatar-img')).toHaveCount(
          CHARACTER_AVATAR_IDS.length,
        );
        await expectAllVisibleImagesLoaded(page, 'Mobile Family avatar picker');
      }
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
    }

    // Launch Sudoku -> Bottom Tab Bar hides completely for 100dvh gameplay, returns on Back
    await launchStandardSudoku(page, 'Easy');
    await expect(page.getByRole('grid', { name: '9 by 9 Sudoku board' })).toBeVisible();
    await expect(nav).toHaveCount(0);

    const gameOverflow = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(gameOverflow.scrollHeight).toBeLessThanOrEqual(gameOverflow.innerHeight);
    expect(gameOverflow.scrollWidth).toBeLessThanOrEqual(gameOverflow.innerWidth);

    await page.getByRole('button', { name: 'Back to Library' }).click();
    await expect(nav).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Play', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(badResponses).toEqual([]);
  });

  test('renders slim left navigation rail on tablet/desktop (>= 768px) and hides it during Sudoku play', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    const nav = page.getByRole('navigation', { name: 'Primary' });
    await expect(nav).toBeVisible();

    const railGeometry = await nav.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return {
        left: rect.left,
        width: rect.width,
        height: rect.height,
      };
    });
    expect(railGeometry.left).toBeLessThanOrEqual(2);
    expect(railGeometry.width).toBeLessThan(320);
    expect(railGeometry.height).toBeGreaterThanOrEqual(798);
    await expect(nav.locator('.hs-emblem-img')).toBeVisible();
    await expectAllVisibleImagesLoaded(page, 'Desktop Play');

    for (const tab of [
      'Leaderboards',
      'Family',
      'Settings',
      'Play',
    ] as const satisfies ShellTab[]) {
      await goToTab(page, tab);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
    }

    await launchStandardSudoku(page, 'Easy');
    await expect(page.getByRole('grid', { name: '9 by 9 Sudoku board' })).toBeVisible();
    await expect(nav).toHaveCount(0);

    const gameOverflow = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(gameOverflow.scrollHeight).toBeLessThanOrEqual(gameOverflow.innerHeight);

    await page.getByRole('button', { name: 'Back to Library' }).click();
    await expect(nav).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Play', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});
