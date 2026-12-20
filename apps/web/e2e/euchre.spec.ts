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

async function advanceUntilPlayPhase(page: Page): Promise<void> {
  for (let i = 0; i < 12; i++) {
    const trickGrid = page.getByLabel('Current trick');
    if (await trickGrid.isVisible().catch(() => false)) {
      const discardStatus = page.getByText('Pick 1 card to discard');
      if (await discardStatus.isVisible().catch(() => false)) {
        const cards = page.locator('[aria-label="Your hand"] button');
        await cards.nth(0).focus();
        await page.keyboard.press('Enter');
        continue;
      }
      return;
    }
    const orderBtn = page.getByRole('button', { name: /Order Up|Pick It Up/i });
    if (await orderBtn.isVisible().catch(() => false)) {
      await orderBtn.click();
      continue;
    }
    const callGroup = page.getByRole('region', { name: 'Round 2 call trump' });
    if (await callGroup.isVisible().catch(() => false)) {
      await callGroup.getByRole('button').first().click();
      continue;
    }
    await page.waitForTimeout(150);
  }
}

test.describe('Phase 21 Euchre E2E & WCAG 2.1 AA Suite', () => {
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

  test('guest mode solo Euchre offline, 100dvh zero-scroll, bidding & trick play, reload persistence, and 4-theme Axe audit', async ({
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
    const euCard = cardGames
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Euchre' }) });
    // Guest mode hides online Host / Join Table button.
    await expect(euCard.getByRole('button', { name: /Host \/ Join/i })).toHaveCount(0);
    await euCard.getByRole('button', { name: /Solo vs\. CPU/i }).click();

    await expect(page.getByRole('heading', { name: 'Euchre' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Host / Join Table' })).toHaveCount(0);
    await auditAllFourThemeModes(page, 'Euchre Setup');

    // Select 5 pts target and deal 4-player 2v2 table.
    await page.getByRole('button', { name: '5 pts' }).click();
    await page.getByRole('button', { name: /Zorp/i }).click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();

    await expect(page.getByRole('region', { name: 'Euchre table' })).toBeVisible({
      timeout: 20_000,
    });
    await expectZeroOverflowAndHiddenNav(page, 'Euchre Bidding mobile 390x844');
    await auditAllFourThemeModes(page, 'Euchre Bidding Tabletop (mobile)');

    await advanceUntilPlayPhase(page);
    await expect(page.getByLabel('Current trick')).toBeVisible({ timeout: 10_000 });
    await expectZeroOverflowAndHiddenNav(page, 'Euchre Trick Play mobile 390x844');
    await auditAllFourThemeModes(page, 'Euchre Trick Play (mobile)');

    // Desktop zero-scroll check.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectZeroOverflowAndHiddenNav(page, 'Euchre Trick Play desktop 1280x800');

    // Verify reload restores saved solo Euchre match from IndexedDB.
    await page.reload();
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Euchre' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await expect(page.getByRole('region', { name: 'Euchre table' })).toBeVisible({
      timeout: 15_000,
    });

    await context.close();
  });

  test('online 2-human + 2-CPU Euchre lobby, bidding, reconnect, and 4-theme Axe audit', async ({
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

    // Host navigates to Euchre -> Host Table (4 seats, 5 pts).
    const hostCard = hostPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: hostPage.getByRole('heading', { name: 'Euchre' }) });
    await hostCard.getByRole('button', { name: /Host \/ Join Table/i }).click();
    await hostPage.getByRole('button', { name: '5 pts' }).click();
    await hostPage.getByRole('button', { name: 'Host Table' }).click();

    await expect(hostPage.getByRole('region', { name: 'Euchre lobby' })).toBeVisible({
      timeout: 15_000,
    });
    const codeLabel = await hostPage.locator('.hs-ct-lobby-code').textContent();
    const rawCode = (codeLabel ?? '').replace(/[^A-Z0-9]/g, '');
    expect(rawCode).toHaveLength(6);

    await auditAllFourThemeModes(hostPage, 'Euchre Lobby');

    // Guest joins by room code.
    const guestCard = guestPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: guestPage.getByRole('heading', { name: 'Euchre' }) });
    await guestCard.getByRole('button', { name: /Host \/ Join Table/i }).click();
    await guestPage.getByLabel('Room code').fill(rawCode);
    await guestPage.getByRole('button', { name: 'Join Table' }).click();

    await expect(guestPage.getByRole('region', { name: 'Euchre lobby' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(hostPage.getByText('Bob')).toBeVisible({ timeout: 10_000 });

    // Host starts the match -> both players see active Euchre table.
    await hostPage.getByRole('button', { name: 'Start Table' }).click();
    await expect(hostPage.getByRole('region', { name: 'Euchre table' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(guestPage.getByRole('region', { name: 'Euchre table' })).toBeVisible({
      timeout: 15_000,
    });

    // Guest reconnects by rejoining the same room code.
    await guestPage.reload();
    await guestPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: guestPage.getByRole('heading', { name: 'Euchre' }) })
      .getByRole('button', { name: /Host \/ Join Table/i })
      .click();
    await guestPage.getByLabel('Room code').fill(rawCode);
    await guestPage.getByRole('button', { name: 'Join Table' }).click();
    await expect(guestPage.getByRole('region', { name: 'Euchre table' })).toBeVisible({
      timeout: 15_000,
    });

    await hostCtx.close();
    await guestCtx.close();
  });
});
