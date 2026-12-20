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

test.describe('Phase 20 Hearts E2E & WCAG 2.1 AA Suite', () => {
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

  test('guest mode solo Hearts offline, 100dvh zero-scroll, pass-3, trick play, reload persistence, and 4-theme Axe audit', async ({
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
    const htCard = cardGames
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Hearts' }) });
    // Guest mode hides online Host / Join Table button.
    await expect(htCard.getByRole('button', { name: /Host \/ Join/i })).toHaveCount(0);
    await htCard.getByRole('button', { name: /Solo vs\. CPU/i }).click();

    await expect(page.getByRole('heading', { name: 'Hearts' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Host / Join Table' })).toHaveCount(0);
    await auditAllFourThemeModes(page, 'Hearts Setup');

    // Select 50 pts target and deal 4-player table.
    await page.getByRole('button', { name: '50 pts' }).click();
    await page.getByRole('button', { name: /Zorp/i }).click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();

    await expect(page.getByRole('region', { name: 'Hearts table' })).toBeVisible({
      timeout: 20_000,
    });
    await expectZeroOverflowAndHiddenNav(page, 'Hearts Pass-3 mobile 390x844');
    await auditAllFourThemeModes(page, 'Hearts Pass-3 Tabletop (mobile)');

    // Select 3 cards via keyboard (tests PlayerHand ArrowRight + Enter a11y) and pass left.
    const handCards = page.locator('[aria-label="Your hand"] button');
    await expect(handCards).toHaveCount(13);
    await handCards.nth(0).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    const passBtn = page.getByRole('button', { name: /Pass 3 Cards \(3\/3\)/i });
    await expect(passBtn).toBeEnabled();
    await passBtn.click();

    // Wait for trick play phase (header pill changes from Pass 3 Left to Trick/Turn).
    await expect(page.getByRole('button', { name: /Pass 3 Cards/i })).toHaveCount(0, {
      timeout: 10_000,
    });
    await expectZeroOverflowAndHiddenNav(page, 'Hearts Trick Play mobile 390x844');
    await auditAllFourThemeModes(page, 'Hearts Trick Play (mobile)');

    // Desktop zero-scroll check.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectZeroOverflowAndHiddenNav(page, 'Hearts Trick Play desktop 1280x800');

    // Verify reload restores saved solo Hearts match from IndexedDB.
    await page.reload();
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Hearts' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await expect(page.getByRole('region', { name: 'Hearts table' })).toBeVisible({
      timeout: 15_000,
    });

    await context.close();
  });

  test('online 2-human + 2-CPU Hearts lobby, simultaneous pass-3, trick play, reconnect, and 4-theme Axe audit', async ({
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

    // Host navigates to Hearts -> Host Table (4 seats, 50 pts).
    const hostCard = hostPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: hostPage.getByRole('heading', { name: 'Hearts' }) });
    await hostCard.getByRole('button', { name: /Host \/ Join Table/i }).click();
    await hostPage.getByRole('button', { name: '50 pts' }).click();
    await hostPage.getByRole('button', { name: 'Host Table' }).click();

    await expect(hostPage.getByRole('region', { name: 'Hearts lobby' })).toBeVisible({
      timeout: 15_000,
    });
    const codeLabel = await hostPage.locator('.hs-ct-lobby-code').textContent();
    const rawCode = (codeLabel ?? '').replace(/[^A-Z0-9]/g, '');
    expect(rawCode).toHaveLength(6);

    await auditAllFourThemeModes(hostPage, 'Hearts Lobby');

    // Guest joins by room code.
    const guestCard = guestPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: guestPage.getByRole('heading', { name: 'Hearts' }) });
    await guestCard.getByRole('button', { name: /Host \/ Join Table/i }).click();
    await guestPage.getByLabel('Room code').fill(rawCode);
    await guestPage.getByRole('button', { name: 'Join Table' }).click();

    await expect(guestPage.getByRole('region', { name: 'Hearts lobby' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(hostPage.getByText('Bob')).toBeVisible({ timeout: 10_000 });

    // Host starts the match -> both players enter Pass 3 Left phase.
    await hostPage.getByRole('button', { name: 'Start Table' }).click();
    await expect(hostPage.getByRole('region', { name: 'Hearts table' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(guestPage.getByRole('region', { name: 'Hearts table' })).toBeVisible({
      timeout: 15_000,
    });

    // Both humans submit 3-card pass simultaneously -> transitions to trick play.
    for (const p of [hostPage, guestPage]) {
      const cards = p.locator('[aria-label="Your hand"] button');
      await expect(cards).toHaveCount(13);
      await cards.nth(0).focus();
      await p.keyboard.press('Enter');
      await p.keyboard.press('ArrowRight');
      await p.keyboard.press('Enter');
      await p.keyboard.press('ArrowRight');
      await p.keyboard.press('Enter');
      await p.getByRole('button', { name: /Pass 3 Cards \(3\/3\)/i }).click();
    }

    await expect(hostPage.getByRole('button', { name: /Pass 3 Cards/i })).toHaveCount(0, {
      timeout: 15_000,
    });
    await expect(guestPage.getByRole('button', { name: /Pass 3 Cards/i })).toHaveCount(0, {
      timeout: 15_000,
    });

    // Guest reconnects by rejoining the same room code.
    await guestPage.reload();
    await guestPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: guestPage.getByRole('heading', { name: 'Hearts' }) })
      .getByRole('button', { name: /Host \/ Join Table/i })
      .click();
    await guestPage.getByLabel('Room code').fill(rawCode);
    await guestPage.getByRole('button', { name: 'Join Table' }).click();
    await expect(guestPage.getByRole('region', { name: 'Hearts table' })).toBeVisible({
      timeout: 15_000,
    });

    await hostCtx.close();
    await guestCtx.close();
  });
});
