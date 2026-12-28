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

test.describe('Phase 33 Parlor Classics Wave 2 (Chess)', () => {
  test('Chess Solo vs. CPU runs under CSP, fits setup & live viewports, plays e2→e4, and passes WCAG AA', async ({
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
        .filter({ has: page.getByRole('heading', { name: 'Chess' }) })
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();

      const startBtn = page.getByRole('button', { name: /Start Game/i });
      const table = page.getByRole('region', { name: 'Chess table' });
      await expect(startBtn.or(table)).toBeVisible();
      if (await startBtn.isVisible()) {
        if (vp.width >= 1024) {
          await expectZeroOverflow(page, `Chess setup ${vp.width}x${vp.height}`);
        }
        await startBtn.click();
      }
      await expect(table).toBeVisible();
      await expect(page.getByTestId('chess-board')).toBeVisible();

      if (vp.width === 390) {
        const e2 = page.locator('[data-testid="chess-board"] [data-square="e2"]');
        if (await e2.isEnabled()) {
          await e2.click();
          const e4 = page.locator('[data-testid="chess-board"] [data-square="e4"]');
          await expect(e4).toHaveAttribute('data-legal-dest', 'true');
          await e4.click();
          await page.waitForTimeout(150);
        }
      }

      await expectZeroOverflow(page, `Chess ${vp.width}x${vp.height}`);
      await expectNoSevereAxeViolations(page, `Chess ${vp.width}x${vp.height}`);
    }
    expect(pageErrors).toEqual([]);
  });

  test('Chess cover art loads cleanly with object-cover', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);
    await page.getByRole('tab', { name: 'Board Games' }).click();
    const img = page.locator('[data-art-slot="chess-cover"] img');
    await expect(img).toBeVisible();
    const info = await img.evaluate((el) => ({
      naturalWidth: (el as HTMLImageElement).naturalWidth,
      objectFit: window.getComputedStyle(el).objectFit,
    }));
    expect(info.naturalWidth).toBeGreaterThan(0);
    expect(info.objectFit).toBe('cover');
  });
});
