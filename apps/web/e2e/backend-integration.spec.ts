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
  ensureServiceWorkerReady,
  goToTab,
  launchDailyEasy,
  launchStandardSudoku,
  openSettingsTab,
} from './helpers/shell';

test.describe('Phase 4/16 Full-Stack Go Server + Single-Container PWA E2E', () => {
  test.describe.configure({ mode: 'serial' });

  let server: E2EServerHandle;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    server = await startE2EServer();
  });

  test.afterAll(async () => {
    await server?.stop();
  });

  test('supports Guest offline play, v3 Google OIDC sign-in, server puzzles, offline reload, and WCAG 2.1 AA', async ({
    browser,
  }) => {
    // 1. Unauthenticated guest can play offline immediately without signing in.
    const guestContext = await browser.newContext();
    const guestPage = await guestContext.newPage();
    await guestPage.goto(server.serverOrigin);
    await completeOfflineOnboarding(guestPage);
    await launchStandardSudoku(guestPage, 'Easy');
    const guestGrid = guestPage.getByRole('grid', { name: '9 by 9 Sudoku board' });
    await expect(guestGrid).toBeVisible();
    await guestGrid
      .getByRole('gridcell', { name: /, empty/ })
      .first()
      .click();
    await guestPage.getByRole('button', { name: /Enter 5,/ }).click();
    await guestPage.getByRole('button', { name: 'Back to Play' }).click();
    await expect(guestPage.getByRole('region', { name: 'Continue Playing' })).toBeVisible();
    await guestContext.close();

    // 2. Admin signs in via test-auth harness and accesses full server-backed app.
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await signInAndOpenApp(adminPage, server.serverOrigin, {
      email: server.adminEmail,
      name: 'Alex',
    });

    // Verify healthz & server puzzle endpoints return 200 for approved user.
    const healthRes = await adminContext.request.get(`${server.serverOrigin}/api/v1/healthz`);
    expect(healthRes.status()).toBe(200);
    const dailyRes = await adminContext.request.get(
      `${server.serverOrigin}/api/v1/puzzles/daily?date=2026-12-20&difficulty=easy`,
    );
    expect(dailyRes.status()).toBe(200);

    // Pre-approve a second family member via Admin API and verify access.
    await preapproveEmailAsAdmin(adminContext, server.serverOrigin, 'sam@hearthside.test', true);
    const memberContext = await browser.newContext();
    const memberPage = await memberContext.newPage();
    const member = await signInAndOpenApp(memberPage, server.serverOrigin, {
      email: 'sam@hearthside.test',
      name: 'Sam',
    });
    expect(member.status).toBe('approved');
    expect(member.isChild).toBe(true);
    await memberContext.close();

    // 3. Play Daily Easy online, verify Settings 4-theme Axe audit, and reload offline.
    await goToTab(adminPage, 'Settings');
    await openSettingsTab(adminPage, 'Profile & Account');
    await expect(adminPage.getByRole('region', { name: 'Profile Settings' })).toBeVisible();
    await expect(adminPage.getByRole('region', { name: 'Admin Access Control' })).toBeVisible();
    await auditAllFourThemeModes(adminPage, 'Signed-in Settings');

    await goToTab(adminPage, 'Play');
    await ensureServiceWorkerReady(adminPage);
    await launchDailyEasy(adminPage);
    await expect(adminPage.getByRole('grid', { name: '9 by 9 Sudoku board' })).toBeVisible({
      timeout: 20_000,
    });
    await adminContext.setOffline(true);
    await adminPage.reload();
    await expect(adminPage.getByText('Welcome, Alex')).toBeVisible({ timeout: 15_000 });
    await adminContext.close();
  });
});
