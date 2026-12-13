import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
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

interface GridSpan {
  readonly startRow: number;
  readonly startCol: number;
  readonly endRow: number;
  readonly endCol: number;
}

const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 0],
  [1, 1],
  [-1, 1],
  [0, -1],
  [-1, 0],
  [-1, -1],
  [1, -1],
];

async function readRenderedGridAndWords(page: Page): Promise<{
  readonly grid: string[][];
  readonly words: string[];
}> {
  return page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.hs-ws-board .hs-ws-row'));
    const grid = rows.map((rowEl) =>
      Array.from(rowEl.querySelectorAll('.hs-ws-cell-letter')).map(
        (el) => el.textContent?.trim().toUpperCase() ?? '',
      ),
    );
    const words = Array.from(document.querySelectorAll('.hs-ws-word-list .hs-ws-word-text')).map(
      (el) => el.textContent?.trim().toUpperCase() ?? '',
    );
    return { grid, words };
  });
}

function findWordInGrid(grid: readonly string[][], word: string): GridSpan {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  const target = word.toUpperCase();
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (grid[r]?.[c] !== target[0]) {
        continue;
      }
      for (const [dr, dc] of DIRECTIONS) {
        const endRow = r + dr * (target.length - 1);
        const endCol = c + dc * (target.length - 1);
        if (endRow < 0 || endRow >= rows || endCol < 0 || endCol >= cols) {
          continue;
        }
        let matched = true;
        for (let k = 1; k < target.length; k += 1) {
          if (grid[r + dr * k]?.[c + dc * k] !== target[k]) {
            matched = false;
            break;
          }
        }
        if (matched) {
          return { startRow: r, startCol: c, endRow, endCol };
        }
      }
    }
  }
  throw new Error(`Word "${word}" not found in rendered ${rows}x${cols} grid`);
}

async function selectGridSpan(page: Page, span: GridSpan): Promise<void> {
  const startCell = page.locator(
    `.hs-ws-board [data-row="${span.startRow}"][data-col="${span.startCol}"]`,
  );
  const endCell = page.locator(
    `.hs-ws-board [data-row="${span.endRow}"][data-col="${span.endCol}"]`,
  );
  await startCell.focus();
  await startCell.press('Enter');
  await endCell.focus();
  await endCell.press('Enter');
}

