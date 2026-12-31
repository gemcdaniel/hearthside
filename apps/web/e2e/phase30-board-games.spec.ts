import { expect, test, type Page } from '@playwright/test';
import {
  auditAllFourThemeModes,
  completeOfflineOnboarding,
  expectNoSevereAxeViolations,
} from './helpers/shell';

const VIEWPORTS = [
  { name: 'mobile 390x844', width: 390, height: 844 },
  { name: 'tablet 820x1180', width: 820, height: 1180 },
  { name: 'desktop 1280x800', width: 1280, height: 800 },
] as const;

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

async function attachCspAndErrorTracking(page: Page): Promise<{
  consoleErrors: string[];
  pageErrors: string[];
}> {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      const locUrl = msg.location().url;
      if (text.includes('502 (Bad Gateway)') && locUrl.includes('/api/')) {
        return;
      }
      // Phase 46 extended TTS clips are queued for synthesis; graceful cue fallback handles 404.
      if (
        text.includes('404 (Not Found)') &&
        (locUrl.includes('/assets/audio/voices/') || text.includes('/assets/audio/voices/'))
      ) {
        return;
      }
      consoleErrors.push(text);
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  await page.route('**/*', async (route) => {
    const resourceType = route.request().resourceType();
    if (resourceType === 'document' || resourceType === 'script' || resourceType === 'worker') {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: {
          ...response.headers(),
          'content-security-policy': PRODUCTION_CSP,
        },
      });
      return;
    }
    await route.continue();
  });
  return { consoleErrors, pageErrors };
}

async function expectZeroOverflow(page: Page, label: string): Promise<void> {
  const layout = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    layout.scrollHeight,
    `${label}: vertical overflow (${layout.scrollHeight} > ${layout.innerHeight})`,
  ).toBeLessThanOrEqual(layout.innerHeight);
  expect(
    layout.scrollWidth,
    `${label}: horizontal overflow (${layout.scrollWidth} > ${layout.innerWidth})`,
  ).toBeLessThanOrEqual(layout.innerWidth);
}

test.describe('Phase 30 Board Games (Connect Four, Checkers, Reversi)', () => {
  test('Connect Four Solo vs. CPU works under production CSP, fits 0px overflow, and passes WCAG AA', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = await attachCspAndErrorTracking(page);
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    await page.getByRole('tab', { name: 'Board Games' }).click();
    await page
      .getByRole('region', { name: 'Board Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Connect Four' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();

    await expect(page.getByTestId('connectfour-setup')).toBeVisible();
    const startBtn = page.getByRole('button', { name: 'Start Game' });
    await startBtn.scrollIntoViewIfNeeded();
    await startBtn.click();

    await expect(page.getByRole('region', { name: 'Connect Four table' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId('connectfour-board')).toBeVisible();

    // If it's our turn, drop into the center column (col 3).
    const centerCell = page.locator(
      '[data-testid="connectfour-board"] button[data-row="5"][data-col="3"]',
    );
    if (await centerCell.isEnabled()) {
      await centerCell.click();
    }

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expectZeroOverflow(page, `Connect Four ${vp.name}`);
    }
    await expectNoSevereAxeViolations(page, 'Connect Four table');
    await auditAllFourThemeModes(page, 'Connect Four table');

    expect(consoleErrors, `console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `page errors: ${pageErrors.join('; ')}`).toEqual([]);
  });

  test('Checkers Solo vs. CPU works under production CSP, fits 0px overflow, and passes WCAG AA', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = await attachCspAndErrorTracking(page);
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    await page.getByRole('tab', { name: 'Board Games' }).click();
    await page
      .getByRole('region', { name: 'Board Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Checkers' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();

    await expect(page.getByTestId('checkers-setup')).toBeVisible();
    const startBtn = page.getByRole('button', { name: 'Start Game' });
    await startBtn.scrollIntoViewIfNeeded();
    await startBtn.click();

    await expect(page.getByRole('region', { name: 'Checkers table' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId('checkers-board')).toBeVisible();

    // Select first movable piece and make a legal move.
    const movable = page
      .locator('[data-testid="checkers-board"] button[data-movable="true"]')
      .first();
    await movable.click();
    const dest = page.locator('[data-testid="checkers-board"] button[data-dest="true"]').first();
    await expect(dest).toBeVisible();
    await dest.click();

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expectZeroOverflow(page, `Checkers ${vp.name}`);
    }
    await expectNoSevereAxeViolations(page, 'Checkers table');
    await auditAllFourThemeModes(page, 'Checkers table');

    expect(consoleErrors, `console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `page errors: ${pageErrors.join('; ')}`).toEqual([]);
  });

  test('Reversi Solo vs. CPU works under production CSP, fits 0px overflow, and passes WCAG AA', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = await attachCspAndErrorTracking(page);
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    await page.getByRole('tab', { name: 'Board Games' }).click();
    await page
      .getByRole('region', { name: 'Board Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Reversi' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();

    await expect(page.getByTestId('reversi-setup')).toBeVisible();
    const startBtn = page.getByRole('button', { name: 'Start Game' });
    await startBtn.scrollIntoViewIfNeeded();
    await startBtn.click();

    await expect(page.getByRole('region', { name: 'Reversi table' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId('reversi-board')).toBeVisible();

    const legal = page.locator('[data-testid="reversi-board"] button[data-legal="true"]').first();
    await expect(legal).toBeVisible();
    await legal.click();

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expectZeroOverflow(page, `Reversi ${vp.name}`);
    }
    await expectNoSevereAxeViolations(page, 'Reversi table');
    await auditAllFourThemeModes(page, 'Reversi table');

    expect(consoleErrors, `console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `page errors: ${pageErrors.join('; ')}`).toEqual([]);
  });
});
