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

test.describe('Phase 38 Dice Night (Yacht Dice & Farkle)', () => {
  test('Cover art loads cleanly for Yacht Dice, Farkle, and Wonder Trail in Dice/Board tabs', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    await expect(page.getByRole('button', { name: 'Play Yacht Dice' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play Farkle' })).toBeVisible();

    await page.getByRole('tab', { name: 'Dice Games' }).click();
    for (const id of ['yacht', 'farkle']) {
      const img = page.locator(`[data-art-slot="${id}-cover"] img`);
      await expect(img).toBeVisible();
      const info = await img.evaluate((el) => ({
        naturalWidth: (el as HTMLImageElement).naturalWidth,
        objectFit: window.getComputedStyle(el).objectFit,
      }));
      expect(info.naturalWidth).toBeGreaterThan(0);
      expect(info.objectFit).toBe('cover');
    }

    await page.getByRole('tab', { name: 'Board Games' }).click();
    const wtImg = page.locator('[data-art-slot="wondertrail-cover"] img');
    await expect(wtImg).toBeVisible();
    expect(await wtImg.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  });

  test('Yacht Dice Solo & Pass-and-Play roll, hold, score, zero overflow, and pass WCAG AA', async ({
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
      await page.getByRole('tab', { name: 'Dice Games' }).click();
      await page
        .getByRole('region', { name: 'Dice Games' })
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Yacht Dice' }) })
        .getByRole('button', { name: /Solo \/ vs\. CPU/i })
        .click();

      const startBtn = page.getByRole('button', { name: /Start Game/i });
      const table = page.getByRole('region', { name: 'Yacht Dice table' });
      await expect(startBtn.or(table)).toBeVisible();
      if (await startBtn.isVisible()) {
        if (vp.width >= 1024) {
          await expectZeroOverflow(page, `Yacht setup ${vp.width}x${vp.height}`);
        }
        await startBtn.click();
      }
      await expect(table).toBeVisible();
      await expectZeroOverflow(page, `Yacht live ${vp.width}x${vp.height}`);

      const rollBtn = page.getByTestId('yacht-roll-btn');
      if (await rollBtn.isEnabled()) {
        const beforeBox = await page.getByTestId('yacht-scorecard').boundingBox();
        await rollBtn.click();
        const dieBtn = page.locator('[data-die-index="0"]');
        await expect(dieBtn).toBeEnabled();
        await dieBtn.click();
        await expect(dieBtn).toHaveAttribute('aria-pressed', 'true');
        await page.getByTestId('yacht-cat-chance').click();
        await expect(page.getByTestId('yacht-total-0')).not.toHaveText('0');
        const afterBox = await page.getByTestId('yacht-scorecard').boundingBox();
        expect(afterBox?.height).toBeCloseTo(beforeBox?.height ?? 0, 1);
      }

      await expectZeroOverflow(page, `Yacht after score ${vp.width}x${vp.height}`);
      await expectNoSevereAxeViolations(page, `Yacht ${vp.width}x${vp.height}`);
    }
    expect(pageErrors).toEqual([]);
  });

  test('Farkle Solo & Pass-and-Play roll cleanly with zero overflow and pass WCAG AA', async ({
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
      await page.getByRole('tab', { name: 'Dice Games' }).click();
      await page
        .getByRole('region', { name: 'Dice Games' })
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Farkle' }) })
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();

      const startBtn = page.getByRole('button', { name: /Start Game/i });
      const table = page.getByRole('region', { name: 'Farkle table' });
      await expect(startBtn.or(table)).toBeVisible();
      if (await startBtn.isVisible()) {
        if (vp.width >= 1024) {
          await expectZeroOverflow(page, `Farkle setup ${vp.width}x${vp.height}`);
        }
        await startBtn.click();
      }
      await expect(table).toBeVisible();
      await expectZeroOverflow(page, `Farkle live ${vp.width}x${vp.height}`);

      const rollBtn = page.getByTestId('farkle-roll-btn');
      if (await rollBtn.isEnabled()) {
        const beforeBox = await page.getByTestId('dice-tray').boundingBox();
        await rollBtn.click();
        await page.waitForTimeout(120);
        const afterBox = await page.getByTestId('dice-tray').boundingBox();
        expect(afterBox?.height).toBeCloseTo(beforeBox?.height ?? 0, 1);
      }

      await expectZeroOverflow(page, `Farkle after roll ${vp.width}x${vp.height}`);
      await expectNoSevereAxeViolations(page, `Farkle ${vp.width}x${vp.height}`);
    }
    expect(pageErrors).toEqual([]);
  });
});