async function bootstrapHouseholdAndLink(
  page: Page,
  householdName: string,
  displayName: string,
  email: string,
): Promise<void> {
  await page.goto(page.url().startsWith('http') ? page.url() : '/');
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

test.describe('Phase 11 Word Search E2E & WCAG 2.1 AA Suite', () => {
  test.describe.configure({ mode: 'serial' });

  let tmpDir = '';
  let serverProc: ChildProcess | null = null;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearthside-wordsearch-e2e-'));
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
    const dbPath = path.join(tmpDir, 'wordsearch-e2e.db');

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

  test('plays Word Search offline with 100dvh zero-scroll, keyboard selection, and 4-theme Axe', async ({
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
      await expectAllVisibleImagesLoaded(page, 'Play screen with Word Search cover');

      const wsCard = page.locator('.hs-boutique-game-card', { hasText: 'Word Search' });
      await expect(wsCard).toBeVisible();

      await wsCard.getByRole('button', { name: /^Easy/ }).click();
      await expect(page.getByRole('grid', { name: '8 by 8 Word Search grid' })).toBeVisible({
        timeout: 20_000,
      });
      await expectZeroOverflowAndHiddenNav(page, 'Word Search Easy Desktop 1280x800');

      // Mobile 390x844 zero-scroll check
      await page.setViewportSize({ width: 390, height: 844 });
      await expectZeroOverflowAndHiddenNav(page, 'Word Search Easy Mobile 390x844');

      // Audit all 4 theme x mode variants on active Word Search board
      await auditAllFourThemeModes(page, 'Word Search Active Board');

      // Find the first word using keyboard Arrow navigation + Enter
      const { grid, words } = await readRenderedGridAndWords(page);
      expect(words.length).toBeGreaterThanOrEqual(6);
      const firstWord = words[0]!;
      const span = findWordInGrid(grid, firstWord);

      const startCell = page.locator(
        `.hs-ws-board [data-row="${span.startRow}"][data-col="${span.startCol}"]`,
      );
      await startCell.focus();
      await startCell.press('Enter');

      // Step via arrow keys from start to end
      let curR = span.startRow;
      let curC = span.startCol;
      while (curR !== span.endRow || curC !== span.endCol) {
        const curCell = page.locator(`.hs-ws-board [data-row="${curR}"][data-col="${curC}"]`);
        if (curR < span.endRow) {
          await curCell.press('ArrowDown');
          curR += 1;
        } else if (curR > span.endRow) {
          await curCell.press('ArrowUp');
          curR -= 1;
        } else if (curC < span.endCol) {
          await curCell.press('ArrowRight');
          curC += 1;
        } else if (curC > span.endCol) {
          await curCell.press('ArrowLeft');
          curC -= 1;
        }
      }
      const endCell = page.locator(
        `.hs-ws-board [data-row="${span.endRow}"][data-col="${span.endCol}"]`,
      );
      await endCell.press('Enter');

      await expect(page.getByRole('listitem', { name: `${firstWord}, found` })).toBeVisible({
        timeout: 10_000,
      });

      // Offline cold-reload resilience
      allowOfflineNoise = true;
      await context.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await completeOfflineOnboarding(page);
      await expect(wsCard).toBeVisible({ timeout: 15_000 });
      await wsCard.getByRole('button', { name: /^Easy/ }).click();
      await expect(page.getByRole('grid', { name: '8 by 8 Word Search grid' })).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByRole('listitem', { name: `${firstWord}, found` })).toBeVisible({
        timeout: 10_000,
      });

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('verifies authoritative Word Search Daily leaderboard, 422 tamper rejection, and 4-theme Axe', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    try {
      await page.goto(serverOrigin);
      await bootstrapHouseholdAndLink(page, 'Cedar Family', 'Morgan', 'morgan-ws-lb@example.com');

      const meRes = await context.request.get(`${serverOrigin}/api/v1/auth/me`);
      expect(meRes.ok()).toBe(true);
      const meJson = (await meRes.json()) as {
        readonly profiles: ReadonlyArray<{ readonly id: string; readonly name: string }>;
      };
      const morganId = meJson.profiles.find((p) => p.name === 'Morgan')?.id;
      expect(morganId).toBeTruthy();

      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

      // D35 tamper check: incomplete/tampered foundSelections returns 422
      const tamperRes = await context.request.post(
        `${serverOrigin}/api/v1/leaderboards/submissions`,
        {
          headers: { Origin: serverOrigin },
          data: {
            profileId: morganId,
            gameId: 'wordsearch',
            puzzleId: `ws-daily-${todayKey}-easy-v1`,
            mode: 'daily',
            dailyDate: todayKey,
            difficulty: 'easy',
            foundSelections: [{ startRow: 0, startCol: 0, endRow: 0, endCol: 2 }],
            elapsedMs: 5000,
            hintsUsed: 0,
            completedAt: new Date().toISOString(),
          },
        },
      );
      expect(tamperRes.status()).toBe(422);

      // Launch Daily Easy Word Search
      await goToTab(page, 'Play');
      const dailyRegion = page.getByRole('region', { name: 'Daily Puzzle' });
      await dailyRegion.getByRole('tab', { name: /Word Search/i }).click();
      await dailyRegion.getByRole('button', { name: /Play Daily/i }).click();

      await expect(page.getByRole('grid', { name: '8 by 8 Word Search grid' })).toBeVisible({
        timeout: 20_000,
      });

      const { grid, words } = await readRenderedGridAndWords(page);
      expect(words.length).toBeGreaterThanOrEqual(6);

      // Solve all but the last word, wait >= 1150ms for D35 minimum solve time, then solve last word
      for (let i = 0; i < words.length - 1; i += 1) {
        const word = words[i]!;
        const span = findWordInGrid(grid, word);
        await selectGridSpan(page, span);
        await expect(page.getByRole('listitem', { name: `${word}, found` })).toBeVisible({
          timeout: 5_000,
        });
      }

      await page.waitForTimeout(1200);
      const lastWord = words[words.length - 1]!;
      await selectGridSpan(page, findWordInGrid(grid, lastWord));

      const victoryModal = page.getByRole('dialog', { name: 'All Words Found!' });
      await expect(victoryModal).toBeVisible({ timeout: 10_000 });
      await expect(victoryModal.getByText('#1 of 1 in Household')).toBeVisible({
        timeout: 15_000,
      });

      await auditAllFourThemeModes(page, 'Word Search Victory Modal');

      await victoryModal.getByRole('button', { name: 'View Leaderboard' }).click();
      const lbHeading = page.getByRole('heading', { name: 'Leaderboards' });
      await expect(lbHeading).toBeVisible({ timeout: 10_000 });
      await expect(page.getByRole('tab', { name: 'Word Search' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(page.getByRole('region', { name: "Today's Family Daily" })).toContainText(
        'Morgan',
      );
      await expect(page.getByRole('list', { name: 'Ranked verified times' })).toContainText(
        'Morgan',
      );

      await auditAllFourThemeModes(page, 'Word Search Leaderboards View');
    } finally {
      await context.close();
    }
  });

  test('runs two-player Head-to-Head Word Search race with countdown, reload reconnect, podium, and rematch', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const hostContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const hostPage = await hostContext.newPage();
    const guestPage = await guestContext.newPage();

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    hostPage.on('pageerror', (err) => pageErrors.push(err.message));
    guestPage.on('pageerror', (err) => pageErrors.push(err.message));
    hostPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    guestPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const guestInboundFrames: string[] = [];
    guestPage.on('websocket', (ws) => {
      ws.on('framereceived', (frame) => {
        if (typeof frame.payload === 'string') {
          guestInboundFrames.push(frame.payload);
        }
      });
    });

    try {
      // 0. Sign into Household A (Morgan, bootstrapped in prior test) and invite Household B (Blair)
      await hostPage.goto(serverOrigin);
      await completeOfflineOnboarding(hostPage);
      await goToTab(hostPage, 'Settings');
      const accountHost = hostPage.getByRole('region', { name: 'Account and Sync' });
      const signInForm = accountHost.getByRole('form', { name: 'Sign In' });
      await signInForm.getByLabel('Email address').fill('morgan-ws-lb@example.com');
      await signInForm.getByLabel('Password').fill('hearthside-pass-123');
      await signInForm.getByRole('button', { name: 'Sign In' }).click();
      await expect(accountHost.getByText('Cedar Family')).toBeVisible({ timeout: 15_000 });

      await goToTab(hostPage, 'Family');
      const familyRegion = hostPage.getByRole('region', { name: 'Family' });
      await familyRegion.getByRole('button', { name: 'Link Local' }).first().click();
      await expect(familyRegion.getByText('On device (Morgan)')).toBeVisible({ timeout: 10_000 });

      const inviteForm = familyRegion.getByRole('form', { name: 'Create Invite' });
      await inviteForm.getByLabel('Invite type').selectOption('new_household');
      await inviteForm.getByLabel('Email hint (optional)').fill('blair-ws-h2h@example.com');
      await inviteForm.getByRole('button', { name: 'Create Invite' }).click();
      const inviteUrl = await familyRegion.getByLabel('One-time invite link').inputValue();

      // Guest redeems invite & creates Oak Family + Blair
      await guestPage.goto(inviteUrl);
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      const accountGuest = guestPage.getByRole('region', { name: 'Sign In or Create Account' });
      const redeemForm = accountGuest.getByRole('form', { name: 'Redeem Invite' });
      await redeemForm.getByLabel('Your display name').fill('Blair');
      await redeemForm.getByLabel('Email address').fill('blair-ws-h2h@example.com');
      await redeemForm.getByLabel('Password (min 10 characters)').fill('oak-pass-123');
      await redeemForm
        .getByLabel('New household name (only for new-household invites)')
        .fill('Oak Family');
      await redeemForm.getByRole('button', { name: 'Create Account from Invite' }).click();
      await expect(guestPage.getByText('Welcome, Blair')).toBeVisible({ timeout: 15_000 });

      // 1. Host creates a Word Search Easy race from Play screen
      await goToTab(hostPage, 'Play');
      const hostH2H = hostPage.getByRole('region', { name: 'Head-to-Head Race' });
      await hostH2H.getByRole('button', { name: 'Host Race' }).click();
      const hostOptions = hostH2H.getByRole('region', { name: 'Host Race Options' });
      await hostOptions.getByRole('button', { name: 'Word Search', exact: true }).click();
      await hostOptions.getByRole('button', { name: 'Easy', exact: true }).click();
      await hostOptions.getByRole('button', { name: 'Create Room' }).click();

      const hostLobby = hostPage.getByRole('region', { name: 'Head-to-Head Lobby' });
      await expect(hostLobby.getByRole('heading', { name: 'Word Search Race Room' })).toBeVisible({
        timeout: 15_000,
      });
      const codeText = await hostLobby.getByTestId('h2h-room-code').innerText();
      const rawCode = codeText.replace(/[^A-Z0-9]/gi, '').toUpperCase();
      expect(rawCode).toHaveLength(6);

      // 2. Guest joins via /?room=<CODE> deep link and URL param is stripped
      await guestPage.goto(`${serverOrigin}/?room=${rawCode}`);
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      const guestLobby = guestPage.getByRole('region', { name: 'Head-to-Head Lobby' });
      await expect(guestLobby.getByRole('heading', { name: 'Word Search Race Room' })).toBeVisible({
        timeout: 15_000,
      });

      await auditAllFourThemeModes(hostPage, 'Word Search H2H Lobby');

      // 3. Ready + Start Race -> Countdown -> Active Board
      await guestLobby.getByRole('button', { name: 'Ready Up' }).click();
      const startBtn = hostLobby.getByRole('button', { name: 'Start Race' });
      await expect(startBtn).toBeEnabled({ timeout: 10_000 });
      await startBtn.click();

      await expect(hostPage.getByRole('grid', { name: '8 by 8 Word Search grid' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(guestPage.getByRole('grid', { name: '8 by 8 Word Search grid' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(hostPage.locator('.hs-ws-countdown-overlay')).toBeHidden({ timeout: 10_000 });
      await expect(guestPage.locator('.hs-ws-countdown-overlay')).toBeHidden({ timeout: 10_000 });

      await expectZeroOverflowAndHiddenNav(hostPage, 'Word Search H2H Desktop 1280x800');
      await expectZeroOverflowAndHiddenNav(guestPage, 'Word Search H2H Mobile 390x844');

      await auditAllFourThemeModes(hostPage, 'Active Word Search H2H Board (Desktop)');
      await expectNoSevereAxeViolations(guestPage, 'Active Word Search H2H Board (Mobile)');

      const hostData = await readRenderedGridAndWords(hostPage);
      const guestData = await readRenderedGridAndWords(guestPage);
      expect(hostData.grid).toEqual(guestData.grid);
      expect(hostData.words).toEqual(guestData.words);

      // 4. Host finds 1 word -> Guest Opponent Strip shows spoiler-free words-found count
      const framesBeforePlay = guestInboundFrames.length;
      const firstWord = hostData.words[0]!;
      await selectGridSpan(hostPage, findWordInGrid(hostData.grid, firstWord));
      await expect(hostPage.getByRole('listitem', { name: `${firstWord}, found` })).toBeVisible({
        timeout: 5_000,
      });

      const guestStrip = guestPage.getByTestId('h2h-opponent-strip');
      await expect(guestStrip).toContainText(`1/${hostData.words.length} words`, {
        timeout: 10_000,
      });
      for (const frame of guestInboundFrames.slice(framesBeforePlay)) {
        expect(frame).not.toContain('"placements"');
      }

      // 5. Guest finds 1 word, then reloads mid-match -> auto-rejoins & restores h2h:<CODE> state
      const guestFirstWord = guestData.words[0]!;
      await selectGridSpan(guestPage, findWordInGrid(guestData.grid, guestFirstWord));
      await expect(
        guestPage.getByRole('listitem', { name: `${guestFirstWord}, found` }),
      ).toBeVisible({ timeout: 5_000 });

      await guestPage.reload({ waitUntil: 'domcontentloaded' });
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      await expect(
        guestPage.getByRole('listitem', { name: `${guestFirstWord}, found` }),
      ).toBeVisible({ timeout: 15_000 });

      // 6. Host solves remaining words -> Host sees "Puzzle Solved!" (#1 Morgan, Blair Racing…)
      for (let i = 1; i < hostData.words.length; i += 1) {
        const w = hostData.words[i]!;
        await selectGridSpan(hostPage, findWordInGrid(hostData.grid, w));
        await expect(hostPage.getByRole('listitem', { name: `${w}, found` })).toBeVisible({
          timeout: 5_000,
        });
      }

      const hostSolvedDialog = hostPage.getByRole('dialog', { name: 'Puzzle Solved!' });
      await expect(hostSolvedDialog).toBeVisible({ timeout: 15_000 });
      await expect(hostSolvedDialog.getByRole('listitem').first()).toContainText('#1');
      await expect(hostSolvedDialog.getByRole('listitem').first()).toContainText('Morgan');
      await expect(hostSolvedDialog).toContainText(`Racing… (1/${hostData.words.length})`);

      // 7. Guest solves remaining words -> Match Podium ("Race Results") #1/#2 on both clients + Rematch
      for (let i = 1; i < guestData.words.length; i += 1) {
        const w = guestData.words[i]!;
        await selectGridSpan(guestPage, findWordInGrid(guestData.grid, w));
        await expect(guestPage.getByRole('listitem', { name: `${w}, found` })).toBeVisible({
          timeout: 5_000,
        });
      }

      const hostPodium = hostPage.getByRole('dialog', { name: 'Race Results' });
      const guestPodium = guestPage.getByRole('dialog', { name: 'Race Results' });
      await expect(hostPodium).toBeVisible({ timeout: 15_000 });
      await expect(guestPodium).toBeVisible({ timeout: 15_000 });

      const standings = hostPodium.getByRole('listitem');
      await expect(standings.nth(0)).toContainText('#1');
      await expect(standings.nth(0)).toContainText('Morgan');
      await expect(standings.nth(1)).toContainText('#2');
      await expect(standings.nth(1)).toContainText('Blair');

      await auditAllFourThemeModes(hostPage, 'Word Search H2H Match Podium Modal');

      await hostPodium.getByRole('button', { name: 'Rematch' }).click();
      await expect(hostLobby.getByRole('heading', { name: 'Word Search Race Room' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(guestLobby.getByRole('heading', { name: 'Word Search Race Room' })).toBeVisible({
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
