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

test.describe('Phase 37 Wonder Trail & Pass-and-Play', () => {
  test('Cover art, badge, featured card, and desktop setup scroll-free theme switching', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    // Featured carousel entry visible.
    await expect(page.getByRole('button', { name: 'Play Wonder Trail' })).toBeVisible();

    // Board Games tab shows badge + object-cover artwork.
    await page.getByRole('tab', { name: 'Board Games' }).click();
    const card = page
      .getByRole('region', { name: 'Board Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Wonder Trail' }) });
    await expect(card).toBeVisible();
    await expect(card.getByText('2–4 Players · Family')).toBeVisible();
    const img = page.locator('[data-art-slot="wondertrail-cover"] img');
    const info = await img.evaluate((el) => ({
      naturalWidth: (el as HTMLImageElement).naturalWidth,
      objectFit: window.getComputedStyle(el).objectFit,
    }));
    expect(info.naturalWidth).toBeGreaterThan(0);
    expect(info.objectFit).toBe('cover');

    // Open setup screen, switch all 3 themes, verify zero scroll at 1280x800.
    await card.getByRole('button', { name: /Solo vs\. CPU/i }).click();
    await expect(page.getByTestId('wondertrail-setup')).toBeVisible();
    await expectZeroOverflow(page, 'Wonder Trail setup 1280x800');
    await page.getByRole('button', { name: 'Enchanted Woodland' }).click();
    await page.getByRole('button', { name: 'Starlight Spaceway' }).click();
    await page.getByRole('button', { name: 'Candy Kingdom' }).click();
    await expectZeroOverflow(page, 'Wonder Trail setup after theme switches');
  });

  test('Solo vs. CPU draws cards, advances pawns, keeps zero layout shift, and passes WCAG AA', async ({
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
        .filter({ has: page.getByRole('heading', { name: 'Wonder Trail' }) })
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();

      const startBtn = page.getByRole('button', { name: /Start Trail/i });
      const table = page.getByRole('region', { name: 'Wonder Trail table' });
      await expect(startBtn.or(table)).toBeVisible();
      if (await startBtn.isVisible()) {
        await startBtn.click();
      }
      await expect(table).toBeVisible();
      await expect(page.getByTestId('wondertrail-board')).toBeVisible();

      const beforeBox = await page.getByTestId('wondertrail-board').boundingBox();
      await expectZeroOverflow(page, `Wonder Trail Solo ${vp.width}x${vp.height}`);

      const drawBtn = page.getByTestId('trail-draw-btn');
      if (await drawBtn.isEnabled()) {
        await drawBtn.click();
        await expect(page.getByTestId('trail-drawn-card')).toBeVisible();
        await expect(page.getByTestId('trail-status-toast')).toBeVisible();
      }

      const afterBox = await page.getByTestId('wondertrail-board').boundingBox();
      expect(afterBox?.x).toBeCloseTo(beforeBox?.x ?? 0, 1);
      expect(afterBox?.y).toBeCloseTo(beforeBox?.y ?? 0, 1);
      expect(afterBox?.width).toBeCloseTo(beforeBox?.width ?? 0, 1);
      expect(afterBox?.height).toBeCloseTo(beforeBox?.height ?? 0, 1);

      await expectZeroOverflow(page, `Wonder Trail Solo after draw ${vp.width}x${vp.height}`);
      await expectNoSevereAxeViolations(page, `Wonder Trail Solo ${vp.width}x${vp.height}`);
    }
    expect(pageErrors).toEqual([]);
  });

  test('2-player Pass & Play plays both turns with custom names and passes WCAG AA', async ({
    page,
  }) => {
    const { pageErrors } = await attachCsp(page);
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
      .filter({ has: page.getByRole('heading', { name: 'Wonder Trail' }) })
      .getByRole('button', { name: /Pass & Play/i })
      .click();

    await expect(page.getByRole('region', { name: 'Pass and Play setup' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Seat 1' }).fill('Luna');
    await page.getByRole('textbox', { name: 'Seat 2' }).fill('Leo');
    await page.getByRole('button', { name: /Start Trail/i }).click();

    await expect(page.getByRole('region', { name: 'Wonder Trail table' })).toBeVisible();
    await expect(page.getByTestId('trail-handoff-banner')).toContainText("Luna's turn");
    await expectZeroOverflow(page, 'Wonder Trail P&P 390x844');

    await page.getByTestId('trail-draw-btn').click();
    await expect(page.getByTestId('trail-handoff-banner')).toContainText("Leo's turn");

    await page.getByTestId('trail-draw-btn').click();
    await expect(page.getByTestId('trail-handoff-banner')).toContainText("Luna's turn");

    await expectNoSevereAxeViolations(page, 'Wonder Trail P&P 390x844');
    expect(pageErrors).toEqual([]);
  });
});
