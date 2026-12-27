import { expect, test, type Page } from '@playwright/test';
import { startE2EServer, type E2EServerHandle } from './helpers/server';
import {
  auditAllFourThemeModes,
  completeOfflineOnboarding,
  goToTab,
  openSettingsTab,
} from './helpers/shell';

const VIEWPORTS = [
  { name: 'mobile 390x844', width: 390, height: 844 },
  { name: 'tablet 820x1180', width: 820, height: 1180 },
  { name: 'desktop 1280x800', width: 1280, height: 800 },
  { name: 'desktop 1440x900', width: 1440, height: 900 },
] as const;

const TABLE_THEMES = ['classic_felt', 'navy_linen', 'warm_terracotta', 'cabin_wood'] as const;

async function expectZeroOverflow(page: Page, label: string): Promise<void> {
  await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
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

test.describe('Phase 24 Card Table Polish, Compass Seating & Themes E2E', () => {
  test.describe.configure({ mode: 'serial' });

  let server: E2EServerHandle;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    server = await startE2EServer();
    serverOrigin = server.serverOrigin;
  });

  test.afterAll(async () => {
    await server?.stop();
  });

  test('Settings Tabletop & Themes persist across reload and reflect on 2p Gin Rummy across viewports', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });

    await page.goto('/');
    await completeOfflineOnboarding(page);
    await goToTab(page, 'Settings');
    await page.getByLabel(/Holiday Themes/).selectOption('halloween');
    await openSettingsTab(page, 'Card Decks & Tabletop');
    await expect(page.getByRole('button', { name: /Classic Ivory/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Crisp High-Contrast/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Royal Hearth/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Midnight Gilded/ })).toBeVisible();
    await page.getByRole('button', { name: 'Navy Linen' }).click();
    await page.getByRole('button', { name: 'Midnight Star' }).click();
    await page.getByRole('button', { name: /Crisp High-Contrast/ }).click();

    const applied = await page.evaluate(() => ({
      tableTheme: document.documentElement.dataset.tableTheme,
      cardBack: document.documentElement.dataset.cardBack,
      cardFace: document.documentElement.dataset.cardFace,
      holidayTheme: document.documentElement.dataset.holidayTheme,
    }));
    expect(applied).toEqual({
      tableTheme: 'navy_linen',
      cardBack: 'midnight_star',
      cardFace: 'crisp_contrast',
      holidayTheme: 'halloween',
    });

    // Wait briefly for async IndexedDB settings write before reload.
    await page.waitForTimeout(150);

    // Reload and verify persistence.
    await page.reload();
    await completeOfflineOnboarding(page);
    const persisted = await page.evaluate(() => ({
      tableTheme: document.documentElement.dataset.tableTheme,
      cardBack: document.documentElement.dataset.cardBack,
      cardFace: document.documentElement.dataset.cardFace,
      holidayTheme: document.documentElement.dataset.holidayTheme,
    }));
    expect(persisted).toEqual(applied);

    // Launch 2p Gin Rummy and verify North compass seat, Midnight Star fan, and 3-viewport zero scroll.
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Gin Rummy' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();

    await expect(page.getByRole('region', { name: 'Gin Rummy table' })).toBeVisible({
      timeout: 20_000,
    });
    const northSlot = page.locator('[data-compass-seat="north"]');
    await expect(northSlot).toBeVisible();
    await expect(northSlot.locator('.hs-ct-opp-fan')).toHaveAttribute('data-orientation', 'north');
    await expect(northSlot.locator('[data-card-back="midnight_star"]').first()).toBeVisible();
    await expect(
      page.locator('.hs-ct-hand-wrap [data-card-face="crisp_contrast"]').first(),
    ).toBeVisible();
    await expect(page.locator('.hs-ct-shell[data-table-theme="navy_linen"]')).toBeVisible();

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expectZeroOverflow(page, `Gin Rummy ${vp.name}`);
    }

    await context.close();
  });

  test('4p Hearts & Spades render West/North/East compass fans with zero overflow across 3 viewports', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });

    await page.goto('/');
    await completeOfflineOnboarding(page);

    // Launch 4p Hearts (13 cards each).
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Hearts' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();
    await expect(page.getByRole('region', { name: 'Hearts table' })).toBeVisible({
      timeout: 20_000,
    });

    for (const pos of ['west', 'north', 'east'] as const) {
      const slot = page.locator(`[data-compass-seat="${pos}"]`);
      await expect(slot).toBeVisible();
      await expect(slot.locator('.hs-ct-opp-fan')).toHaveAttribute('data-hand-count', '13');
    }
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expectZeroOverflow(page, `Hearts 13-card ${vp.name}`);
    }

    // Exit and launch 4p Spades.
    await page.getByRole('button', { name: 'Exit' }).click();
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Spades' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();
    await expect(page.getByRole('region', { name: 'Spades table' })).toBeVisible({
      timeout: 20_000,
    });

    for (const pos of ['west', 'north', 'east'] as const) {
      await expect(page.locator(`[data-compass-seat="${pos}"]`)).toBeVisible();
    }
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expectZeroOverflow(page, `Spades 13-card ${vp.name}`);
    }

    await context.close();
  });

  test('all 4 tableTheme palettes pass WCAG 2.1 AA across all 4 base theme/mode combos', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });

    await page.goto('/');
    await completeOfflineOnboarding(page);
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Spades' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();
    await expect(page.getByRole('region', { name: 'Spades table' })).toBeVisible({
      timeout: 20_000,
    });

    for (const tableTheme of TABLE_THEMES) {
      await page.evaluate((theme) => {
        document.documentElement.dataset.tableTheme = theme;
        const shell = document.querySelector('.hs-ct-shell');
        if (shell instanceof HTMLElement) {
          shell.dataset.tableTheme = theme;
        }
      }, tableTheme);
      await auditAllFourThemeModes(page, `Table ${tableTheme}`);
    }

    await context.close();
  });

  test('mobile 390x844 card game setup screens scroll cleanly to Deal Cards and launch zero-overflow tabletop', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });

    await page.goto('/');
    await completeOfflineOnboarding(page);

    for (const game of [
      { title: 'Go Fish', tableName: 'Go Fish table', screenClass: '.hs-gf-screen' },
      { title: 'Crazy Eights', tableName: 'Crazy Eights table', screenClass: '.hs-ce-screen' },
    ] as const) {
      await page
        .getByRole('region', { name: 'Card Games' })
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: game.title }) })
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();

      const setupScreen = page.locator(game.screenClass);
      await expect(setupScreen).toBeVisible();

      // Verify setup screen allows scrolling (never locked by overflow: hidden).
      const overflowY = await setupScreen.evaluate((el) => getComputedStyle(el).overflowY);
      expect(overflowY, `${game.title} setup must scroll vertically`).toBe('auto');

      const dealBtn = page.getByRole('button', { name: 'Deal Cards' });
      await dealBtn.scrollIntoViewIfNeeded();
      await expect(dealBtn).toBeInViewport();
      await dealBtn.click();

      await expect(page.getByRole('region', { name: game.tableName })).toBeVisible({
        timeout: 20_000,
      });
      await expectZeroOverflow(page, `${game.title} mobile 390x844`);

      await page.getByRole('button', { name: 'Exit' }).click();
    }

    await context.close();
  });
});
