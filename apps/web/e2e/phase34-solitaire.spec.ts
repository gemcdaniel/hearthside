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

test.describe('Phase 34 Solo Card Sanctuary (Klondike Solitaire)', () => {
  test('Free Play runs under CSP, fits setup & live viewports, draws, hints, undoes, and passes WCAG AA', async ({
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
      const solCard = page
        .getByRole('region', { name: 'Card Games' })
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Klondike Solitaire' }) });
      await solCard.getByRole('button', { name: /Free Play/i }).click();

      const setup = page.getByTestId('solitaire-setup');
      const table = page.getByTestId('solitaire-table');
      await expect(setup.or(table)).toBeVisible();
      if (await setup.isVisible()) {
        if (vp.width >= 1024) {
          await expectZeroOverflow(page, `Solitaire setup ${vp.width}x${vp.height}`);
        }
        await page.getByRole('button', { name: /(Deal|Resume) Free Play/i }).click();
      }
      await expect(table).toBeVisible();
      await expect(page.getByTestId('solitaire-tableau')).toBeVisible();

      if (vp.width === 390) {
        // Draw from stock and verify moves increments, then Undo restores.
        await page.getByTestId('solitaire-stock').click();
        await expect(page.getByTestId('solitaire-moves')).toContainText('1 moves');
        await page.getByRole('button', { name: 'Hint' }).click();
        await page.waitForTimeout(80);
        await page.getByRole('button', { name: 'Undo' }).click();
        await expect(page.getByTestId('solitaire-moves')).toContainText('0 moves');
      }

      await expectZeroOverflow(page, `Solitaire ${vp.width}x${vp.height}`);
      await expectNoSevereAxeViolations(page, `Solitaire ${vp.width}x${vp.height}`);
    }
    expect(pageErrors).toEqual([]);
  });

  test('Daily Deal launches cleanly under CSP with 0px overflow and passes WCAG AA', async ({
    page,
  }) => {
    const { pageErrors } = await attachCsp(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    const solCard = page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Klondike Solitaire' }) });
    await expect(solCard.getByText('Solo', { exact: true })).toBeVisible();
    await solCard.getByRole('button', { name: /Daily Deal/i }).click();

    await expect(page.getByTestId('solitaire-setup')).toBeVisible();
    await expectZeroOverflow(page, 'Solitaire Daily setup 1280x800');
    await page.getByRole('button', { name: /Play Daily Deal/i }).click();

    await expect(page.getByTestId('solitaire-table')).toBeVisible();
    await expectZeroOverflow(page, 'Solitaire Daily live 1280x800');
    await expectNoSevereAxeViolations(page, 'Solitaire Daily live 1280x800');
    expect(pageErrors).toEqual([]);
  });

  test('Solitaire cover art loads cleanly with object-cover', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);
    const img = page.locator('[data-art-slot="solitaire-cover"] img');
    await expect(img).toBeVisible();
    const info = await img.evaluate((el) => ({
      naturalWidth: (el as HTMLImageElement).naturalWidth,
      objectFit: window.getComputedStyle(el).objectFit,
    }));
    expect(info.naturalWidth).toBeGreaterThan(0);
    expect(info.objectFit).toBe('cover');
  });
});
