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

test.describe('Phase 23 Gin Rummy E2E & WCAG 2.1 AA Suite', () => {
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

  test('guest mode solo Gin Rummy offline, 100dvh zero-scroll, draw/discard/sort, reload persistence, and 4-theme Axe audit', async ({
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
    const grCard = cardGames
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Gin Rummy' }) });
    // Guest mode hides online Host / Join Table button.
    await expect(grCard.getByRole('button', { name: /Host \/ Join/i })).toHaveCount(0);
    await grCard.getByRole('button', { name: /Solo vs\. CPU/i }).click();

    await expect(page.getByRole('heading', { name: 'Gin Rummy' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Host / Join Table' })).toHaveCount(0);
    await auditAllFourThemeModes(page, 'Gin Rummy Setup');

    // Select 50 pts target and deal 1v1 table.
    await page.getByRole('button', { name: '50 pts' }).click();
    await page.getByRole('button', { name: /Zorp/i }).click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();

    await expect(page.getByRole('region', { name: 'Gin Rummy table' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/Deadwood:/)).toBeVisible({ timeout: 10_000 });
    await expectZeroOverflowAndHiddenNav(page, 'Gin Rummy mobile 390x844');
    await auditAllFourThemeModes(page, 'Gin Rummy Tabletop (mobile)');

    // Test hand sort toggle.
    await page.getByRole('button', { name: 'Rank' }).click();
    await expect(page.getByRole('button', { name: 'Rank' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: 'Melds' }).click();

    // If it's our turn on first_draw, pass upcard or wait for CPU to act, then draw & discard.
    const passBtn = page.getByRole('button', { name: 'Pass Upcard' });
    const drawStockBtn = page.getByRole('button', { name: 'Draw Stock' });
    await expect(passBtn.or(drawStockBtn)).toBeVisible({ timeout: 10_000 });
    if (await passBtn.isVisible()) {
      await passBtn.click();
    }
    if (await drawStockBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await drawStockBtn.click();
    }

    // Wait until Discard phase arrives and select a card via keyboard (avoids fanned overlap on 390px).
    const selectBtn = page.getByRole('button', { name: 'Select Card' });
    if (await selectBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      const handCards = page.locator('.hs-ct-hand-wrap button');
      await handCards.first().focus();
      await page.keyboard.press('Enter');
      const discardBtn = page.getByRole('button', { name: /^Discard / });
      await expect(discardBtn).toBeEnabled({ timeout: 5_000 });
      await discardBtn.click();
    }

    // Desktop zero-scroll check.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectZeroOverflowAndHiddenNav(page, 'Gin Rummy desktop 1280x800');

    // Verify reload restores saved solo Gin Rummy match from IndexedDB.
    await page.reload();
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Gin Rummy' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await expect(page.getByRole('region', { name: 'Gin Rummy table' })).toBeVisible({
      timeout: 15_000,
    });

    await context.close();
  });

  test('online 1v1 Gin Rummy lobby, start, reconnect, and 4-theme Axe audit', async ({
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

    // Host navigates to Gin Rummy -> Host Table (2 seats, 50 pts).
    const hostCard = hostPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: hostPage.getByRole('heading', { name: 'Gin Rummy' }) });
    await hostCard.getByRole('button', { name: /Host \/ Join Table/i }).click();
    await hostPage.getByRole('button', { name: '50 pts' }).click();
    await hostPage.getByRole('button', { name: 'Host Table' }).click();

    await expect(hostPage.getByRole('region', { name: 'Gin Rummy lobby' })).toBeVisible({
      timeout: 15_000,
    });
    const codeLabel = await hostPage.locator('.hs-ct-lobby-code').textContent();
    const rawCode = (codeLabel ?? '').replace(/[^A-Z0-9]/g, '');
    expect(rawCode).toHaveLength(6);

    await auditAllFourThemeModes(hostPage, 'Gin Rummy Lobby');

    // Guest joins by room code.
    const guestCard = guestPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: guestPage.getByRole('heading', { name: 'Gin Rummy' }) });
    await guestCard.getByRole('button', { name: /Host \/ Join Table/i }).click();
    await guestPage.getByLabel('Room code').fill(rawCode);
    await guestPage.getByRole('button', { name: 'Join Table' }).click();

    await expect(guestPage.getByRole('region', { name: 'Gin Rummy lobby' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(hostPage.getByText('Bob')).toBeVisible({ timeout: 10_000 });

    // Host starts the match -> both players see active Gin Rummy table.
    await hostPage.getByRole('button', { name: 'Start Table' }).click();
    await expect(hostPage.getByRole('region', { name: 'Gin Rummy table' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(guestPage.getByRole('region', { name: 'Gin Rummy table' })).toBeVisible({
      timeout: 15_000,
    });

    // Guest reconnects by rejoining the same room code.
    await guestPage.reload();
    await guestPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: guestPage.getByRole('heading', { name: 'Gin Rummy' }) })
      .getByRole('button', { name: /Host \/ Join Table/i })
      .click();
    await guestPage.getByLabel('Room code').fill(rawCode);
    await guestPage.getByRole('button', { name: 'Join Table' }).click();
    await expect(guestPage.getByRole('region', { name: 'Gin Rummy table' })).toBeVisible({
      timeout: 15_000,
    });

    await hostCtx.close();
    await guestCtx.close();
  });
});
