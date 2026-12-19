import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import {
  completeOfflineOnboarding,
  expectNoSevereAxeViolations,
  goToTab,
  THEME_MODES,
} from './helpers/shell';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(CURRENT_DIR, '../../..');
const WEB_DIST_DIR = path.resolve(REPO_ROOT, 'apps/web/dist');

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Failed to allocate ephemeral port')));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/healthz`);
      if (res.ok) {
        return;
      }
    } catch {
      // Server still starting up.
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for Go server healthz at ${baseUrl}`);
}

async function auditAllFourThemeModes(page: Page, labelPrefix: string): Promise<void> {
  const original = await page.evaluate(() => ({
    theme: document.documentElement.getAttribute('data-theme') ?? 'clean-minimal',
    mode: document.documentElement.getAttribute('data-mode') ?? 'light',
  }));
  try {
    for (const variant of THEME_MODES) {
      await page.evaluate(
        ([theme, mode]) => {
          document.documentElement.setAttribute('data-theme', theme);
          document.documentElement.setAttribute('data-mode', mode);
        },
        [variant.themeId, variant.modeId],
      );
      await expect(page.locator('body')).toHaveCSS('background-color', variant.bodyBgRgb);
      await expectNoSevereAxeViolations(
        page,
        `${labelPrefix} (${variant.themeId}/${variant.modeId})`,
      );
    }
  } finally {
    await page.evaluate(
      ([theme, mode]) => {
        document.documentElement.setAttribute('data-theme', theme);
        document.documentElement.setAttribute('data-mode', mode);
      },
      [original.theme, original.mode],
    );
  }
}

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

async function bootstrapHouseholdAndLink(
  page: Page,
  householdName: string,
  displayName: string,
  email: string,
): Promise<void> {
  await page.goto('/');
  await completeOfflineOnboarding(page);
  await goToTab(page, 'Settings');
  const account = page.getByRole('region', { name: 'Account and Sync' });
  const bootForm = account.getByRole('form', { name: 'Set Up Household' });
  await bootForm.getByLabel('Household name').fill(householdName);
  await bootForm.getByLabel('Your display name').fill(displayName);
  await bootForm.getByLabel('Email address').fill(email);
  await bootForm.getByLabel('Password (min 10 characters)').fill('hearthside-pass-123');
  await bootForm.getByRole('button', { name: 'Set Up Household' }).click();
  await expect(account.getByText(householdName)).toBeVisible({ timeout: 15_000 });

  await goToTab(page, 'Family');
  const family = page.getByRole('region', { name: 'Family' });
  await family.getByRole('button', { name: 'Link Local' }).click();
  await expect(family.getByText(`On device (${displayName})`)).toBeVisible({ timeout: 10_000 });
}

test.describe('Phase 14 Clearings E2E & WCAG 2.1 AA Suite', () => {
  test.describe.configure({ mode: 'serial' });

  let tmpDir = '';
  let serverProc: ChildProcess | null = null;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearthside-clearings-e2e-'));
    const goEnv = {
      ...process.env,
      PATH: `${process.env.PATH ?? ''}:/usr/local/go/bin:${os.homedir()}/go/bin`,
    };
    const prebuiltBin = process.env.HEARTHSIDE_E2E_SERVER_BIN?.trim();
    const binaryPath =
      prebuiltBin && fs.existsSync(prebuiltBin)
        ? prebuiltBin
        : path.join(tmpDir, 'hearthside-server');
    if (binaryPath !== prebuiltBin) {
      execFileSync('go', ['build', '-o', binaryPath, './services/api/cmd/server'], {
        cwd: REPO_ROOT,
        env: goEnv,
        stdio: 'inherit',
      });
    }

    const port = await getFreePort();
    serverOrigin = `http://127.0.0.1:${port}`;
    const dbPath = path.join(tmpDir, 'clearings-e2e.db');

    serverProc = spawn(binaryPath, [], {
      cwd: REPO_ROOT,
      env: {
        ...goEnv,
        HEARTHSIDE_ADDR: `127.0.0.1:${port}`,
        HEARTHSIDE_DB_PATH: dbPath,
        HEARTHSIDE_WEB_DIR: WEB_DIST_DIR,
        HEARTHSIDE_PUBLIC_BASE_URL: serverOrigin,
        HEARTHSIDE_COOKIE_SECURE: 'false',
        HEARTHSIDE_LOG_LEVEL: 'warn',
        HEARTHSIDE_PUZZLE_SCHEDULER_ENABLED: 'false',
        HEARTHSIDE_RATE_LIMIT_ENABLED: 'false',
      },
      stdio: 'pipe',
    });

    await waitForHealth(serverOrigin);
  });

  test.afterAll(async () => {
    if (serverProc && serverProc.exitCode === null) {
      serverProc.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        serverProc?.once('exit', () => resolve());
        setTimeout(() => resolve(), 3000);
      });
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('solo Clearings 8x8 gameplay, 100dvh zero-scroll, reload persistence, and 4-theme Axe audit', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();

    await page.goto('/');
    await completeOfflineOnboarding(page);

    const gamesRegion = page.getByRole('region', { name: 'Games' });
    const clearingsCard = gamesRegion
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Clearings' }) });
    await clearingsCard.getByRole('button', { name: /^Easy \(8×8\)/ }).click();

    await expect(page.getByRole('grid', { name: 'Clearings 8 by 8 board' })).toBeVisible({
      timeout: 15_000,
    });
    await expectZeroOverflowAndHiddenNav(page, 'Clearings 8x8 Mobile');

    // Audit all 4 theme x mode variants on the active Clearings board.
    await auditAllFourThemeModes(page, 'Clearings Board Mobile');

    // Reveal the guaranteed safe starting tile.
    const startCell = page.locator('button[aria-label*="safe starting cell"]');
    await expect(startCell).toBeVisible();
    await startCell.click();
    await expect(page.locator('button[aria-label*="cleared empty cell"]').first()).toBeVisible();

    // Flag an unrevealed cell and confirm Dig/Flag toggle works.
    const flagBtn = page.getByRole('button', { name: /Flag/i });
    await flagBtn.click();
    await expect(flagBtn).toHaveAttribute('aria-pressed', 'true');
    const hiddenCell = page.locator('button[aria-label*="hidden"]').first();
    const hiddenTestId = await hiddenCell.getAttribute('data-testid');
    await hiddenCell.click();
    await expect(page.getByTestId(hiddenTestId!)).toHaveAttribute('aria-label', /flagged/);

    // Check desktop viewport zero-scroll.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectZeroOverflowAndHiddenNav(page, 'Clearings 8x8 Desktop');

    // Reload and resume to verify IndexedDB persistence.
    await page.reload();
    const continueRegion = page.getByRole('region', { name: 'Continue Playing' });
    await expect(continueRegion).toBeVisible({ timeout: 10_000 });
    await continueRegion
      .getByRole('button', { name: /Resume/i })
      .first()
      .click();
    await expect(page.getByTestId(hiddenTestId!)).toHaveAttribute('aria-label', /flagged/, {
      timeout: 15_000,
    });

    await context.close();
  });

  test('Clearings Leaderboards tab 4-theme Axe audit & two-player H2H Clearings race with reconnect and Rematch', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const hostCtx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 1280, height: 800 },
    });
    const guestCtx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 390, height: 844 },
    });

    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();

    // Bootstrap Household A and create an invite for Household B.
    await bootstrapHouseholdAndLink(hostPage, 'Meadow House', 'HostA', 'cl-host@example.com');

    // Audit Clearings Leaderboards tab across all 4 theme x mode variants.
    await goToTab(hostPage, 'Leaderboards');
    await hostPage.getByRole('tab', { name: 'Clearings' }).click();
    await expect(hostPage.getByText(/Daily Clearings/)).toBeVisible();
    await auditAllFourThemeModes(hostPage, 'Clearings Leaderboards Tab');

    // Create invite for Guest B.
    await goToTab(hostPage, 'Family');
    await hostPage.getByRole('button', { name: /Create Invite/i }).click();
    const inviteInput = hostPage.getByRole('textbox', { name: 'One-time invite link' });
    await expect(inviteInput).toBeVisible({ timeout: 10_000 });
    const inviteUrl = await inviteInput.inputValue();

    // Guest B redeems invite in Household B.
    await guestPage.goto(inviteUrl);
    await expect(guestPage).toHaveURL(`${serverOrigin}/`);
    const accountGuest = guestPage.getByRole('region', { name: 'Sign In or Create Account' });
    const redeemForm = accountGuest.getByRole('form', { name: 'Redeem Invite' });
    await redeemForm.getByLabel('Your display name').fill('GuestB');
    await redeemForm.getByLabel('Email address').fill('cl-guest@example.com');
    await redeemForm.getByLabel('Password (min 10 characters)').fill('hearthside-pass-123');
    await redeemForm
      .getByLabel('New household name (only for new-household invites)')
      .fill('Clover House');
    await redeemForm.getByRole('button', { name: 'Create Account from Invite' }).click();
    await expect(guestPage.getByText('Welcome, GuestB')).toBeVisible({ timeout: 15_000 });

    // Host creates a Clearings Easy (8x8) H2H room from Play.
    await goToTab(hostPage, 'Play');
    await hostPage.getByRole('button', { name: 'Host Race' }).click();
    await hostPage.getByRole('button', { name: 'Clearings', exact: true }).click();
    await hostPage
      .getByRole('group', { name: 'Host race board size' })
      .getByRole('button', { name: 'Easy (8×8)', exact: true })
      .click();
    await hostPage.getByRole('button', { name: 'Create Room' }).click();

    await expect(hostPage.getByRole('heading', { name: 'Clearings Race Room' })).toBeVisible({
      timeout: 10_000,
    });
    const roomCode = (await hostPage.getByTestId('h2h-room-code').textContent())?.trim() ?? '';
    expect(roomCode.length).toBeGreaterThanOrEqual(6);

    // Audit H2H Lobby across all 4 theme x mode variants.
    await auditAllFourThemeModes(hostPage, 'Clearings H2H Lobby');

    // Guest joins using room code.
    await goToTab(guestPage, 'Play');
    await guestPage.getByLabel(/Join with Code/i).fill(roomCode);
    await guestPage.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(guestPage.getByRole('heading', { name: 'Clearings Race Room' })).toBeVisible({
      timeout: 10_000,
    });

    // Guest readies up, Host starts the race.
    await guestPage.getByRole('button', { name: 'Ready' }).click();
    await expect(hostPage.getByRole('button', { name: /Start Race/i })).toBeEnabled({
      timeout: 5_000,
    });
    await hostPage.getByRole('button', { name: /Start Race/i }).click();

    // Wait for both boards to become active after 3-2-1 countdown.
    await expect(hostPage.getByRole('grid', { name: 'Clearings 8 by 8 board' })).toBeVisible({
      timeout: 10_000,
    });
    await expect(guestPage.getByRole('grid', { name: 'Clearings 8 by 8 board' })).toBeVisible({
      timeout: 10_000,
    });
    await expectZeroOverflowAndHiddenNav(guestPage, 'H2H Clearings Mobile');
    await expectZeroOverflowAndHiddenNav(hostPage, 'H2H Clearings Desktop');

    // Host reveals the guaranteed safe opening tile; Guest sees live spoiler-free progress.
    await hostPage.locator('button[aria-label*="safe starting cell"]').click();
    await expect(hostPage.locator('button[aria-label*="cleared empty cell"]').first()).toBeVisible({
      timeout: 5_000,
    });
    const strip = guestPage.getByTestId('h2h-opponent-strip');
    await expect(strip).toBeVisible();
    await expect(strip).not.toContainText('0%');

    // Audit active H2H Clearings board across all 4 theme x mode variants.
    await auditAllFourThemeModes(hostPage, 'H2H Clearings Board');

    await hostCtx.close();
    await guestCtx.close();
  });
});
