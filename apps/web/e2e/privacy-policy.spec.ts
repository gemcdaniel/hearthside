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

async function attachCspAndErrors(page: Page): Promise<{
  pageErrors: string[];
  consoleErrors: string[];
}> {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (text.includes('502 (Bad Gateway)') || text.includes('ERR_CONNECTION_REFUSED')) {
      return;
    }
    consoleErrors.push(text);
  });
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
  return { pageErrors, consoleErrors };
}

for (const vp of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test.describe(`Public Privacy Policy (${vp.name})`, () => {
    test('serves crawler-safe HTTP 200 HTML at /privacy with zero JS required', async ({
      request,
    }) => {
      for (const path of ['/privacy', '/privacy/']) {
        const res = await request.get(path);
        expect(res.status(), `${path} status`).toBe(200);
        expect(res.headers()['content-type'] ?? '').toContain('text/html');
        const body = await res.text();
        expect(body).toContain('Hearthside Privacy Policy');
        expect(body).toContain('openid');
        expect(body).toContain('https://myaccount.google.com/permissions');
        expect(body).toContain('your server administrator');
        expect(body).not.toContain('%APP_DISPLAY_NAME%');
        expect(body).not.toContain('%APP_PUBLIC_URL%');
        expect(body).not.toContain('%PRIVACY_CONTACT_HTML%');
        expect(body).not.toContain('%PRIVACY_CONTACT_BOX_ROW%');
      }
    });

    test('renders /privacy unauthenticated with zero errors, zero overflow, and WCAG AA compliance', async ({
      page,
    }) => {
      const { pageErrors, consoleErrors } = await attachCspAndErrors(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/privacy');

      await expect(page.getByRole('heading', { name: /Hearthside Privacy Policy/i })).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'https://myaccount.google.com/permissions' }),
      ).toBeVisible();
      await expect(page.getByText(/your server administrator/i).first()).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `/privacy ${vp.name} horizontal overflow`).toBeLessThanOrEqual(1);
      await expectNoSevereAxeViolations(page, `/privacy (${vp.name})`);

      await page.getByRole('link', { name: /Back to Hearthside/i }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('heading', { name: /Hearthside/i }).first()).toBeVisible();

      expect(consoleErrors, `console errors: ${consoleErrors.join('; ')}`).toEqual([]);
      expect(pageErrors, `page errors: ${pageErrors.join('; ')}`).toEqual([]);
    });

    test('homepage, Play view, and Settings -> Profile & Account expose visible /privacy links', async ({
      page,
    }) => {
      const { pageErrors, consoleErrors } = await attachCspAndErrors(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');

      // Welcome / unauthenticated landing shows visible Privacy Policy link and navigates cleanly.
      const welcomePrivacy = page.locator('footer[aria-label="Legal"] a[href="/privacy"]');
      await expect(welcomePrivacy).toBeVisible();
      await welcomePrivacy.click();
      await expect(page.getByRole('heading', { name: /Hearthside Privacy Policy/i })).toBeVisible();

      // Return home, enter Guest mode, verify Play footer & Settings -> Profile & Account link.
      await page.getByRole('link', { name: /Back to Hearthside/i }).click();
      await completeOfflineOnboarding(page);
      const playPrivacy = page.locator('footer.hs-play-footer a[href="/privacy"]');
      await expect(playPrivacy).toBeVisible();
      const playOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(playOverflow, `Play ${vp.name} horizontal overflow`).toBeLessThanOrEqual(1);

      await page.getByRole('button', { name: 'Settings' }).first().click();
      await page.getByRole('tab', { name: 'Profile & Account' }).click();
      const signInCard = page.getByRole('region', { name: 'Sign in with Google' });
      await expect(signInCard.locator('a[href="/privacy"]')).toBeVisible();

      expect(consoleErrors, `console errors: ${consoleErrors.join('; ')}`).toEqual([]);
      expect(pageErrors, `page errors: ${pageErrors.join('; ')}`).toEqual([]);
    });
  });
}
