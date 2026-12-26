import { expect, test } from '@playwright/test';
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

async function expectZeroOverflowAndHiddenNav(
  page: import('@playwright/test').Page,
  label: string,
): Promise<void> {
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

test.describe('Phase 15 Crowns E2E & WCAG 2.1 AA Suite', () => {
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

  test('solo Crowns 6x6 gameplay, conflict detection, undo, 100dvh zero-scroll, reload persistence, and 4-theme Axe audit', async ({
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
    const crownsCard = gamesRegion
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Crowns' }) });
    await crownsCard.getByRole('button', { name: /^Easy \(6×6\)/ }).click();

    await expect(page.getByRole('grid', { name: 'Crowns 6 by 6 board' })).toBeVisible({
      timeout: 15_000,
    });
    await expectZeroOverflowAndHiddenNav(page, 'Crowns 6x6 Mobile');

    // Audit all 4 theme x mode variants on active Crowns board.
    await auditAllFourThemeModes(page, 'Crowns Board Mobile');

    // Place two adjacent crowns to verify conflict detection & warning.
    const c00 = page.getByTestId('crowns-cell-0-0');
    const c01 = page.getByTestId('crowns-cell-0-1');
    await c00.focus();
    await c00.press('c');
    await c01.focus();
    await c01.press('c');
    await expect(c00).toHaveAttribute('aria-label', /conflict/);
    await expect(c01).toHaveAttribute('aria-label', /conflict/);

    // Undo removes the conflicting second crown.
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(c01).toHaveAttribute('data-state', 'empty');
    await expect(c00).not.toHaveAttribute('aria-label', /conflict/);

    // Desktop zero-scroll check.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectZeroOverflowAndHiddenNav(page, 'Crowns 6x6 Desktop');

    // Reload and resume to verify IndexedDB persistence.
    await page.reload();
    const continueRegion = page.getByRole('region', { name: 'Continue Playing' });
    await expect(continueRegion).toBeVisible({ timeout: 10_000 });
    await continueRegion
      .getByRole('button', { name: /Resume/i })
      .first()
      .click();
    await expect(page.getByTestId('crowns-cell-0-0')).toHaveAttribute('data-state', 'crown', {
      timeout: 15_000,
    });

    await context.close();
  });

  test('Crowns Leaderboards tab 4-theme Axe audit & two-player H2H Crowns race', async ({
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

    await signInAndOpenApp(hostPage, serverOrigin, {
      email: server.adminEmail,
      name: 'HostA',
    });

    // Audit Crowns Leaderboards tab across all 4 theme x mode variants.
    await goToTab(hostPage, 'Leaderboards');
    await hostPage.getByRole('tab', { name: 'Crowns' }).click();
    await expect(hostPage.getByText(/Daily Crowns/)).toBeVisible();
    await auditAllFourThemeModes(hostPage, 'Crowns Leaderboards Tab');

    await preapproveEmailAsAdmin(hostCtx, serverOrigin, 'cr-guest@hearthside.test', false);
    await signInAndOpenApp(guestPage, serverOrigin, {
      email: 'cr-guest@hearthside.test',
      name: 'GuestB',
    });

    // Host creates a Crowns Easy (6x6) H2H room from Play.
    await goToTab(hostPage, 'Play');
    await hostPage.getByRole('button', { name: 'Host Race' }).click();
    await hostPage.getByRole('button', { name: 'Crowns', exact: true }).click();
    await hostPage
      .getByRole('group', { name: 'Host race board size' })
      .getByRole('button', { name: 'Easy (6×6)', exact: true })
      .click();
    await hostPage.getByRole('button', { name: 'Create Room' }).click();

    await expect(hostPage.getByRole('heading', { name: 'Crowns Race Room' })).toBeVisible({
      timeout: 10_000,
    });
    const roomCode = (await hostPage.getByTestId('h2h-room-code').textContent())?.trim() ?? '';
    expect(roomCode.length).toBeGreaterThanOrEqual(6);

    // Audit H2H Lobby across all 4 theme x mode variants.
    await auditAllFourThemeModes(hostPage, 'Crowns H2H Lobby');

    // Guest joins via Open Family Races.
    await goToTab(guestPage, 'Play');
    await guestPage.getByRole('button', { name: 'Refresh', exact: true }).click();
    await guestPage
      .getByRole('list', { name: 'Open family races' })
      .getByRole('button', { name: 'Join', exact: true })
      .first()
      .click();
    await expect(guestPage.getByRole('heading', { name: 'Crowns Race Room' })).toBeVisible({
      timeout: 10_000,
    });

    // Guest readies up, Host starts the race.
    await guestPage.getByRole('button', { name: 'Ready' }).click();
    await expect(hostPage.getByRole('button', { name: /Start Race/i })).toBeEnabled({
      timeout: 5_000,
    });
    await hostPage.getByRole('button', { name: /Start Race/i }).click();

    // Wait for both boards after 3-2-1 countdown.
    await expect(hostPage.getByRole('grid', { name: 'Crowns 6 by 6 board' })).toBeVisible({
      timeout: 10_000,
    });
    await expect(guestPage.getByRole('grid', { name: 'Crowns 6 by 6 board' })).toBeVisible({
      timeout: 10_000,
    });
    await expectZeroOverflowAndHiddenNav(guestPage, 'H2H Crowns Mobile');
    await expectZeroOverflowAndHiddenNav(hostPage, 'H2H Crowns Desktop');

    // Host places 1 valid crown; Guest sees live spoiler-free Opponent Strip update.
    const hc00 = hostPage.getByTestId('crowns-cell-0-0');
    await hc00.focus();
    await hc00.press('c');
    const strip = guestPage.getByTestId('h2h-opponent-strip');
    await expect(strip).toBeVisible();
    await expect(strip).toContainText('1/6 crowns');

    // Audit active H2H Crowns board across all 4 theme x mode variants.
    await auditAllFourThemeModes(hostPage, 'H2H Crowns Board');

    await hostCtx.close();
    await guestCtx.close();
  });
});
