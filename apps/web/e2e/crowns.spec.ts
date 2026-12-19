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
      if (res.ok) return;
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

test.describe('Phase 15 Crowns E2E & WCAG 2.1 AA Suite', () => {
  test.describe.configure({ mode: 'serial' });

  let tmpDir = '';
  let serverProc: ChildProcess | null = null;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearthside-crowns-e2e-'));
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
    const dbPath = path.join(tmpDir, 'crowns-e2e.db');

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

  test('solo Crowns 6x6 gameplay, conflict detection, undo, 100dvh zero-scroll, reload persistence, and 4-theme Axe audit', async ({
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
    const crownsCard = gamesRegion
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Crowns' }) });
    await crownsCard.getByRole('button', { name: /^Easy \(6×6\)/ }).click();

    await expect(page.getByRole('grid', { name: 'Crowns 6 by 6 board' })).toBeVisible({
      timeout: 15_000,
    });
    await expectZeroOverflowAndHiddenNav(page, 'Crowns 6x6 Mobile');

    // Audit all 4 theme x mode variants on active Crowns board.
    await auditAllFourThemeModes(page, 'Crowns Board Mobile');

    // Place two adjacent crowns to verify conflict detection & warning.
    const c00 = page.getByTestId('crowns-cell-0-0');
    const c01 = page.getByTestId('crowns-cell-0-1');
    await c00.focus();
    await c00.press('c');
    await c01.focus();
    await c01.press('c');
    await expect(c00).toHaveAttribute('aria-label', /conflict/);
    await expect(c01).toHaveAttribute('aria-label', /conflict/);

    // Undo removes the conflicting second crown.
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(c01).toHaveAttribute('data-state', 'empty');
    await expect(c00).not.toHaveAttribute('aria-label', /conflict/);

    // Desktop zero-scroll check.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectZeroOverflowAndHiddenNav(page, 'Crowns 6x6 Desktop');

    // Reload and resume to verify IndexedDB persistence.
    await page.reload();
    const continueRegion = page.getByRole('region', { name: 'Continue Playing' });
    await expect(continueRegion).toBeVisible({ timeout: 10_000 });
    await continueRegion
      .getByRole('button', { name: /Resume/i })
      .first()
      .click();
    await expect(page.getByTestId('crowns-cell-0-0')).toHaveAttribute('data-state', 'crown', {
      timeout: 15_000,
    });

    await context.close();
  });

  test('Crowns Leaderboards tab 4-theme Axe audit & two-player H2H Crowns race', async ({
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

    await bootstrapHouseholdAndLink(hostPage, 'Crown House', 'HostA', 'cr-host@example.com');

    // Audit Crowns Leaderboards tab across all 4 theme x mode variants.
    await goToTab(hostPage, 'Leaderboards');
    await hostPage.getByRole('tab', { name: 'Crowns' }).click();
    await expect(hostPage.getByText(/Daily Crowns/)).toBeVisible();
    await auditAllFourThemeModes(hostPage, 'Crowns Leaderboards Tab');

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
    await redeemForm.getByLabel('Email address').fill('cr-guest@example.com');
    await redeemForm.getByLabel('Password (min 10 characters)').fill('hearthside-pass-123');
    await redeemForm
      .getByLabel('New household name (only for new-household invites)')
      .fill('Scepter House');
    await redeemForm.getByRole('button', { name: 'Create Account from Invite' }).click();
    await expect(guestPage.getByText('Welcome, GuestB')).toBeVisible({ timeout: 15_000 });

    // Host creates a Crowns Easy (6x6) H2H room from Play.
    await goToTab(hostPage, 'Play');
    await hostPage.getByRole('button', { name: 'Host Race' }).click();
    await hostPage.getByRole('button', { name: 'Crowns', exact: true }).click();
    await hostPage
      .getByRole('group', { name: 'Host race board size' })
      .getByRole('button', { name: 'Easy (6×6)', exact: true })
      .click();
    await hostPage.getByRole('button', { name: 'Create Room' }).click();

    await expect(hostPage.getByRole('heading', { name: 'Crowns Race Room' })).toBeVisible({
      timeout: 10_000,
    });
    const roomCode = (await hostPage.getByTestId('h2h-room-code').textContent())?.trim() ?? '';
    expect(roomCode.length).toBeGreaterThanOrEqual(6);

    // Audit H2H Lobby across all 4 theme x mode variants.
    await auditAllFourThemeModes(hostPage, 'Crowns H2H Lobby');

    // Guest joins using room code.
    await goToTab(guestPage, 'Play');
    await guestPage.getByLabel(/Join with Code/i).fill(roomCode);
    await guestPage.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(guestPage.getByRole('heading', { name: 'Crowns Race Room' })).toBeVisible({
      timeout: 10_000,
    });

    // Guest readies up, Host starts the race.
    await guestPage.getByRole('button', { name: 'Ready' }).click();
    await expect(hostPage.getByRole('button', { name: /Start Race/i })).toBeEnabled({
      timeout: 5_000,
    });
    await hostPage.getByRole('button', { name: /Start Race/i }).click();

    // Wait for both boards after 3-2-1 countdown.
    await expect(hostPage.getByRole('grid', { name: 'Crowns 6 by 6 board' })).toBeVisible({
      timeout: 10_000,
    });
    await expect(guestPage.getByRole('grid', { name: 'Crowns 6 by 6 board' })).toBeVisible({
      timeout: 10_000,
    });
    await expectZeroOverflowAndHiddenNav(guestPage, 'H2H Crowns Mobile');
    await expectZeroOverflowAndHiddenNav(hostPage, 'H2H Crowns Desktop');

    // Host places 1 valid crown; Guest sees live spoiler-free Opponent Strip update.
    const hc00 = hostPage.getByTestId('crowns-cell-0-0');
    await hc00.focus();
    await hc00.press('c');
    const strip = guestPage.getByTestId('h2h-opponent-strip');
    await expect(strip).toBeVisible();
    await expect(strip).toContainText('1/6 crowns');

    // Audit active H2H Crowns board across all 4 theme x mode variants.
    await auditAllFourThemeModes(hostPage, 'H2H Crowns Board');

    await hostCtx.close();
    await guestCtx.close();
  });
});
