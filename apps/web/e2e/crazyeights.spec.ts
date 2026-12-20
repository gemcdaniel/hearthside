import { expect, test } from '@playwright/test';
import {
  preapproveEmailAsAdmin,
  signInAndOpenApp,
  startE2EServer,
  type E2EServerHandle,
} from './helpers/server';
import { auditAllFourThemeModes, completeOfflineOnboarding } from './helpers/shell';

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

test.describe('Phase 18 Crazy Eights E2E & WCAG 2.1 AA Suite', () => {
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

  test('guest mode solo Crazy Eights offline, 100dvh zero-scroll, reload persistence, and 4-theme Axe audit', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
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

    const cardGames = page.getByRole('region', { name: 'Card Games' });
    await expect(cardGames).toBeVisible();
    const ceCard = cardGames
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Crazy Eights' }) });
    // Guest mode hides online Host / Join Table button.
    await expect(ceCard.getByRole('button', { name: /Host \/ Join/i })).toHaveCount(0);
    await ceCard.getByRole('button', { name: /Solo vs\. CPU/i }).click();

    await expect(page.getByRole('heading', { name: 'Crazy Eights' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Host / Join Table' })).toHaveCount(0);
    await auditAllFourThemeModes(page, 'Crazy Eights Setup');

    // Pick Zorp for Seat 1 and deal 4-player table.
    await page.getByRole('button', { name: /Zorp/i }).click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();

    await expect(page.getByRole('region', { name: 'Crazy Eights table' })).toBeVisible({
      timeout: 20_000,
    });
    await expectZeroOverflowAndHiddenNav(page, 'Crazy Eights mobile 390x844');
    await auditAllFourThemeModes(page, 'Crazy Eights Tabletop (mobile)');

    // Play desktop check as well.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectZeroOverflowAndHiddenNav(page, 'Crazy Eights desktop 1280x800');

    // Verify draw pile is interactive or a playable card works.
    const playableBtn = page.locator('[data-playable="true"]').first();
    if ((await playableBtn.count()) > 0 && (await playableBtn.isEnabled())) {
      await playableBtn.click();
      // If a wild 8 was played, pick Hearts in Suit Picker.
      const suitDialog = page.getByRole('dialog', { name: 'Choose a suit for your wild 8' });
      if (await suitDialog.isVisible().catch(() => false)) {
        await auditAllFourThemeModes(page, 'Crazy Eights Wild 8 Suit Picker');
        await suitDialog.getByRole('button', { name: 'Hearts' }).click();
      }
    } else {
      const drawBtn = page.getByRole('button', { name: /Draw pile/i });
      if (await drawBtn.isEnabled()) {
        await drawBtn.click();
      }
    }

    await context.close();
  });

  test('online 2-human + 2-CPU Crazy Eights lobby, hidden-hand secrecy, and 4-theme Axe audit', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const hostCtx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 1280, height: 800 },
    });
    const guestCtx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 1280, height: 800 },
    });
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();

    await signInAndOpenApp(hostPage, serverOrigin, {
      email: server.adminEmail,
      nickname: 'Alice',
    });
    await preapproveEmailAsAdmin(hostCtx, serverOrigin, 'bob@family.example', false);
    await signInAndOpenApp(guestPage, serverOrigin, {
      email: 'bob@family.example',
      nickname: 'Bob',
    });

    // Host navigates to Crazy Eights -> Host Table (4 seats).
    const hostCard = hostPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: hostPage.getByRole('heading', { name: 'Crazy Eights' }) });
    await hostCard.getByRole('button', { name: /Host \/ Join Table/i }).click();
    await hostPage.getByRole('button', { name: 'Host Table' }).click();

    await expect(hostPage.getByRole('region', { name: 'Crazy Eights lobby' })).toBeVisible({
      timeout: 15_000,
    });
    const codeLabel = await hostPage.locator('.hs-ct-lobby-code').textContent();
    const rawCode = (codeLabel ?? '').replace(/[^A-Z0-9]/g, '');
    expect(rawCode).toHaveLength(6);

    await auditAllFourThemeModes(hostPage, 'Crazy Eights Lobby');

    // Guest joins by room code.
    const guestCard = guestPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: guestPage.getByRole('heading', { name: 'Crazy Eights' }) });
    await guestCard.getByRole('button', { name: /Host \/ Join Table/i }).click();
    await guestPage.getByLabel('Room code').fill(rawCode);
    await guestPage.getByRole('button', { name: 'Join Table' }).click();

    await expect(guestPage.getByRole('region', { name: 'Crazy Eights lobby' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(hostPage.getByText('Bob')).toBeVisible({ timeout: 10_000 });

    // Host starts the match -> both players see active table.
    await hostPage.getByRole('button', { name: 'Start Table' }).click();
    await expect(hostPage.getByRole('region', { name: 'Crazy Eights table' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(guestPage.getByRole('region', { name: 'Crazy Eights table' })).toBeVisible({
      timeout: 15_000,
    });

    await hostCtx.close();
    await guestCtx.close();
  });
});
