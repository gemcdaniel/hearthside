import { expect, test, type Page } from '@playwright/test';
import { startE2EServer, type E2EServerHandle } from './helpers/server';
import {
  auditAllFourThemeModes,
  completeOfflineOnboarding,
  goToTab,
  openSettingsTab,
} from './helpers/shell';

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

test.describe('Phase 25 Card Choreography, Foley Audio & Reduced Motion E2E', () => {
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

  test('Settings Sound & Music persist across reload and in-table quick mute popover passes 4-theme Axe', async ({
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
    await openSettingsTab(page, 'Sound, Music & Voices');

    await expect(page.locator('#hs-ambient-track-select option')).toHaveCount(5);
    await expect(page.getByText(/Holiday Override Active:/i)).toBeVisible();
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Stop Preview', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Stop Preview', exact: true }).click();

    await page.getByLabel('Ambient Track').selectOption('parlor_ragtime');
    await page.getByLabel('Holiday Music').selectOption('off');
    await expect(page.getByText(/Holiday Override Active:/i)).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Background music' }).check();
    await auditAllFourThemeModes(page, 'Settings Sound & Music');

    await page.reload();
    await completeOfflineOnboarding(page);
    await goToTab(page, 'Settings');
    await openSettingsTab(page, 'Sound, Music & Voices');
    await expect(page.getByLabel('Ambient Track')).toHaveValue('parlor_ragtime');
    await expect(page.getByLabel('Holiday Music')).toHaveValue('off');
    await expect(page.getByRole('checkbox', { name: 'Background music' })).toBeChecked();

    // Launch Crazy Eights and test in-table quick audio popover.
    await goToTab(page, 'Play');
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Crazy Eights' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();
    await expect(page.getByRole('region', { name: 'Crazy Eights table' })).toBeVisible({
      timeout: 20_000,
    });
    await expectZeroOverflow(page, 'Crazy Eights mobile 390x844 w/ audio button');

    await page.getByRole('button', { name: 'Audio settings' }).click();
    await expect(page.getByRole('menu', { name: 'Quick audio controls' })).toBeVisible();
    await page.getByRole('menuitemcheckbox', { name: 'SFX: On' }).click();
    await expect(page.getByRole('menuitemcheckbox', { name: 'SFX: Off' })).toBeVisible();
    await auditAllFourThemeModes(page, 'In-Table Audio Popover');

    await context.close();
  });

  test('choreography leaves zero stuck overlays and respects prefers-reduced-motion: reduce', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await completeOfflineOnboarding(page);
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

    // Reduced motion: zero flying card overlays mounted.
    await expect(page.locator('.hs-ct-flight-card')).toHaveCount(0);
    await expectZeroOverflow(page, 'Hearts reduced-motion mobile 390x844');
    expect(errors).toEqual([]);

    await context.close();
  });
});
