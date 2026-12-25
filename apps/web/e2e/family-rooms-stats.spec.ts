import { expect, test } from '@playwright/test';
import {
  preapproveEmailAsAdmin,
  signInAndOpenApp,
  startE2EServer,
  type E2EServerHandle,
} from './helpers/server';
import { auditAllFourThemeModes, completeOfflineOnboarding, goToTab } from './helpers/shell';

test.describe('Phase 28 Open Family Tables, Card Stats, Continue Playing & Host CPU Takeover E2E', () => {
  test.describe.configure({ mode: 'serial' });

  let server: E2EServerHandle;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    server = await startE2EServer({
      extraEnv: {
        HEARTHSIDE_CARD_TAKEOVER_GRACE_MS: '-1',
      },
    });
    serverOrigin = server.serverOrigin;
  });

  test.afterAll(async () => {
    await server?.stop();
  });

  test('Continue Playing banner shows paused Solo card game, resumes cleanly, and discards', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const ctx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });

    await page.goto('/');
    await completeOfflineOnboarding(page);
    await goToTab(page, 'Play');

    // Start Solo Hearts and play/pass, then Exit back to Play.
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Hearts' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();
    await expect(page.getByRole('region', { name: 'Hearts table' })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole('button', { name: 'Exit' }).click();

    const continueSection = page.getByRole('region', { name: 'Continue Playing' });
    await expect(continueSection).toBeVisible();
    await expect(continueSection.getByText(/Hearts/i).first()).toBeVisible();
    await auditAllFourThemeModes(page, 'Continue Playing Banner');

    // Resume restores the exact Hearts table.
    await continueSection.getByRole('button', { name: 'Resume' }).click();
    await expect(page.getByRole('region', { name: 'Hearts table' })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole('button', { name: 'Exit' }).click();

    // Discard removes it from Continue Playing.
    await page.getByRole('button', { name: 'Discard Hearts save' }).click();
    await expect(continueSection).toHaveCount(0);

    await ctx.close();
  });

  test('Open Family Tables banner, one-tap join, Card Games leaderboard, and Host CPU Takeover pass 4-theme Axe', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const hostCtx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 1280, height: 800 },
    });
    const joinCtx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 1280, height: 800 },
    });
    const guestCtx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 390, height: 844 },
    });

    const hostPage = await hostCtx.newPage();
    const joinPage = await joinCtx.newPage();
    const guestPage = await guestCtx.newPage();

    await signInAndOpenApp(hostPage, serverOrigin, {
      email: server.adminEmail,
      nickname: 'Alice',
    });
    await preapproveEmailAsAdmin(hostCtx, serverOrigin, 'bob-p28@family.example', false);
    await signInAndOpenApp(joinPage, serverOrigin, {
      email: 'bob-p28@family.example',
      nickname: 'Bob',
    });

    // Record a Hearts win for Alice via POST /api/v1/card-stats/record.
    const statRes = await hostCtx.request.post(`${serverOrigin}/api/v1/card-stats/record`, {
      headers: { Origin: serverOrigin },
      data: {
        matchId: 'e2e-p28-hearts-1',
        gameId: 'hearts',
        won: true,
        highlights: { moonShots: 1 },
      },
    });
    expect(statRes.ok()).toBe(true);

    // Verify Leaderboards -> Card Games tab renders standings and filter chips.
    await goToTab(hostPage, 'Leaderboards');
    await hostPage.getByRole('tab', { name: 'Card Games' }).click();
    const lbSection = hostPage.getByRole('region', { name: 'Card Games Leaderboard' });
    await expect(lbSection).toBeVisible();
    await lbSection.getByRole('tab', { name: 'Hearts' }).click();
    await expect(lbSection.getByText(/admin/i)).toBeVisible({ timeout: 10_000 });
    await expect(lbSection.getByText(/Moon Shots: 1/i)).toBeVisible();
    await auditAllFourThemeModes(hostPage, 'Card Games Leaderboard');

    // Host creates an open 2-seat Crazy Eights table.
    const createRes = await hostCtx.request.post(`${serverOrigin}/api/v1/card-rooms`, {
      headers: { Origin: serverOrigin },
      data: { gameId: 'crazyeights', seatCount: 2, options: { targetScore: 100 } },
    });
    expect(createRes.ok()).toBe(true);

    // User B sees Open Family Tables banner on Play and joins in one tap without typing a room code.
    await goToTab(joinPage, 'Play');
    const openSection = joinPage.getByRole('region', { name: 'Open Family Tables' });
    await expect(openSection).toBeVisible({ timeout: 15_000 });
    await expect(openSection.getByText(/is hosting Crazy Eights/i)).toBeVisible();
    await auditAllFourThemeModes(joinPage, 'Open Family Tables Banner');

    // Guest mode must NEVER see Open Family Tables.
    await guestPage.goto('/');
    await completeOfflineOnboarding(guestPage);
    await goToTab(guestPage, 'Play');
    await expect(guestPage.getByRole('region', { name: 'Open Family Tables' })).toHaveCount(0);

    // Host opens their lobby first, then Bob joins via one-tap Join Table.
    const createdBody = (await createRes.json()) as { room: { code: string } };
    const formattedCode = `${createdBody.room.code.slice(0, 3)}-${createdBody.room.code.slice(3)}`;
    await goToTab(hostPage, 'Play');
    await hostPage
      .getByRole('region', { name: 'Open Family Tables' })
      .getByRole('button', { name: 'Join Table' })
      .click();
    await expect(hostPage.getByText(formattedCode)).toBeVisible({ timeout: 15_000 });

    await openSection.getByRole('button', { name: 'Join Table' }).click();
    await expect(joinPage.getByText(formattedCode)).toBeVisible({ timeout: 15_000 });

    // Start the match.
    await expect(hostPage.getByRole('button', { name: /Start/i })).toBeEnabled({ timeout: 10_000 });
    await hostPage.getByRole('button', { name: /Start/i }).click();
    await expect(hostPage.getByRole('region', { name: 'Crazy Eights table' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(joinPage.getByRole('region', { name: 'Crazy Eights table' })).toBeVisible({
      timeout: 15_000,
    });

    // Disconnect Bob by closing his page abruptly (without explicit Leave).
    await joinPage.close();

    // Host sees Reconnecting… and Let CPU Take Over button.
    const takeoverBtn = hostPage.getByRole('button', { name: 'Let CPU Take Over' });
    await expect(hostPage.getByText('Reconnecting…')).toBeVisible({ timeout: 15_000 });
    await expect(takeoverBtn).toBeVisible({ timeout: 10_000 });
    await auditAllFourThemeModes(hostPage, 'Host CPU Takeover Control');

    // Click Let CPU Take Over and confirm system notice toast appears.
    await takeoverBtn.click();
    await expect(hostPage.getByText(/took over for/i)).toBeVisible({ timeout: 10_000 });
    await expect(takeoverBtn).toHaveCount(0);

    await hostCtx.close();
    await joinCtx.close();
    await guestCtx.close();
  });
});
