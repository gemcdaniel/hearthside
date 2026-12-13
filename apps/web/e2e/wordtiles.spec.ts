import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  completeOfflineOnboarding,
  expectAllVisibleImagesLoaded,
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

async function submitWordViaKeyboard(page: Page, word: string): Promise<void> {
  for (const ch of word.toUpperCase()) {
    await page.keyboard.press(ch);
  }
  await page.keyboard.press('Enter');
}

async function clearWordViaKeyboard(page: Page, length: number): Promise<void> {
  for (let i = 0; i < length; i += 1) {
    await page.keyboard.press('Backspace');
  }
}

test.describe('Phase 10 Wordtiles E2E & WCAG 2.1 AA Suite', () => {
  test.describe.configure({ mode: 'serial' });

  let tmpDir = '';
  let serverProc: ChildProcess | null = null;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearthside-wordtiles-e2e-'));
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
    const dbPath = path.join(tmpDir, 'wordtiles-e2e.db');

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

  test('plays 4/5/6-letter Wordtiles offline with Hard Mode, 100dvh zero-scroll, and 4-theme Axe', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    let allowOfflineNoise = false;

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !allowOfflineNoise) {
        consoleErrors.push(msg.text());
      }
    });

    try {
      await page.goto(serverOrigin);
      await completeOfflineOnboarding(page);
      await expectAllVisibleImagesLoaded(page, 'Play screen with Wordtiles cover');

      const wordtilesCard = page.locator('.hs-boutique-game-card', { hasText: 'Wordtiles' });
      await expect(wordtilesCard).toBeVisible();

      // Verify 4-Letter & 6-Letter launch and 100dvh zero-scroll
      for (const [label, gridName] of [
        ['4-Letter', '6 by 4 Wordtiles board'],
        ['6-Letter', '6 by 6 Wordtiles board'],
      ] as const) {
        await wordtilesCard.getByRole('button', { name: label, exact: true }).click();
        await expect(page.getByRole('grid', { name: gridName })).toBeVisible({ timeout: 20_000 });
        await expectZeroOverflowAndHiddenNav(page, `Wordtiles ${label} Desktop`);
        await page.getByRole('button', { name: 'Back to Library' }).click();
        await expect(wordtilesCard).toBeVisible();
      }

      // Enable Hard Mode in Settings -> Gameplay -> Wordtiles
      await goToTab(page, 'Settings');
      const hardModeCheckbox = page.getByLabel(
        'Hard Mode (revealed hints must be used in subsequent guesses)',
      );
      await hardModeCheckbox.check();
      await expect(hardModeCheckbox).toBeChecked();

      await goToTab(page, 'Play');
      await wordtilesCard.getByRole('button', { name: '5-Letter', exact: true }).click();
      await expect(page.getByRole('grid', { name: '6 by 5 Wordtiles board' })).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.locator('.hs-wt-hard-pill')).toHaveText('Hard');

      // Audit all 4 theme x mode variants on active 5-letter board + keyboard
      await auditAllFourThemeModes(page, 'Wordtiles 5-Letter Active Board');

      // Invalid word toast + valid guess commit
      await submitWordViaKeyboard(page, 'ZZZZZ');
      await expect(page.getByRole('status')).toContainText('Not in word list');
      await clearWordViaKeyboard(page, 5);
      await submitWordViaKeyboard(page, 'CRANE');
      await expect(page.getByRole('gridcell', { name: /^Row 1, letter 1: C,/ })).toBeVisible({
        timeout: 10_000,
      });

      // Mobile viewport 390x844 zero-scroll check
      await page.setViewportSize({ width: 390, height: 844 });
      await expectZeroOverflowAndHiddenNav(page, 'Wordtiles 5-Letter Mobile 390x844');

      // Offline cold-reload resilience
      allowOfflineNoise = true;
      await context.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await completeOfflineOnboarding(page);
      await expect(wordtilesCard).toBeVisible({ timeout: 15_000 });
      await wordtilesCard.getByRole('button', { name: /^5-Letter/ }).click();
      await expect(page.getByRole('grid', { name: '6 by 5 Wordtiles board' })).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByRole('gridcell', { name: /^Row 1, letter 1: C,/ })).toBeVisible();

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('supports Quordle 2x2 mobile overview, tap-to-focus, 100dvh fit, and 4-theme Axe', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    try {
      await page.goto(serverOrigin);
      await completeOfflineOnboarding(page);

      const wordtilesCard = page.locator('.hs-boutique-game-card', { hasText: 'Wordtiles' });
      await wordtilesCard.getByRole('button', { name: 'Quordle', exact: true }).click();

      const quordleWrap = page.locator('.hs-wt-quordle-wrap');
      await expect(quordleWrap).toBeVisible({ timeout: 20_000 });
      await expect(quordleWrap).toHaveAttribute('data-focused', 'none');
      await expectZeroOverflowAndHiddenNav(page, 'Quordle Mobile 390x844 Overview');

      await auditAllFourThemeModes(page, 'Quordle Mobile 2x2 Overview');

      await submitWordViaKeyboard(page, 'CRANE');
      await expect(
        page.getByRole('grid', { name: 'Board 1' }).getByRole('gridcell', {
          name: /^Board 1, row 1, letter 1: C,/,
        }),
      ).toBeVisible({ timeout: 10_000 });
      await expect(
        page.getByRole('grid', { name: 'Board 4' }).getByRole('gridcell', {
          name: /^Board 4, row 1, letter 1: C,/,
        }),
      ).toBeVisible();

      // Tap-to-focus Board 1 and return to All 4
      await page.getByRole('button', { name: /Board 1.*Focus/ }).click();
      await expect(quordleWrap).toHaveAttribute('data-focused', '0');
      await expectZeroOverflowAndHiddenNav(page, 'Quordle Mobile 390x844 Focused');

      await page.getByRole('button', { name: 'All 4', exact: true }).click();
      await expect(quordleWrap).toHaveAttribute('data-focused', 'none');
    } finally {
      await context.close();
    }
  });

  test('creates and solves Family Word Challenge without leaking secret word, plus 4-theme Axe', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    try {
      await page.goto(serverOrigin);
      await completeOfflineOnboarding(page);

      // Bootstrap Household A and link local profile
      await goToTab(page, 'Settings');
      const account = page.getByRole('region', { name: 'Account and Sync' });
      const bootForm = account.getByRole('form', { name: 'Set Up Household' });
      await bootForm.getByLabel('Household name').fill('Cedar Family');
      await bootForm.getByLabel('Your display name').fill('Morgan');
      await bootForm.getByLabel('Email address').fill('morgan@example.com');
      await bootForm.getByLabel('Password (min 10 characters)').fill('cedar-pass-123');
      await bootForm.getByRole('button', { name: 'Set Up Household' }).click();
      await expect(account.getByText('Cedar Family')).toBeVisible({ timeout: 15_000 });

      await goToTab(page, 'Family');
      const family = page.getByRole('region', { name: 'Family' });
      await family.getByRole('button', { name: 'Link Local' }).click();
      await expect(family.getByText('On device (Morgan)')).toBeVisible({ timeout: 10_000 });

      // Create a second household profile (Sam) and add to device
      const addChildForm = family.getByRole('form', { name: 'Add Child Profile' });
      await addChildForm.getByLabel('Add child profile (no email or password needed)').fill('Sam');
      await addChildForm.getByRole('button', { name: 'Add Child Profile' }).click();
      await expect(family.getByText('Sam', { exact: true })).toBeVisible({ timeout: 10_000 });
      await family.getByRole('button', { name: 'Add to Device' }).first().click();

      // Back on Play as Morgan -> Create Challenge
      await goToTab(page, 'Play');
      const challengesCard = page.getByRole('region', { name: 'Family Word Challenges' });
      await expect(challengesCard).toBeVisible();
      await challengesCard.getByRole('button', { name: '+ Create Challenge' }).click();

      const createDialog = page.getByRole('dialog', { name: 'Create Family Word Challenge' });
      await expect(createDialog).toBeVisible();
      await auditAllFourThemeModes(page, 'Create Family Word Challenge Modal');

      const wordInput = createDialog.getByLabel('Secret Word (5 letters)');
      await wordInput.fill('ZZZZZ');
      await expect(createDialog.getByText('Not in word list')).toBeVisible({ timeout: 10_000 });
      await expect(createDialog.getByRole('button', { name: 'Post Challenge' })).toBeDisabled();

      await wordInput.fill('CRANE');
      await expect(createDialog.getByText('Valid word')).toBeVisible({ timeout: 10_000 });
      await createDialog.getByRole('button', { name: 'Post Challenge' }).click();
      await expect(createDialog).toBeHidden({ timeout: 10_000 });

      // Switch to Morgan on Family tab and solve Sam's challenge
      await goToTab(page, 'Family');
      await family
        .getByRole('region', { name: "Who's Playing" })
        .getByRole('button', { name: /Morgan/ })
        .first()
        .click();
      await goToTab(page, 'Play');
      await expect(page.getByText('Welcome, Morgan')).toBeVisible({ timeout: 10_000 });
      await challengesCard.getByRole('button', { name: 'Play', exact: true }).click();
      await expect(page.getByRole('grid', { name: '6 by 5 Wordtiles board' })).toBeVisible({
        timeout: 20_000,
      });

      // Secret word must not leak in DOM while playing
      const bodyTextWhilePlaying = await page.evaluate(() => document.body.innerText);
      expect(bodyTextWhilePlaying.toUpperCase()).not.toContain('CRANE');

      await submitWordViaKeyboard(page, 'SLATE');
      await expect(
        page.getByRole('gridcell', {
          name: /^Row 1, letter 1: S, (?:correct spot|in word, wrong spot|not in word)/,
        }),
      ).toBeVisible({ timeout: 10_000 });

      await submitWordViaKeyboard(page, 'CRANE');
      const solvedHeading = page.getByRole('heading', { name: 'Word Solved!' });
      await expect(solvedHeading).toBeVisible({ timeout: 10_000 });

      const summaryModal = page.getByRole('dialog');
      await expect(summaryModal).toContainText('CRANE');
      const resultsList = summaryModal.getByRole('list', { name: 'Household Challenge Results' });
      await expect(resultsList).toContainText('Morgan');
      await expect(resultsList).toContainText('2/6');
    } finally {
      await context.close();
    }
  });

  test('runs two-player Head-to-Head Wordtiles race with spoiler-free pips, reconnect, podium, rematch, and 4-theme Axe', async ({
    browser,
  }) => {
    test.setTimeout(180_000);

    const hostContext: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      extraHTTPHeaders: { 'X-Forwarded-For': '203.0.113.41' },
    });
    const guestContext: BrowserContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      extraHTTPHeaders: { 'X-Forwarded-For': '203.0.113.42' },
    });

    const hostPage = await hostContext.newPage();
    const guestPage = await guestContext.newPage();

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const guestInboundFrames: string[] = [];

    for (const p of [hostPage, guestPage]) {
      p.on('pageerror', (err) => pageErrors.push(err.message));
      p.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text());
        }
      });
    }
    guestPage.on('websocket', (ws) => {
      ws.on('framereceived', (frame) => {
        if (typeof frame.payload === 'string') {
          guestInboundFrames.push(frame.payload);
        }
      });
    });

    try {
      // 1. Sign into Household A (Host, bootstrapped in prior test) and invite Household B (Guest)
      await hostPage.goto(serverOrigin);
      await completeOfflineOnboarding(hostPage);
      await goToTab(hostPage, 'Settings');
      const accountHost = hostPage.getByRole('region', { name: 'Account and Sync' });
      const signInForm = accountHost.getByRole('form', { name: 'Sign In' });
      await signInForm.getByLabel('Email address').fill('morgan@example.com');
      await signInForm.getByLabel('Password').fill('cedar-pass-123');
      await signInForm.getByRole('button', { name: 'Sign In' }).click();
      await expect(accountHost.getByText('Cedar Family')).toBeVisible({ timeout: 15_000 });

      await goToTab(hostPage, 'Family');
      const familyHost = hostPage.getByRole('region', { name: 'Family' });
      await familyHost.getByRole('button', { name: 'Link Local' }).first().click();
      await expect(familyHost.getByText('On device (Morgan)')).toBeVisible({ timeout: 10_000 });

      const inviteForm = familyHost.getByRole('form', { name: 'Create Invite' });
      await inviteForm.getByLabel('Invite type').selectOption('new_household');
      await inviteForm.getByLabel('Email hint (optional)').fill('blair-wt@example.com');
      await inviteForm.getByRole('button', { name: 'Create Invite' }).click();
      const inviteUrl = await familyHost.getByLabel('One-time invite link').inputValue();
      await goToTab(hostPage, 'Play');

      await guestPage.goto(inviteUrl);
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      const accountGuest = guestPage.getByRole('region', { name: 'Sign In or Create Account' });
      const redeemForm = accountGuest.getByRole('form', { name: 'Redeem Invite' });
      await redeemForm.getByLabel('Your display name').fill('Blair');
      await redeemForm.getByLabel('Email address').fill('blair-wt@example.com');
      await redeemForm.getByLabel('Password (min 10 characters)').fill('pine-pass-123');
      await redeemForm
        .getByLabel('New household name (only for new-household invites)')
        .fill('Pine Family');
      await redeemForm.getByRole('button', { name: 'Create Account from Invite' }).click();
      await expect(guestPage.getByText('Welcome, Blair')).toBeVisible({ timeout: 15_000 });

      // 2. Host creates Wordtiles 5-Letter race; Guest joins via /?room=<CODE>
      const h2hEntryHost = hostPage.getByRole('region', { name: 'Head-to-Head Race' });
      await h2hEntryHost.getByRole('button', { name: 'Host Race' }).click();
      const hostOptions = h2hEntryHost.getByRole('region', { name: 'Host Race Options' });
      await hostOptions.getByRole('button', { name: 'Wordtiles', exact: true }).click();
      await hostOptions.getByRole('button', { name: '5-Letter', exact: true }).click();
      await hostOptions.getByRole('button', { name: 'Create Room' }).click();

      const hostLobby = hostPage.getByRole('region', { name: 'Head-to-Head Lobby' });
      await expect(hostLobby.getByRole('heading', { name: 'Wordtiles Race Room' })).toBeVisible({
        timeout: 15_000,
      });
      const displayedCode = await hostLobby.getByTestId('h2h-room-code').innerText();
      const rawCode = displayedCode.replace(/[^A-Z0-9]/gi, '').toUpperCase();

      await auditAllFourThemeModes(hostPage, 'Wordtiles H2H Lobby');

      // Blair (different household) does NOT see Cedar Family's private lobby in Open Family Races
      const guestH2HEntry = guestPage.getByRole('region', { name: 'Head-to-Head Race' });
      await expect(guestH2HEntry.getByText(/No open family races right now/)).toBeVisible({
        timeout: 10_000,
      });

      await guestPage.goto(`${serverOrigin}/?room=${rawCode}`);
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      const guestLobby = guestPage.getByRole('region', { name: 'Head-to-Head Lobby' });
      await expect(guestLobby.getByRole('heading', { name: 'Wordtiles Race Room' })).toBeVisible({
        timeout: 15_000,
      });

      // 3. Ready + Start Race -> 3-2-1 Countdown -> Active Wordtiles Board
      await guestLobby.getByRole('button', { name: 'Ready Up' }).click();
      const startBtn = hostLobby.getByRole('button', { name: 'Start Race' });
      await expect(startBtn).toBeEnabled({ timeout: 10_000 });
      await startBtn.click();

      await expect(hostPage.getByRole('grid', { name: '6 by 5 Wordtiles board' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(guestPage.getByRole('grid', { name: '6 by 5 Wordtiles board' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(hostPage.locator('.hs-wt-h2h-countdown')).toBeHidden({ timeout: 10_000 });
      await expect(guestPage.locator('.hs-wt-h2h-countdown')).toBeHidden({ timeout: 10_000 });

      await expectZeroOverflowAndHiddenNav(hostPage, 'Wordtiles H2H Desktop 1280x800');
      await expectZeroOverflowAndHiddenNav(guestPage, 'Wordtiles H2H Mobile 390x844');

      // Short Android viewport (360x640): 0px overflow and keyboard stays clear of bottom edge
      await guestPage.setViewportSize({ width: 360, height: 640 });
      await expectZeroOverflowAndHiddenNav(guestPage, 'Wordtiles H2H Short Phone 360x640');
      const kbBox = await guestPage
        .getByRole('group', { name: 'Wordtiles keyboard' })
        .boundingBox();
      expect(kbBox).not.toBeNull();
      expect(kbBox!.y + kbBox!.height).toBeLessThanOrEqual(640);
      await guestPage.setViewportSize({ width: 390, height: 844 });

      // 4. Host tests Backspace during H2H (SLATZ -> Backspace -> E -> Enter = SLATE)
      //    -> Guest Opponent Strip shows spoiler-free color pips with zero letters
      const framesBeforePlay = guestInboundFrames.length;
      for (const ch of ['S', 'L', 'A', 'T', 'Z', 'Backspace', 'E', 'Enter']) {
        await hostPage.keyboard.press(ch);
      }
      await expect(
        hostPage.getByRole('gridcell', {
          name: /^Row 1, letter 1: S, (?:correct spot|in word, wrong spot|not in word)/,
        }),
      ).toBeVisible({ timeout: 10_000 });

      const guestStrip = guestPage.getByTestId('h2h-opponent-strip');
      await expect(guestStrip.locator('.hs-h2h-pip-grid')).toBeVisible({ timeout: 10_000 });
      await expect(guestStrip).toContainText('1/6');
      const stripText = await guestStrip.innerText();
      expect(stripText.toUpperCase()).not.toContain('SLATE');

      const activeFrames = guestInboundFrames.slice(framesBeforePlay);
      for (const frame of activeFrames) {
        expect(frame).not.toContain('"SLATE"');
        expect(frame).not.toContain('"targets"');
      }

      // 4-theme Axe on active H2H Wordtiles board + Opponent Strip
      await auditAllFourThemeModes(hostPage, 'Active Wordtiles H2H Board (Desktop)');
      await expectNoSevereAxeViolations(guestPage, 'Active Wordtiles H2H Board (Mobile)');

      // 5. D52 Mid-match plain page reload (no /?room= param) auto-rejoins via sessionStorage
      //    and restores guess history from server
      await submitWordViaKeyboard(guestPage, 'CRANE');
      await expect(
        guestPage.getByRole('gridcell', {
          name: /^Row 1, letter 1: C, (?:correct spot|in word, wrong spot|not in word)/,
        }),
      ).toBeVisible({ timeout: 10_000 });

      await guestPage.reload({ waitUntil: 'domcontentloaded' });
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      await expect(
        guestPage.getByRole('gridcell', {
          name: /^Row 1, letter 1: C, (?:correct spot|in word, wrong spot|not in word)/,
        }),
      ).toBeVisible({ timeout: 15_000 });

      // A separate tab without sessionStorage sees the active seat in Open Family Races -> Rejoin
      const guestSecondTab = await guestContext.newPage();
      try {
        await guestSecondTab.goto(serverOrigin);
        await expect(guestSecondTab.getByText('Welcome, Blair')).toBeVisible({ timeout: 15_000 });
        const openRacesList = guestSecondTab.getByRole('list', { name: 'Open family races' });
        await expect(openRacesList).toBeVisible({ timeout: 10_000 });
        await expect(openRacesList.getByRole('button', { name: 'Rejoin' })).toBeVisible();
      } finally {
        await guestSecondTab.close();
      }

      // 6. Guest finishes remaining guesses (until Podium / DNF / Win reveals target),
      //    then Host solves in fewer guesses -> verify fewest-guesses ranking & Rematch
      const guestGuesses = ['PLANT', 'BRICK', 'GHOST', 'JUMPY', 'FOUND'];
      const guestDialog = guestPage.getByRole('dialog');
      for (let i = 0; i < guestGuesses.length; i += 1) {
        const word = guestGuesses[i]!;
        if (await guestDialog.isVisible().catch(() => false)) {
          break;
        }
        const targetEvaluatedTiles = (i + 2) * 5;
        await submitWordViaKeyboard(guestPage, word);
        await expect
          .poll(
            async () => {
              const modalOpen = await guestDialog.isVisible().catch(() => false);
              if (modalOpen) {
                return true;
              }
              const rowsFilled = await guestPage
                .locator(
                  '.hs-wt-tile[data-state="absent"], .hs-wt-tile[data-state="present"], .hs-wt-tile[data-state="correct"]',
                )
                .count();
              return rowsFilled >= targetEvaluatedTiles;
            },
            { timeout: 10_000 },
          )
          .toBe(true);
      }

      await expect(guestDialog).toBeVisible({ timeout: 15_000 });
      const revealedTarget = (await guestDialog.locator('.hs-h2h-targets-text').first().innerText())
        .trim()
        .toUpperCase();
      expect(revealedTarget).toHaveLength(5);

      const hostDialog = hostPage.getByRole('dialog', { name: 'Race Results' });
      if (!(await hostDialog.isVisible().catch(() => false))) {
        await submitWordViaKeyboard(hostPage, revealedTarget);
      }
      await expect(hostDialog).toBeVisible({ timeout: 15_000 });
      await expect(guestPage.getByRole('dialog', { name: 'Race Results' })).toBeVisible({
        timeout: 15_000,
      });

      const standings = hostDialog.getByRole('listitem');
      await expect(standings.first()).toContainText('#1');
      await expect(standings.first()).toContainText('/6');

      await auditAllFourThemeModes(hostPage, 'Wordtiles H2H Match Podium Modal');

      // Host triggers Rematch -> both players return cleanly to Lobby
      await hostDialog.getByRole('button', { name: 'Rematch' }).click();
      await expect(hostLobby.getByRole('heading', { name: 'Wordtiles Race Room' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(guestLobby.getByRole('heading', { name: 'Wordtiles Race Room' })).toBeVisible({
        timeout: 15_000,
      });

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await hostContext.close();
      await guestContext.close();
    }
  });
});
