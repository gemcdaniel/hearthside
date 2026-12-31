import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signInAndOpenApp, startE2EServer, type E2EServerHandle } from './helpers/server';
import { completeOfflineOnboarding, goToTab, openSettingsTab } from './helpers/shell';

async function assertNoSeriousA11yViolations(page: Page, context: string) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const severe = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  expect(severe, `${context} a11y violations`).toEqual([]);
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${label} horizontal overflow`).toBeLessThanOrEqual(1);
}

test.describe('Invite-Only Google Sign-In & Admin Invite Card E2E', () => {
  test.describe.configure({ mode: 'serial' });

  let server: E2EServerHandle;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    server = await startE2EServer({
      adminEmail: 'admin@hearthside.test',
      extraEnv: {
        HEARTHSIDE_AUTH_INVITE_ONLY: 'true',
        HEARTHSIDE_ADMIN_EMAILS: 'admin@hearthside.test',
      },
    });
  });

  test.afterAll(async () => {
    await server?.stop();
  });

  test('shows invite-only banner on ?auth_error=invite_only, cleans URL, and leaves Guest play functional', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    try {
      await page.goto(`${server.serverOrigin}/?auth_error=invite_only`);
      const banner = page.getByTestId('invite-only-banner');
      await expect(banner).toBeVisible({ timeout: 15_000 });
      await expect(banner).toContainText('Sign-in on this Hearthside server is invite-only');
      await expect(banner).toContainText('Guest');
      expect(page.url()).not.toContain('auth_error');

      await completeOfflineOnboarding(page);
      await expect(page.getByText('Welcome, Guest')).toBeVisible({ timeout: 15_000 });
      await goToTab(page, 'Settings');
      await openSettingsTab(page, 'Profile & Account');
      await expect(page.getByRole('region', { name: 'Invite Access Control' })).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test('rejects uninvited login, lets admin manage invites cleanly at desktop & mobile with WCAG AA, and revokes removed user sessions', async ({
    browser,
  }) => {
    const strangerCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const memberCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    try {
      // Uninvited login rejected with 403
      const rejRes = await strangerCtx.request.post(
        `${server.serverOrigin}/api/v1/auth/test-login`,
        {
          headers: { Origin: server.serverOrigin },
          data: { email: 'stranger@example.com', name: 'Stranger' },
        },
      );
      expect(rejRes.status()).toBe(403);

      // Admin signs in & opens Invite Access Control on desktop
      const adminPage = await adminCtx.newPage();
      await signInAndOpenApp(adminPage, server.serverOrigin, {
        email: 'admin@hearthside.test',
        name: 'Admin',
      });
      await goToTab(adminPage, 'Settings');
      await openSettingsTab(adminPage, 'Profile & Account');

      const inviteCard = adminPage.getByRole('region', { name: 'Invite Access Control' });
      await expect(inviteCard).toBeVisible();
      await expect(inviteCard.getByText('Invite-Only Active')).toBeVisible();
      await expect(inviteCard.getByText('admin@hearthside.test')).toBeVisible();

      await assertNoHorizontalOverflow(adminPage, 'desktop 1280x800');
      await assertNoSeriousA11yViolations(adminPage, 'AdminInviteCard desktop');

      // Add invite
      await inviteCard.getByLabel('Google Email').fill('guestfriend@example.com');
      await inviteCard.getByLabel('Note (optional)').fill('Family tablet');
      await inviteCard.getByRole('button', { name: 'Add Invite' }).click();
      await expect(inviteCard.getByText('guestfriend@example.com')).toBeVisible();
      await expect(inviteCard.getByText('Pending')).toBeVisible();

      // Check mobile viewport (390x844)
      await adminPage.setViewportSize({ width: 390, height: 844 });
      await assertNoHorizontalOverflow(adminPage, 'mobile 390x844');
      await assertNoSeriousA11yViolations(adminPage, 'AdminInviteCard mobile');
      await adminPage.setViewportSize({ width: 1280, height: 800 });

      // Invited user signs in, does NOT see AdminInviteCard
      const memberPage = await memberCtx.newPage();
      await signInAndOpenApp(memberPage, server.serverOrigin, {
        email: 'guestfriend@example.com',
        name: 'Friend',
      });
      await goToTab(memberPage, 'Settings');
      await openSettingsTab(memberPage, 'Profile & Account');
      await expect(memberPage.getByRole('region', { name: 'Invite Access Control' })).toHaveCount(
        0,
      );

      // Admin refreshes and sees Joined
      await inviteCard.getByRole('button', { name: 'Refresh' }).click();
      await expect(inviteCard.getByText('Joined')).toBeVisible();

      // Admin removes invite -> member session is revoked immediately
      const row = inviteCard.getByRole('list', { name: 'Invited emails' }).locator('li').first();
      await row.getByRole('button', { name: 'Remove' }).click();
      await row.getByRole('button', { name: 'Confirm Remove' }).click();
      await expect(inviteCard.getByText('No invited emails added yet.')).toBeVisible();

      const meAfterRevoke = await memberCtx.request.get(`${server.serverOrigin}/api/v1/me`);
      expect(meAfterRevoke.status()).toBe(401);
    } finally {
      await strangerCtx.close();
      await adminCtx.close();
      await memberCtx.close();
    }
  });
});
