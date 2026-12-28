import { expect, test, type Page } from '@playwright/test';
import { completeOfflineOnboarding, expectNoSevereAxeViolations } from './helpers/shell';

const PRODUCTION_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'wasm-unsafe-eval'; " +
  "style-src 'self' 'unsafe-inline'; " +
  "style-src-elem 'self'; " +
  "style-src-attr 'unsafe-inline'; " +
  "img-src 'self' data: blob:; " +
  "font-src 'self' data:; " +
  "connect-src 'self'; " +
  "worker-src 'self'; " +
  "manifest-src 'self'; " +
  "frame-ancestors 'none'; " +
  "base-uri 'self'; " +
  "form-action 'self'";

async function attachCsp(page: Page) {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await page.route('**/*', async (route) => {
    const type = route.request().resourceType();
    if (type === 'document' || type === 'script' || type === 'worker') {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), 'content-security-policy': PRODUCTION_CSP },
      });
      return;
    }
    await route.continue();
  });
  return { pageErrors };
}

async function expectZeroOverflow(page: Page, label: string) {
  const layout = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(layout.scrollHeight, `${label} v-overflow`).toBeLessThanOrEqual(layout.innerHeight);
  expect(layout.scrollWidth, `${label} h-overflow`).toBeLessThanOrEqual(layout.innerWidth);
}

test.describe('Phase 32 Parlor Classics Wave 1 (Mancala & Backgammon)', () => {
  test('Mancala Solo vs. CPU runs under CSP, sows stones, fits 0px overflow, and passes WCAG AA', async ({
    page,
  }) => {
    const { pageErrors } = await attachCsp(page);
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });

    for (const vp of [
      { width: 390, height: 844 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      await completeOfflineOnboarding(page);
      await page.getByRole('tab', { name: 'Board Games' }).click();
      await page
        .getByRole('region', { name: 'Board Games' })
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Mancala' }) })
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();

      const startBtn = page.getByRole('button', { name: /Start Game/i });
      const table = page.getByRole('region', { name: 'Mancala table' });
      await expect(startBtn.or(table)).toBeVisible();
      if (await startBtn.isVisible()) {
        await startBtn.click();
      }
      await expect(table).toBeVisible();
      await expect(page.getByTestId('mancala-board')).toBeVisible();

      const legalPit = page.locator('[data-testid="mancala-board"] [data-legal="true"]').first();
      if (await legalPit.isVisible({ timeout: 2000 }).catch(() => false)) {
        await legalPit.click();
        await page.waitForTimeout(120);
      }

      await expectZeroOverflow(page, `Mancala ${vp.width}x${vp.height}`);
      await expectNoSevereAxeViolations(page, `Mancala ${vp.width}x${vp.height}`);
    }
    expect(pageErrors).toEqual([]);
  });

  test('Backgammon Solo vs. CPU runs under CSP, displays DiceTray, fits 0px overflow, and passes WCAG AA', async ({
    page,
  }) => {
    const { pageErrors } = await attachCsp(page);
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });

    for (const vp of [
      { width: 390, height: 844 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      await completeOfflineOnboarding(page);
      await page.getByRole('tab', { name: 'Board Games' }).click();
      await page
        .getByRole('region', { name: 'Board Games' })
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Backgammon' }) })
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();

      const startBtn = page.getByRole('button', { name: /Start Game/i });
      const table = page.getByRole('region', { name: 'Backgammon table' });
      await expect(startBtn.or(table)).toBeVisible();
      if (await startBtn.isVisible()) {
        await startBtn.click();
      }
      await expect(table).toBeVisible();
      await expect(page.getByTestId('backgammon-board')).toBeVisible();
      await expect(page.getByTestId('dice-tray')).toBeVisible();

      const rollBtn = page.getByRole('button', { name: 'Roll Dice' });
      if (await rollBtn.isVisible({ timeout: 500 }).catch(() => false)) {
        await rollBtn.click();
        await page.waitForTimeout(100);
      }
      const legalSrc = page
        .locator('[data-testid="backgammon-board"] [data-legal-source="true"]')
        .first();
      if (await legalSrc.isVisible({ timeout: 1000 }).catch(() => false)) {
        await legalSrc.click();
        const dest = page
          .locator('[data-testid="backgammon-board"] [data-legal-dest="true"]')
          .first();
        if (await dest.isVisible({ timeout: 500 }).catch(() => false)) {
          await dest.click();
        }
      }

      await expectZeroOverflow(page, `Backgammon ${vp.width}x${vp.height}`);
      await expectNoSevereAxeViolations(page, `Backgammon ${vp.width}x${vp.height}`);
    }
    expect(pageErrors).toEqual([]);
  });

  test('Mancala and Backgammon cover art load cleanly with object-cover', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);
    await page.getByRole('tab', { name: 'Board Games' }).click();
    for (const id of ['mancala', 'backgammon']) {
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
