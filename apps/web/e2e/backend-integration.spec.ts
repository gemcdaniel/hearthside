import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import {
  completeOfflineOnboarding,
  ensureServiceWorkerReady,
  expectNoSevereAxeViolations,
  goToTab,
  launchDailyEasy,
  launchStandardSudoku,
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

test.describe('Phase 4 Full-Stack Go Server + Single-Container PWA E2E', () => {
  test.describe.configure({ mode: 'serial' });

  let tmpDir = '';
  let serverProc: ChildProcess | null = null;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearthside-e2e-'));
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
    const dbPath = path.join(tmpDir, 'e2e.db');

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
        HEARTHSIDE_PUZZLE_SCHEDULER_ENABLED: 'true',
        HEARTHSIDE_PUZZLE_POOL_TARGET: '3',
        HEARTHSIDE_PUZZLE_POOL_LOW_WATER: '1',
        HEARTHSIDE_PUZZLE_POOL_MAX_TOTAL: '10',
        HEARTHSIDE_DAILY_LOOKAHEAD_DAYS: '0',
        // E2E suites share 127.0.0.1; rate limiting is verified in Go security_test.go.
        HEARTHSIDE_RATE_LIMIT_ENABLED: 'false',
      },
      stdio: 'pipe',
    });

    await waitForHealth(serverOrigin);
  });

  test.afterAll(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          serverProc?.kill('SIGKILL');
          resolve();
        }, 3000);
        serverProc?.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('supports offline-first local play, bootstrap, D29 linking, child profiles, invites, server sync, offline reload, and WCAG 2.1 AA', async ({
    page,
  }) => {
    // 1. Local offline-first play works before signing in and saves progress locally.
    await page.goto(serverOrigin);
    await completeOfflineOnboarding(page);

    await launchStandardSudoku(page, 'Easy');
    const grid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
    await expect(grid).toBeVisible();

    const firstEmpty = grid.getByRole('gridcell', { name: /, empty/ }).first();
    const emptyLabel = (await firstEmpty.getAttribute('aria-label')) ?? '';
    const coordMatch = /Row \d+, Column \d+/.exec(emptyLabel)?.[0] ?? 'Row 1, Column 1';
    await firstEmpty.click();
    await page.getByRole('button', { name: /Enter 5,/ }).click();
    await expect(grid.getByRole('gridcell', { name: new RegExp(coordMatch) })).toContainText('5');

    await page.getByRole('button', { name: 'Back to Library' }).click();
    await expect(page.getByRole('region', { name: 'Continue Playing' })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Games' }).getByRole('button', { name: /Easy Resume/ }),
    ).toBeVisible();

    // 2. Navigate to Settings -> Account & Sync -> audit signed-out UI (Light & Dark), then bootstrap.
    await goToTab(page, 'Settings');
    const lookCard = page.getByRole('region', { name: 'Look and Sound' });
    const accountCard = page.getByRole('region', { name: 'Account and Sync' });
    await expect(accountCard.getByRole('heading', { name: 'Set Up Household' })).toBeVisible();

    await expectNoSevereAxeViolations(page, 'Signed-out Settings Account UI (Light)');
    await lookCard.getByRole('button', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(11, 17, 32)');
    await expectNoSevereAxeViolations(page, 'Signed-out Settings Account UI (Dark)');
    await lookCard.getByRole('button', { name: 'Light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(248, 250, 252)');

    const bootstrapForm = accountCard.getByRole('form', { name: 'Set Up Household' });
    await bootstrapForm.getByLabel('Household name').fill('The Oakwood Family');
    await bootstrapForm.getByLabel('Your display name').fill('Alex');
    await bootstrapForm.getByLabel('Email address').fill('alex@example.com');
    await bootstrapForm.getByLabel('Password (min 10 characters)').fill('oakwood-pass-123');
    await bootstrapForm.getByRole('button', { name: 'Set Up Household' }).click();

    await expect(accountCard.getByText('The Oakwood Family')).toBeVisible();
    await expect(accountCard.getByText(/Signed in as Alex/)).toBeVisible();

    // 3. D29: Return to Play and confirm existing local profile save was NOT wiped after bootstrap.
    await goToTab(page, 'Play');
    await launchStandardSudoku(page, 'Easy');
    const resumedGrid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
    await expect(resumedGrid.getByRole('gridcell', { name: new RegExp(coordMatch) })).toContainText(
      '5',
    );
    await page.getByRole('button', { name: 'Back to Library' }).click();

    // 4. On Family: Link local Player 1 -> Alex, add Child Profile ("Sammy"), Add to Device.
    await goToTab(page, 'Family');
    const familyScreen = page.getByRole('region', { name: 'Family' });
    await familyScreen.getByRole('button', { name: 'Link Local' }).click();
    await expect(familyScreen.getByText('On device (Alex)')).toBeVisible();

    const addChildForm = familyScreen.getByRole('form', { name: 'Add Child Profile' });
    await addChildForm.getByLabel('Add child profile (no email or password needed)').fill('Sammy');
    await addChildForm.getByRole('button', { name: 'Child avatar fox' }).click();
    await addChildForm.getByRole('button', { name: 'Child accent amber' }).click();
    await addChildForm.getByRole('button', { name: 'Add Child Profile' }).click();

    await expect(familyScreen.getByText('Added child profile "Sammy".')).toBeVisible();
    await familyScreen.getByRole('button', { name: 'Add to Device' }).first().click();

    await expect(page.getByRole('button', { name: /Active profile: Sammy/ })).toBeVisible();

    // Verify mobile (390x844) Household Profiles layout, centered badge, inline Friends checkbox, and adult avatar edit
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(mobileOverflow.scrollWidth).toBeLessThanOrEqual(mobileOverflow.innerWidth);

    const onDeviceBadge = familyScreen.getByText('On device (Alex)', { exact: true });
    const badgeBox = await onDeviceBadge.boundingBox();
    expect(badgeBox).not.toBeNull();
    expect(badgeBox!.height).toBeLessThanOrEqual(30);

    for (const memberName of ['Alex', 'Sammy']) {
      const label = familyScreen.locator('label.hs-friends-toggle', {
        has: page.getByLabel(`Show ${memberName} on Friends leaderboards`),
      });
      const inputBox = await label.locator('input[type="checkbox"]').boundingBox();
      const spanBox = await label.locator('span').boundingBox();
      expect(inputBox).not.toBeNull();
      expect(spanBox).not.toBeNull();
      expect(inputBox!.x).toBeLessThan(spanBox!.x);
      const inputCenterY = inputBox!.y + inputBox!.height / 2;
      const spanCenterY = spanBox!.y + spanBox!.height / 2;
      expect(Math.abs(inputCenterY - spanCenterY)).toBeLessThan(12);
    }

    const alexMemberCard = familyScreen.getByRole('article', { name: 'Household member Alex' });
    await alexMemberCard.getByRole('button', { name: 'Edit Alex' }).click();
    await alexMemberCard.getByRole('button', { name: 'Alex avatar owl' }).click();
    await alexMemberCard.getByRole('button', { name: 'Save Profile' }).click();
    await expect(familyScreen.getByText('Updated profile "Alex".')).toBeVisible();
    const whosPlaying = familyScreen.getByRole('region', { name: "Who's Playing" });
    await expect(
      whosPlaying.getByRole('button', { name: /^Alex/ }).locator('img.hs-avatar-img'),
    ).toHaveAttribute('src', /owl/);

    await page.setViewportSize({ width: 1280, height: 800 });

    // Verify kid-friendly default in Settings and audit signed-in Settings & Family in Light/Dark modes.
    await goToTab(page, 'Settings');
    await expect(page.getByLabel('Flag wrong values live (kid-friendly)')).toBeChecked();
    await expectNoSevereAxeViolations(page, 'Signed-in Settings Account UI (Light)');
    await lookCard.getByRole('button', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(11, 17, 32)');
    await expectNoSevereAxeViolations(page, 'Signed-in Settings Account UI (Dark)');

    await goToTab(page, 'Family');
    await expectNoSevereAxeViolations(page, 'Signed-in Family UI (Dark)');

    await goToTab(page, 'Settings');
    await lookCard.getByRole('button', { name: 'Light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(248, 250, 252)');

    // 5. On Family, create join_household invite link, capture URL, sign out in Settings, verify local profiles intact.
    await goToTab(page, 'Family');
    const inviteForm = familyScreen.getByRole('form', { name: 'Create Invite' });
    await inviteForm.getByLabel('Invite type').selectOption('join_household');
    await inviteForm.getByLabel('Email hint (optional)').fill('jordan@example.com');
    await inviteForm.getByRole('button', { name: 'Create Invite' }).click();

    const inviteUrlInput = familyScreen.getByLabel('One-time invite link');
    await expect(inviteUrlInput).toBeVisible();
    const inviteUrl = await inviteUrlInput.inputValue();
    expect(inviteUrl).toContain('/?invite=');

    await goToTab(page, 'Settings');
    await accountCard.getByRole('button', { name: 'Sign Out' }).click();
    await expect(accountCard.getByRole('button', { name: 'Sign In' }).first()).toBeVisible();

    await goToTab(page, 'Play');
    await expect(page.getByText('Welcome, Sammy')).toBeVisible();

    // 6. Follow captured invite URL -> URL bar stripped -> Settings Account & Sync opens prefilled -> register Jordan.
    await page.goto(inviteUrl);
    await expect(page).toHaveURL(`${serverOrigin}/`);
    await expect(
      page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Settings' }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(accountCard.getByLabel('Invite code')).not.toHaveValue('');

    const redeemForm = accountCard.getByRole('form', { name: 'Redeem Invite' });
    await redeemForm.getByLabel('Your display name').fill('Jordan');
    await redeemForm.getByLabel('Email address').fill('jordan@example.com');
    await redeemForm.getByLabel('Password (min 10 characters)').fill('jordan-pass-123');
    await redeemForm.getByRole('button', { name: 'Create Account from Invite' }).click();

    await expect(accountCard.getByText('The Oakwood Family')).toBeVisible();
    await expect(accountCard.getByText(/Signed in as Jordan/)).toBeVisible();

    await accountCard.getByRole('button', { name: 'Sync Now' }).first().click();
    await expect(accountCard.getByText(/Server sync: [1-9]\d* cached bank/)).toBeVisible({
      timeout: 20_000,
    });

    // 7. Return to Play, ensure Service Worker controls the page, go offline, reload, open cached Daily & run WASM hint.
    await goToTab(page, 'Play');
    await ensureServiceWorkerReady(page);

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedRequests: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('requestfailed', (req) =>
      failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`),
    );

    await page.context().setOffline(true);
    await page.reload();
    await expect(page.getByText('Welcome, Sammy')).toBeVisible({ timeout: 15_000 });

    await launchDailyEasy(page);
    const offlineDailyGrid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
    await expect(offlineDailyGrid).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: 'Hint' }).click();
    await expect(page.getByTestId('sudoku-hint-card')).toBeVisible({ timeout: 15_000 });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedRequests).toEqual([]);
  });
});
