import { expect, test } from '@playwright/test';
import {
  preapproveEmailAsAdmin,
  signInAndOpenApp,
  startE2EServer,
  testLogin,
  type E2EServerHandle,
} from './helpers/server';
import {
  auditAllFourThemeModes,
  completeOfflineOnboarding,
  ensureServiceWorkerReady,
  goToTab,
  launchStandardSudoku,
  openSettingsTab,
} from './helpers/shell';

test.describe('Phase 16 v3.0.0 Accounts, Just Play, Admin & Avatar Switcher E2E', () => {
  test.describe.configure({ mode: 'serial' });

  let server: E2EServerHandle;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    server = await startE2EServer();
  });

  test.afterAll(async () => {
    await server?.stop();
  });

  test('Sign-In Gate hides email/password forms, audits 4 themes, and Just Play offline guest mode persists across reload', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    try {
      await page.goto(server.serverOrigin);
      await expect(page.getByRole('heading', { name: 'Welcome to Hearthside' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByRole('link', { name: 'Sign in with Google' })).toHaveAttribute(
        'href',
        '/api/v1/auth/oidc/start',
      );
      await expect(page.getByRole('button', { name: 'Just Play (Offline)' })).toBeVisible();
      // Zero legacy email/password inputs
      await expect(page.locator('input[type="password"]')).toHaveCount(0);
      await expect(page.locator('input[type="email"]')).toHaveCount(0);

      await auditAllFourThemeModes(page, 'Sign-In Gate');

      // Enter Just Play (Offline) guest mode
      await completeOfflineOnboarding(page);
      const nav = page.getByRole('navigation', { name: 'Primary' });
      await expect(nav.getByRole('button', { name: 'Leaderboards' })).toHaveCount(0);
      await expect(nav.getByRole('button', { name: 'Family' })).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Head-to-Head Race' })).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Family Word Challenges' })).toHaveCount(0);

      // Play a Sudoku move and verify persistence across reload
      await launchStandardSudoku(page, 'Easy');
      const grid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
      await expect(grid).toBeVisible();
      const firstEmpty = grid.getByRole('gridcell', { name: /, empty/ }).first();
      const emptyLabel = (await firstEmpty.getAttribute('aria-label')) ?? '';
      const coordMatch = /Row \d+, Column \d+/.exec(emptyLabel)?.[0] ?? 'Row 1, Column 1';
      await firstEmpty.click();
      await page.getByRole('button', { name: /Enter 5,/ }).click();
      await expect(grid.getByRole('gridcell', { name: new RegExp(coordMatch) })).toContainText('5');
      await page.getByRole('button', { name: 'Back to Play' }).click();

      await page.reload();
      await expect(page.getByText('Welcome, Guest')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('region', { name: 'Continue Playing' })).toBeVisible();
      await launchStandardSudoku(page, 'Easy');
      await expect(
        page.getByRole('grid', { name: '9 by 9 Sudoku board' }).getByRole('gridcell', {
          name: new RegExp(coordMatch),
        }),
      ).toContainText('5');

      // Settings exposes Sign in with Google upgrade card
      await page.getByRole('button', { name: 'Back to Play' }).click();
      await goToTab(page, 'Settings');
      await openSettingsTab(page, 'Profile & Account');
      const signInCard = page.getByRole('region', { name: 'Sign in with Google' });
      await expect(signInCard).toBeVisible();
      await expect(signInCard.getByRole('link', { name: 'Sign in with Google' })).toHaveAttribute(
        'href',
        '/api/v1/auth/oidc/start?redirect=%2Fsettings',
      );
    } finally {
      await context.close();
    }
  });

  test('unknown user lands on Waiting for Approval (403 account_pending) until admin toggles Is Child and approves', async ({
    browser,
  }) => {
    const pendingCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pendingPage = await pendingCtx.newPage();
    const adminPage = await adminCtx.newPage();

    try {
      // Unknown email -> pending
      const pendingUser = await signInAndOpenApp(pendingPage, server.serverOrigin, {
        email: 'newbie@other.example',
        name: 'Newbie',
        expectPending: true,
      });
      expect(pendingUser.status).toBe('pending');
      await auditAllFourThemeModes(pendingPage, 'Waiting for Approval Screen');

      // Protected route returns 403 account_pending
      const protectedRes = await pendingCtx.request.get(
        `${server.serverOrigin}/api/v1/puzzles/daily?date=2026-12-20&difficulty=easy`,
      );
      expect(protectedRes.status()).toBe(403);
      const errBody = (await protectedRes.json()) as { error?: { code?: string } };
      expect(errBody.error?.code).toBe('account_pending');

      // Admin opens Settings -> Admin Access Control, audits 4 themes, toggles Is Child, approves
      await signInAndOpenApp(adminPage, server.serverOrigin, {
        email: server.adminEmail,
        name: 'Jordan',
      });
      await goToTab(adminPage, 'Settings');
      await openSettingsTab(adminPage, 'Profile & Account');
      const adminSection = adminPage.getByRole('region', { name: 'Admin Access Control' });
      await expect(adminSection).toBeVisible();
      const pendingList = adminSection.getByRole('list', { name: 'Pending approvals' });
      const newbieRow = pendingList.getByRole('listitem').filter({ hasText: 'Newbie' });
      await expect(newbieRow).toBeVisible({ timeout: 10_000 });

      await auditAllFourThemeModes(adminPage, 'Settings Profile & Admin Control');

      await newbieRow.getByLabel('Child').check();
      await newbieRow.getByRole('button', { name: 'Approve' }).click();
      await expect(pendingList.getByText('Newbie')).toHaveCount(0, { timeout: 10_000 });

      // Pending user clicks Check Again -> enters full Play shell with Leaderboards and H2H
      await pendingPage.getByRole('button', { name: 'Check Again' }).click();
      await expect(pendingPage.getByText('Welcome, Newbie')).toBeVisible({ timeout: 15_000 });
      await expect(
        pendingPage.getByRole('navigation', { name: 'Primary' }).getByRole('button', {
          name: 'Leaderboards',
        }),
      ).toBeVisible();
      await expect(pendingPage.getByRole('region', { name: 'Head-to-Head Race' })).toBeVisible();
    } finally {
      await pendingCtx.close();
      await adminCtx.close();
    }
  });

  test('pre-approved allowlist email with isChild auto-approves immediately on sign-in', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const childCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const adminPage = await adminCtx.newPage();
    const childPage = await childCtx.newPage();

    try {
      await signInAndOpenApp(adminPage, server.serverOrigin, {
        email: server.adminEmail,
        name: 'Jordan',
      });
      await goToTab(adminPage, 'Settings');
      await openSettingsTab(adminPage, 'Profile & Account');
      const adminSection = adminPage.getByRole('region', { name: 'Admin Access Control' });
      const preapproveForm = adminSection.locator('form');
      await preapproveForm.getByLabel('Family email address').fill('allowlisted@hearthside.test');
      await preapproveForm.getByLabel('Child Profile').check();
      await preapproveForm.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(adminSection.getByRole('list', { name: 'Pre-approved emails' })).toContainText(
        'allowlisted@hearthside.test',
        { timeout: 10_000 },
      );

      const childUser = await testLogin(childCtx, server.serverOrigin, {
        email: 'allowlisted@hearthside.test',
        name: 'Riley',
      });
      expect(childUser.status).toBe('approved');
      expect(childUser.isChild).toBe(true);

      await childPage.goto(server.serverOrigin);
      await expect(childPage.getByText('Welcome, Riley')).toBeVisible({ timeout: 15_000 });
      await expect(
        childPage.getByRole('navigation', { name: 'Primary' }).getByRole('button', {
          name: 'Leaderboards',
        }),
      ).toBeVisible();
    } finally {
      await adminCtx.close();
      await childCtx.close();
    }
  });

  test('switches between Google Photo and Hearthside Preset avatar, persists across reload, and boots offline from cached me snapshot', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    try {
      await testLogin(adminCtx, server.serverOrigin, { email: server.adminEmail, name: 'Jordan' });
      await preapproveEmailAsAdmin(adminCtx, server.serverOrigin, 'avatar@hearthside.test', false);

      const user = await signInAndOpenApp(page, server.serverOrigin, {
        email: 'avatar@hearthside.test',
        name: 'Avery',
        pictureUrl: `${server.serverOrigin}/icons/icon-192.png`,
      });
      expect(user.avatarSource).toBe('google');
      await ensureServiceWorkerReady(page);

      await goToTab(page, 'Settings');
      await openSettingsTab(page, 'Profile & Account');
      const profileSection = page.getByRole('region', { name: 'Profile Settings' });
      await expect(profileSection).toBeVisible();
      await expect(profileSection.getByRole('button', { name: 'Google Photo' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      // Switch to Hearthside Preset avatar (owl), save, reload, confirm persistence
      await profileSection.getByRole('button', { name: 'Preset Avatar' }).click();
      await profileSection.getByRole('button', { name: 'Avatar owl' }).click();
      await profileSection.getByRole('button', { name: 'Save Profile' }).click();
      await expect(profileSection.getByText(/saved/i)).toBeVisible({ timeout: 10_000 });

      await page.reload();
      await expect(page.getByText('Welcome, Avery')).toBeVisible({ timeout: 15_000 });
      await goToTab(page, 'Settings');
      await openSettingsTab(page, 'Profile & Account');
      await expect(
        page.getByRole('region', { name: 'Profile Settings' }).getByRole('button', {
          name: 'Preset Avatar',
        }),
      ).toHaveAttribute('aria-pressed', 'true');

      // Audit unified Family Leaderboards across all 4 theme x mode variants
      await goToTab(page, 'Leaderboards');
      await expect(page.getByText('Family Leaderboard')).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Household' })).toHaveCount(0);
      await expect(page.getByRole('tab', { name: 'Friends' })).toHaveCount(0);
      await auditAllFourThemeModes(page, 'Unified Family Leaderboards (v3)');

      // Go offline & reload -> boots cleanly into cached approved profile snapshot
      await context.setOffline(true);
      await page.reload();
      await expect(page.getByText('Welcome, Avery')).toBeVisible({ timeout: 15_000 });
      await expect(
        page.getByRole('navigation', { name: 'Primary' }).getByRole('button', {
          name: 'Leaderboards',
        }),
      ).toBeVisible();
    } finally {
      await adminCtx.close();
      await context.close();
    }
  });
});
