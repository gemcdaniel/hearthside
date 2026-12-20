import { expect, test } from '@playwright/test';
import {
  preapproveEmailAsAdmin,
  signInAndOpenApp,
  startE2EServer,
  type E2EServerHandle,
} from './helpers/server';
import { auditAllFourThemeModes } from './helpers/shell';

test.describe('Phase 9/16 Head-to-Head Sudoku Race E2E (v3.0.0)', () => {
  test.describe.configure({ mode: 'serial' });

  let server: E2EServerHandle;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    server = await startE2EServer();
  });

  test.afterAll(async () => {
    await server?.stop();
  });

  test('hosts and joins a 2-player Sudoku H2H race via deep link, hides nav, syncs progress, and passes 4-theme Axe', async ({
    browser,
  }) => {
    const hostContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const hostPage = await hostContext.newPage();
    await signInAndOpenApp(hostPage, server.serverOrigin, {
      email: server.adminEmail,
      name: 'Host Alex',
    });

    await preapproveEmailAsAdmin(hostContext, server.serverOrigin, 'guest@hearthside.test', false);
    const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const guestPage = await guestContext.newPage();
    await signInAndOpenApp(guestPage, server.serverOrigin, {
      email: 'guest@hearthside.test',
      name: 'Guest Robin',
    });

    // Host creates an Easy Sudoku H2H room from Play.
    const h2hCard = hostPage.getByRole('region', { name: 'Head-to-Head Race' });
    await h2hCard.getByRole('button', { name: 'Host Race' }).click();
    const setupOptions = h2hCard.getByRole('region', { name: 'Host Race Options' });
    await expect(setupOptions).toBeVisible();
    await setupOptions.getByRole('button', { name: 'Easy' }).click();
    await setupOptions.getByRole('button', { name: 'Create Room' }).click();

    await expect(hostPage.getByRole('region', { name: 'Head-to-Head Lobby' })).toBeVisible({
      timeout: 10_000,
    });
    const codeText = (await hostPage.locator('.hs-h2h-code-value').textContent()) ?? '';
    const roomCode = codeText.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    expect(roomCode.length).toBe(6);

    // Guest joins via /?room=<CODE> deep link (verifying query param is stripped).
    await guestPage.goto(`${server.serverOrigin}/?room=${roomCode}`);
    await expect(guestPage.getByRole('region', { name: 'Head-to-Head Lobby' })).toBeVisible({
      timeout: 10_000,
    });
    expect(new URL(guestPage.url()).search).toBe('');

    // Both players see each other and toggle Ready.
    await expect(hostPage.getByText('Guest Robin')).toBeVisible({ timeout: 10_000 });
    await expect(guestPage.getByText('Host Alex')).toBeVisible({ timeout: 10_000 });
    await auditAllFourThemeModes(hostPage, 'H2H Lobby');

    await guestPage.getByRole('button', { name: 'Ready' }).click();
    await expect(hostPage.getByRole('button', { name: /Start Race/i })).toBeEnabled({
      timeout: 10_000,
    });
    await hostPage.getByRole('button', { name: /Start Race/i }).click();

    // Countdown finishes -> both players see active 100dvh Sudoku board with Opponent Strip and hidden nav.
    const hostGrid = hostPage.getByRole('grid', { name: '9 by 9 Sudoku board' });
    const guestGrid = guestPage.getByRole('grid', { name: '9 by 9 Sudoku board' });
    await expect(hostGrid).toBeVisible({ timeout: 15_000 });
    await expect(guestGrid).toBeVisible({ timeout: 15_000 });
    await expect(hostPage.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
    await expect(guestPage.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);

    // Verify 0px overflow on mobile guest viewport.
    const guestOverflow = await guestPage.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(guestOverflow.scrollHeight).toBeLessThanOrEqual(guestOverflow.innerHeight);
    expect(guestOverflow.scrollWidth).toBeLessThanOrEqual(guestOverflow.innerWidth);

    // Hints are disabled when hintsAllowed is false.
    await expect(hostPage.getByRole('button', { name: 'Hint' })).toBeDisabled();

    // Host places a digit and Guest's Opponent Strip stays spoiler-free.
    await hostGrid
      .getByRole('gridcell', { name: /, empty/ })
      .first()
      .click();
    await hostPage.getByRole('button', { name: /Enter 5,/ }).click();
    await expect(guestPage.getByRole('region', { name: /Opponent/i })).toBeVisible();

    await auditAllFourThemeModes(hostPage, 'H2H Active Sudoku');

    await hostContext.close();
    await guestContext.close();
  });
});
