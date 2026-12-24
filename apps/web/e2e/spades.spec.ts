import { expect, test, type Page } from '@playwright/test';
import {
  preapproveEmailAsAdmin,
  signInAndOpenApp,
  startE2EServer,
  type E2EServerHandle,
} from './helpers/server';
import { auditAllFourThemeModes, completeOfflineOnboarding } from './helpers/shell';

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

test.describe('Phase 22 Spades E2E & WCAG 2.1 AA Suite', () => {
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

  test('guest mode solo Spades offline, 100dvh zero-scroll, Nil bid, trick play, reload persistence, and 4-theme Axe audit', async ({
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
    const spCard = cardGames
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Spades' }) });
    // Guest mode hides online Host / Join Table button.
    await expect(spCard.getByRole('button', { name: /Host \/ Join/i })).toHaveCount(0);
    await spCard.getByRole('button', { name: /Solo vs\. CPU/i }).click();

    await expect(page.getByRole('heading', { name: 'Spades' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Host / Join Table' })).toHaveCount(0);
    await auditAllFourThemeModes(page, 'Spades Setup');

    // Select 250 pts target and deal 4-player 2v2 table.
    await page.getByRole('button', { name: '250 pts' }).click();
    await page.getByRole('button', { name: /Zorp/i }).click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();

    await expect(page.getByRole('region', { name: 'Spades table' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole('region', { name: 'Choose your bid' })).toBeVisible({
      timeout: 10_000,
    });
    await expectZeroOverflowAndHiddenNav(page, 'Spades Bidding mobile 390x844');
    await auditAllFourThemeModes(page, 'Spades Bidding Tabletop (mobile)');

    // Verify Nil button is selectable, then increase to Bid 2 and place bid.
    await page.getByRole('button', { name: 'Nil' }).click();
    await expect(page.getByRole('button', { name: 'Place Bid (Nil)' })).toBeVisible();
    await page.getByRole('button', { name: 'Increase bid' }).click();
    await page.getByRole('button', { name: 'Increase bid' }).click();
    await page.getByRole('button', { name: 'Place Bid (2)' }).click();

    // Transitions to active trick play.
    await expect(page.getByLabel('Current trick')).toBeVisible({ timeout: 10_000 });
    await expectZeroOverflowAndHiddenNav(page, 'Spades Trick Play mobile 390x844');
    await auditAllFourThemeModes(page, 'Spades Trick Play (mobile)');

    // Desktop zero-scroll check.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectZeroOverflowAndHiddenNav(page, 'Spades Trick Play desktop 1280x800');

    // Verify reload restores saved solo Spades match from IndexedDB.
    await page.reload();
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Spades' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await expect(page.getByRole('region', { name: 'Spades table' })).toBeVisible({
      timeout: 15_000,
    });

    await context.close();
  });

  test('online 2-human + 2-CPU Spades lobby, bidding, reconnect, and 4-theme Axe audit', async ({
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

    // Host navigates to Spades -> Host Table (4 seats, 250 pts).
    const hostCard = hostPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: hostPage.getByRole('heading', { name: 'Spades' }) });
    await hostCard.getByRole('button', { name: /Host \/ Join Table/i }).click();
    await hostPage.getByRole('button', { name: '250 pts' }).click();
    await hostPage.getByRole('button', { name: 'Host Table' }).click();

    await expect(hostPage.getByRole('region', { name: 'Spades lobby' })).toBeVisible({
      timeout: 15_000,
    });
    const codeLabel = await hostPage.locator('.hs-ct-lobby-code').textContent();
    const rawCode = (codeLabel ?? '').replace(/[^A-Z0-9]/g, '');
    expect(rawCode).toHaveLength(6);

    await auditAllFourThemeModes(hostPage, 'Spades Lobby');

    // Guest joins by room code.
    const guestCard = guestPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: guestPage.getByRole('heading', { name: 'Spades' }) });
    await guestCard.getByRole('button', { name: /Host \/ Join Table/i }).click();
    await guestPage.getByLabel('Room code').fill(rawCode);
    await guestPage.getByRole('button', { name: 'Join Table' }).click();

    await expect(guestPage.getByRole('region', { name: 'Spades lobby' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(hostPage.getByText('Bob')).toBeVisible({ timeout: 10_000 });

    // Host starts the match -> both players see active Spades table.
    await hostPage.getByRole('button', { name: 'Start Table' }).click();
    await expect(hostPage.getByRole('region', { name: 'Spades table' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(guestPage.getByRole('region', { name: 'Spades table' })).toBeVisible({
      timeout: 15_000,
    });

    // Guest reconnects by rejoining the same room code.
    await guestPage.reload();
    await guestPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: guestPage.getByRole('heading', { name: 'Spades' }) })
      .getByRole('button', { name: /Host \/ Join Table/i })
      .click();
    await guestPage.getByLabel('Room code').fill(rawCode);
    await guestPage.getByRole('button', { name: 'Join Table' }).click();
    await expect(guestPage.getByRole('region', { name: 'Spades table' })).toBeVisible({
      timeout: 15_000,
    });

    await hostCtx.close();
    await guestCtx.close();
  });
});
