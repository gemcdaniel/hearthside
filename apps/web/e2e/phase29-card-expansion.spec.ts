import { expect, test, type Page } from '@playwright/test';
import {
  auditAllFourThemeModes,
  completeOfflineOnboarding,
  expectNoSevereAxeViolations,
} from './helpers/shell';

const VIEWPORTS = [
  { name: 'mobile 390x844', width: 390, height: 844 },
  { name: 'desktop 1280x800', width: 1280, height: 800 },
] as const;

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

async function attachProductionCspAndErrorTracking(page: Page): Promise<{
  consoleErrors: string[];
  pageErrors: string[];
}> {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // vite preview proxies /api/* to 127.0.0.1:8080; ignore expected 502 when testing offline without a backend.
      if (text.includes('502 (Bad Gateway)') && msg.location().url.includes('/api/')) {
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

test.describe('Phase 29 Card Room Expansion (Cribbage & Rummy 500)', () => {
  test('Cribbage Solo vs. CPU works under production CSP, persists on reload, fits 0px overflow, and passes WCAG AA', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = await attachProductionCspAndErrorTracking(page);
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Cribbage' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();

    await expect(page.getByTestId('cribbage-setup')).toBeVisible();
    const dealBtn = page.getByRole('button', { name: 'Deal Cards' });
    await dealBtn.scrollIntoViewIfNeeded();
    await dealBtn.click();

    await expect(page.getByRole('region', { name: 'Cribbage table' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId('cribbage-pegboard')).toBeVisible();
    await expect(page.getByTestId('cribbage-peg-count')).toContainText('Count: 0 / 31');

    // Select 2 cards and send to the crib, verifying transition past crib_discard.
    const handButtons = page.locator('.hs-ct-hand button.hs-ct-card');
    await expect(handButtons).toHaveCount(6);
    await handButtons.nth(0).click();
    await handButtons.nth(1).click();
    const sendBtn = page.getByRole('button', { name: 'Send 2/2 to Crib' });
    await expect(sendBtn).toBeEnabled();
    await sendBtn.click();
    await expect(sendBtn).toHaveCount(0, { timeout: 10_000 });

    // Reload and verify in-progress Solo save resumes directly to the table.
    await page.reload();
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Cribbage' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await expect(page.getByRole('region', { name: 'Cribbage table' })).toBeVisible({
      timeout: 20_000,
    });

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expectZeroOverflow(page, `Cribbage ${vp.name}`);
    }
    await expectNoSevereAxeViolations(page, 'Cribbage table');
    await auditAllFourThemeModes(page, 'Cribbage table');

    expect(consoleErrors, `unexpected console.error: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `unexpected pageerror: ${pageErrors.join('; ')}`).toEqual([]);
  });

  test('Rummy 500 Solo vs. CPU works under production CSP, persists on reload, fits 0px overflow, and passes WCAG AA', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = await attachProductionCspAndErrorTracking(page);
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Rummy 500' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();

    await expect(page.getByTestId('rummy500-setup')).toBeVisible();
    await page.getByRole('button', { name: 'Off', exact: true }).click();
    await expect(page.getByRole('button', { name: /On \(25 pts\)/ })).toBeVisible();
    const dealBtn = page.getByRole('button', { name: 'Deal Cards' });
    await dealBtn.scrollIntoViewIfNeeded();
    await dealBtn.click();

    await expect(page.getByRole('region', { name: 'Rummy 500 table' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId('fanned-discard-pile')).toBeVisible();

    // If it's the human's draw turn, draw from stock and discard the rightmost card (unobscured in 14-card fan).
    const stockBtn = page.getByRole('button', { name: 'Draw from stock pile' });
    if (await stockBtn.isEnabled()) {
      await stockBtn.click();
      const lastCard = page.locator('.hs-ct-hand button.hs-ct-card').last();
      await lastCard.click();
      await page.getByRole('button', { name: 'Discard', exact: true }).click();
    }

    // Reload and verify in-progress Solo save resumes directly to the table.
    await page.reload();
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Rummy 500' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await expect(page.getByRole('region', { name: 'Rummy 500 table' })).toBeVisible({
      timeout: 20_000,
    });

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expectZeroOverflow(page, `Rummy 500 ${vp.name}`);
    }
    await expectNoSevereAxeViolations(page, 'Rummy 500 table');
    await auditAllFourThemeModes(page, 'Rummy 500 table');

    expect(consoleErrors, `unexpected console.error: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `unexpected pageerror: ${pageErrors.join('; ')}`).toEqual([]);
  });
});
