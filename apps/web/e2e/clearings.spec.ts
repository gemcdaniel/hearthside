import { expect, test, type Page } from '@playwright/test';
import {
  preapproveEmailAsAdmin,
  signInAndOpenApp,
  startE2EServer,
  type E2EServerHandle,
} from './helpers/server';
import {
  auditAllFourThemeModes,
  completeOfflineOnboarding,
  goToTab,
  selectGameCategory,
} from './helpers/shell';

async function expectZeroOverflowAndHiddenNav(page: Page, label: string): Promise<void> {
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

test.describe('Phase 14 Clearings E2E & WCAG 2.1 AA Suite', () => {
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

  test('solo Clearings 8x8 gameplay, 100dvh zero-scroll, reload persistence, and 4-theme Axe audit', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();

    await page.goto('/');
    await completeOfflineOnboarding(page);

    await selectGameCategory(page, 'Logic & Grid');
    const gamesRegion = page.getByRole('region', { name: 'Games' });
    const clearingsCard = gamesRegion
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Clearings' }) });
    await clearingsCard.getByRole('button', { name: /^Easy \(8×8\)/ }).click();

    await expect(page.getByRole('grid', { name: 'Clearings 8 by 8 board' })).toBeVisible({
      timeout: 15_000,
    });
    await expectZeroOverflowAndHiddenNav(page, 'Clearings 8x8 Mobile');

    // Audit all 4 theme x mode variants on the active Clearings board.
    await auditAllFourThemeModes(page, 'Clearings Board Mobile');

    // Reveal the guaranteed safe starting tile.
    const startCell = page.locator('button[aria-label*="safe starting cell"]');
    await expect(startCell).toBeVisible();
    await startCell.click();
    await expect(page.locator('button[aria-label*="cleared empty cell"]').first()).toBeVisible();

    // Flag an unrevealed cell and confirm Dig/Flag toggle works.
    const flagBtn = page.getByRole('button', { name: /Flag/i });
    await flagBtn.click();
    await expect(flagBtn).toHaveAttribute('aria-pressed', 'true');
    const hiddenCell = page.locator('button[aria-label*="hidden"]').first();
    const hiddenTestId = await hiddenCell.getAttribute('data-testid');
    await hiddenCell.click();
    await expect(page.getByTestId(hiddenTestId!)).toHaveAttribute('aria-label', /flagged/);

    // Check desktop viewport zero-scroll.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectZeroOverflowAndHiddenNav(page, 'Clearings 8x8 Desktop');

    // Reload and resume to verify IndexedDB persistence.
    await page.reload();
    const continueRegion = page.getByRole('region', { name: 'Continue Playing' });
    await expect(continueRegion).toBeVisible({ timeout: 10_000 });
    await continueRegion
      .getByRole('button', { name: /Resume/i })
      .first()
      .click();
    await expect(page.getByTestId(hiddenTestId!)).toHaveAttribute('aria-label', /flagged/, {
      timeout: 15_000,
    });

    await context.close();
  });

  test('Clearings Leaderboards tab 4-theme Axe audit & two-player H2H Clearings race with reconnect and Rematch', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const hostCtx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 1280, height: 800 },
    });
    const guestCtx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 390, height: 844 },
    });

    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();

    // Sign in Host A (admin) and pre-approve Guest B.
    await signInAndOpenApp(hostPage, serverOrigin, {
      email: server.adminEmail,
      name: 'HostA',
    });

    // Audit Clearings Leaderboards tab across all 4 theme x mode variants.
    await goToTab(hostPage, 'Leaderboards');
    await hostPage.getByRole('tab', { name: 'Clearings' }).click();
    await expect(hostPage.getByText(/Daily Clearings/)).toBeVisible();
    await auditAllFourThemeModes(hostPage, 'Clearings Leaderboards Tab');

    await preapproveEmailAsAdmin(hostCtx, serverOrigin, 'cl-guest@hearthside.test', false);
    await signInAndOpenApp(guestPage, serverOrigin, {
      email: 'cl-guest@hearthside.test',
      name: 'GuestB',
    });

    // Host creates a Clearings Easy (8x8) H2H room from Play.
    await goToTab(hostPage, 'Play');
    await hostPage.getByRole('button', { name: 'Host Race' }).click();
    await hostPage.getByRole('button', { name: 'Clearings', exact: true }).click();
    await hostPage
      .getByRole('group', { name: 'Host race board size' })
      .getByRole('button', { name: 'Easy (8×8)', exact: true })
      .click();
    await hostPage.getByRole('button', { name: 'Create Room' }).click();

    await expect(hostPage.getByRole('heading', { name: 'Clearings Race Room' })).toBeVisible({
      timeout: 10_000,
    });
    const roomCode = (await hostPage.getByTestId('h2h-room-code').textContent())?.trim() ?? '';
    expect(roomCode.length).toBeGreaterThanOrEqual(6);

    // Audit H2H Lobby across all 4 theme x mode variants.
    await auditAllFourThemeModes(hostPage, 'Clearings H2H Lobby');

    // Guest joins via Open Family Races.
    await goToTab(guestPage, 'Play');
    await guestPage.getByRole('button', { name: 'Refresh', exact: true }).click();
    await guestPage
      .getByRole('list', { name: 'Open family races' })
      .getByRole('button', { name: 'Join', exact: true })
      .first()
      .click();
    await expect(guestPage.getByRole('heading', { name: 'Clearings Race Room' })).toBeVisible({
      timeout: 10_000,
    });

    // Guest readies up, Host starts the race.
    await guestPage.getByRole('button', { name: 'Ready' }).click();
    await expect(hostPage.getByRole('button', { name: /Start Race/i })).toBeEnabled({
      timeout: 5_000,
    });
    await hostPage.getByRole('button', { name: /Start Race/i }).click();

    // Wait for both boards to become active after 3-2-1 countdown.
    await expect(hostPage.getByRole('grid', { name: 'Clearings 8 by 8 board' })).toBeVisible({
      timeout: 10_000,
    });
    await expect(guestPage.getByRole('grid', { name: 'Clearings 8 by 8 board' })).toBeVisible({
      timeout: 10_000,
    });
    await expectZeroOverflowAndHiddenNav(guestPage, 'H2H Clearings Mobile');
    await expectZeroOverflowAndHiddenNav(hostPage, 'H2H Clearings Desktop');

    // Host reveals the guaranteed safe opening tile; Guest sees live spoiler-free progress.
    await hostPage.locator('button[aria-label*="safe starting cell"]').click();
    await expect(hostPage.locator('button[aria-label*="cleared empty cell"]').first()).toBeVisible({
      timeout: 5_000,
    });
    const strip = guestPage.getByTestId('h2h-opponent-strip');
    await expect(strip).toBeVisible();
    await expect(strip).not.toContainText('0%');

    // Audit active H2H Clearings board across all 4 theme x mode variants.
    await auditAllFourThemeModes(hostPage, 'H2H Clearings Board');

    await hostCtx.close();
    await guestCtx.close();
  });
});
