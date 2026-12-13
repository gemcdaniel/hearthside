import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  expect,
  test,
  type BrowserContext,
  type Page,
  type WebSocketRoute,
} from '@playwright/test';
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

/**
 * Pure TypeScript Sudoku solver used in E2E tests so we solve server-generated
 * Head-to-Head puzzles from the visible DOM clues alone (the server never sends solutions).
 */
function solveSudokuClues(clues: string): string {
  if (clues.length !== 81) {
    throw new Error(`Expected 81 clue chars, got ${clues.length}`);
  }
  const grid = new Uint8Array(81);
  const rows = new Uint16Array(9);
  const cols = new Uint16Array(9);
  const boxes = new Uint16Array(9);

  for (let i = 0; i < 81; i += 1) {
    const ch = clues[i]!;
    if (ch >= '1' && ch <= '9') {
      const d = Number(ch);
      const r = Math.floor(i / 9);
      const c = i % 9;
      const b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
      const bit = 1 << (d - 1);
      if ((rows[r]! & bit) !== 0 || (cols[c]! & bit) !== 0 || (boxes[b]! & bit) !== 0) {
        throw new Error(`Invalid clue board at index ${i}`);
      }
      grid[i] = d;
      rows[r]! |= bit;
      cols[c]! |= bit;
      boxes[b]! |= bit;
    }
  }

  function popCount9(mask: number): number {
    let m = mask & 0x1ff;
    let count = 0;
    while (m !== 0) {
      m &= m - 1;
      count += 1;
    }
    return count;
  }

  function search(): boolean {
    let bestIdx = -1;
    let bestMask = 0;
    let bestCount = 10;

    for (let i = 0; i < 81; i += 1) {
      if (grid[i] !== 0) {
        continue;
      }
      const r = Math.floor(i / 9);
      const c = i % 9;
      const b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
      const used = rows[r]! | cols[c]! | boxes[b]!;
      const avail = ~used & 0x1ff;
      if (avail === 0) {
        return false;
      }
      const count = popCount9(avail);
      if (count < bestCount) {
        bestCount = count;
        bestIdx = i;
        bestMask = avail;
        if (count === 1) {
          break;
        }
      }
    }

    if (bestIdx === -1) {
      return true;
    }

    const r = Math.floor(bestIdx / 9);
    const c = bestIdx % 9;
    const b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
    for (let d = 1; d <= 9; d += 1) {
      const bit = 1 << (d - 1);
      if ((bestMask & bit) === 0) {
        continue;
      }
      grid[bestIdx] = d;
      rows[r]! |= bit;
      cols[c]! |= bit;
      boxes[b]! |= bit;
      if (search()) {
        return true;
      }
      grid[bestIdx] = 0;
      rows[r]! &= ~bit;
      cols[c]! &= ~bit;
      boxes[b]! &= ~bit;
    }
    return false;
  }

  if (!search()) {
    throw new Error(`Unable to solve H2H puzzle clues: ${clues}`);
  }
  return Array.from(grid, (d) => String(d)).join('');
}

interface BoardSnapshot {
  readonly clues: string;
  readonly values: string;
}

async function readBoardDigits(page: Page): Promise<BoardSnapshot> {
  const grid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
  await expect(grid).toBeVisible({ timeout: 15_000 });
  return grid.evaluate((el) => {
    const cells = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="gridcell"]'));
    if (cells.length !== 81) {
      throw new Error(`Expected 81 grid cells, found ${cells.length}`);
    }
    const cluesArr = Array<string>(81).fill('0');
    const valuesArr = Array<string>(81).fill('0');
    for (const cell of cells) {
      const row = Number(cell.dataset.row);
      const col = Number(cell.dataset.col);
      const idx = row * 9 + col;
      const digitEl = cell.querySelector('.hs-sudoku-digit');
      const digit = digitEl?.textContent?.trim() ?? '';
      const ch = digit >= '1' && digit <= '9' ? digit : '0';
      valuesArr[idx] = ch;
      if (cell.dataset.given === 'true') {
        cluesArr[idx] = ch;
      }
    }
    return {
      clues: cluesArr.join(''),
      values: valuesArr.join(''),
    };
  });
}

interface CellMove {
  readonly index: number;
  readonly row: number;
  readonly col: number;
  readonly digit: string;
}

function computeRemainingMoves(values: string, solution: string): CellMove[] {
  const moves: CellMove[] = [];
  for (let idx = 0; idx < 81; idx += 1) {
    if (values[idx] === '0') {
      moves.push({
        index: idx,
        row: Math.floor(idx / 9) + 1,
        col: (idx % 9) + 1,
        digit: solution[idx]!,
      });
    }
  }
  return moves;
}

async function placeDigitsOnBoard(page: Page, moves: readonly CellMove[]): Promise<void> {
  const grid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
  const notesBtn = page.getByRole('button', { name: /^Notes/ });
  if ((await notesBtn.getAttribute('aria-pressed')) === 'true') {
    await notesBtn.click();
    await expect(notesBtn).toHaveAttribute('aria-pressed', 'false');
  }
  for (const move of moves) {
    const cell = grid.getByRole('gridcell', {
      name: new RegExp(`^Row ${move.row}, Column ${move.col}(?:,|$)`),
    });
    await cell.click();
    await expect(cell).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press(move.digit);
    await expect(cell.locator('.hs-sudoku-digit')).toHaveText(move.digit);
  }
}

async function readH2HSaveValuesFromIdb(page: Page, roomCode: string): Promise<string | null> {
  return page.evaluate(async (slotKey) => {
    const activeProfileId =
      window.localStorage.getItem('hearthside:active-profile-id') ?? 'profile-default-1';
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('hearthside-db');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      const saves = await new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
        const tx = db.transaction('saves', 'readonly');
        const req = tx.objectStore('saves').getAll();
        req.onsuccess = () => resolve(req.result as Array<Record<string, unknown>>);
        req.onerror = () => reject(req.error);
      });
      const match = saves.find(
        (s) => s.profileId === activeProfileId && s.slot === slotKey && s.deleted !== true,
      );
      if (!match || typeof match.payload !== 'string') {
        return null;
      }
      const parsed = JSON.parse(match.payload) as {
        state?: { cells?: Array<{ value: number }> };
      };
      if (!parsed.state?.cells || parsed.state.cells.length !== 81) {
        return null;
      }
      return parsed.state.cells.map((c) => String(c.value ?? 0)).join('');
    } finally {
      db.close();
    }
  }, `h2h:${roomCode}`);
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

test.describe('Phase 9 Head-to-Head Real-Time Race & WCAG 2.1 AA E2E', () => {
  test.describe.configure({ mode: 'serial' });

  let tmpDir = '';
  let serverProc: ChildProcess | null = null;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearthside-h2h-e2e-'));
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
    const dbPath = path.join(tmpDir, 'h2h-e2e.db');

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

  test('runs two-player race, deep-link join, spoiler-free progress, 100dvh mobile/desktop fit, reload+offline reconnect, podium, rematch, and 4-theme Axe', async ({
    browser,
  }) => {
    test.setTimeout(180_000);

    const hostContext: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      extraHTTPHeaders: { 'X-Forwarded-For': '203.0.113.31' },
    });
    const guestContext: BrowserContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      extraHTTPHeaders: { 'X-Forwarded-For': '203.0.113.32' },
    });

    const hostPage = await hostContext.newPage();
    const guestPage = await guestContext.newPage();

    const pageErrors: string[] = [];
    const onlineConsoleErrors: string[] = [];
    const inboundWsFrames: string[] = [];
    let allowOfflineNetworkErrors = false;
    let dropGuestWs = false;
    let activeGuestWs: { ws: WebSocketRoute; server: WebSocketRoute } | null = null;

    await guestContext.routeWebSocket(/\/api\/v1\/ws\/rooms\//, (ws) => {
      if (dropGuestWs) {
        void ws.close({ code: 4000, reason: 'offline' });
        return;
      }
      const server = ws.connectToServer();
      activeGuestWs = { ws, server };
    });

    for (const p of [hostPage, guestPage]) {
      p.on('pageerror', (err) => pageErrors.push(err.message));
      p.on('console', (msg) => {
        if (msg.type() === 'error' && !allowOfflineNetworkErrors) {
          onlineConsoleErrors.push(msg.text());
        }
      });
      p.on('websocket', (ws) => {
        ws.on('framereceived', (frame) => {
          if (typeof frame.payload === 'string') {
            inboundWsFrames.push(frame.payload);
          }
        });
      });
    }

    try {
      // 1. Setup Household A (Host, desktop) & invite Household B (Guest, mobile 390x844)
      await hostPage.goto(serverOrigin);
      await completeOfflineOnboarding(hostPage);
      await goToTab(hostPage, 'Settings');
      const accountHost = hostPage.getByRole('region', { name: 'Account and Sync' });
      const bootForm = accountHost.getByRole('form', { name: 'Set Up Household' });
      await bootForm.getByLabel('Household name').fill('Oakwood Family');
      await bootForm.getByLabel('Your display name').fill('Alex');
      await bootForm.getByLabel('Email address').fill('alex@example.com');
      await bootForm.getByLabel('Password (min 10 characters)').fill('oakwood-pass-123');
      await bootForm.getByRole('button', { name: 'Set Up Household' }).click();
      await expect(accountHost.getByText('Oakwood Family')).toBeVisible({ timeout: 15_000 });

      await goToTab(hostPage, 'Family');
      const familyHost = hostPage.getByRole('region', { name: 'Family' });
      await familyHost.getByRole('button', { name: 'Link Local' }).click();
      await expect(familyHost.getByText('On device (Alex)')).toBeVisible({ timeout: 10_000 });

      const inviteForm = familyHost.getByRole('form', { name: 'Create Invite' });
      await inviteForm.getByLabel('Invite type').selectOption('new_household');
      await inviteForm.getByLabel('Email hint (optional)').fill('blair@example.com');
      await inviteForm.getByRole('button', { name: 'Create Invite' }).click();
      const inviteUrl = await familyHost.getByLabel('One-time invite link').inputValue();
      expect(inviteUrl).toContain('/?invite=');
      await goToTab(hostPage, 'Play');

      // Guest redeems invite via Welcome screen -> lands directly on Play as linked Blair
      await guestPage.goto(inviteUrl);
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      const accountGuest = guestPage.getByRole('region', { name: 'Sign In or Create Account' });
      const redeemForm = accountGuest.getByRole('form', { name: 'Redeem Invite' });
      await redeemForm.getByLabel('Your display name').fill('Blair');
      await redeemForm.getByLabel('Email address').fill('blair@example.com');
      await redeemForm.getByLabel('Password (min 10 characters)').fill('birchwood-pass-123');
      await redeemForm
        .getByLabel('New household name (only for new-household invites)')
        .fill('Birchwood Family');
      await redeemForm.getByRole('button', { name: 'Create Account from Invite' }).click();
      await expect(guestPage.getByText('Welcome, Blair')).toBeVisible({ timeout: 15_000 });

      // 2. Play screen with Head-to-Head Race card (Host Race setup open): 4-theme Axe audit
      const h2hEntryHost = hostPage.getByRole('region', { name: 'Head-to-Head Race' });
      await expect(h2hEntryHost).toBeVisible();
      await h2hEntryHost.getByRole('button', { name: 'Host Race' }).click();
      const hostOptions = h2hEntryHost.getByRole('region', { name: 'Host Race Options' });
      await expect(hostOptions).toBeVisible();
      await expect(hostOptions.getByRole('button', { name: 'Hints Allowed: OFF' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await auditAllFourThemeModes(hostPage, 'Play Screen with Head-to-Head Race Card');

      // 3. Host creates Easy race (Hints Allowed: OFF) -> Guest joins via /?room=<CODE> deep link
      await hostOptions.getByRole('button', { name: 'Easy', exact: true }).click();
      await hostOptions.getByRole('button', { name: 'Create Room' }).click();

      const hostLobby = hostPage.getByRole('region', { name: 'Head-to-Head Lobby' });
      await expect(hostLobby).toBeVisible({ timeout: 15_000 });
      const displayedCode = await hostLobby.getByTestId('h2h-room-code').innerText();
      const rawCode = displayedCode.replace(/[^A-Z0-9]/gi, '').toUpperCase();
      expect(rawCode).toHaveLength(6);

      await guestPage.goto(`${serverOrigin}/?room=${rawCode}`);
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      const guestLobby = guestPage.getByRole('region', { name: 'Head-to-Head Lobby' });
      await expect(guestLobby).toBeVisible({ timeout: 15_000 });

      // 4. Lobby avatars, nicknames, Ready toggle, 4-theme Axe audit, and countdown -> identical board clues
      await expect(hostLobby.getByText('Alex (You)')).toBeVisible();
      await expect(hostLobby.getByText('Blair')).toBeVisible({ timeout: 10_000 });
      await expect(guestLobby.getByText('Blair (You)')).toBeVisible();
      await expect(guestLobby.getByText('Alex')).toBeVisible({ timeout: 10_000 });
      await expectAllVisibleImagesLoaded(hostPage, 'Host H2H Lobby');
      await expectAllVisibleImagesLoaded(guestPage, 'Guest H2H Lobby');

      await auditAllFourThemeModes(hostPage, 'H2H Lobby');

      await guestLobby.getByRole('button', { name: 'Ready Up' }).click();
      await expect(hostLobby.getByText('Ready', { exact: true }).first()).toBeVisible();
      const startRaceBtn = hostLobby.getByRole('button', { name: 'Start Race' });
      await expect(startRaceBtn).toBeEnabled({ timeout: 10_000 });
      await startRaceBtn.click();

      // Countdown curtain appears over the grid, then lifts to reveal identical puzzle clues on both boards
      await expect(
        hostPage.getByTestId('h2h-countdown-overlay').or(hostPage.getByRole('grid')).first(),
      ).toBeVisible({ timeout: 10_000 });
      await expect(hostPage.getByTestId('h2h-countdown-overlay')).toBeHidden({ timeout: 15_000 });
      await expect(guestPage.getByTestId('h2h-countdown-overlay')).toBeHidden({ timeout: 15_000 });

      const hostBoard1 = await readBoardDigits(hostPage);
      const guestBoard1 = await readBoardDigits(guestPage);
      expect(guestBoard1.clues).toBe(hostBoard1.clues);
      const clueCount1 = [...hostBoard1.clues].filter((ch) => ch !== '0').length;
      expect(clueCount1).toBeGreaterThan(20);

      // Verify Hints Off rule & D41 zero-scroll layout (hidden 4-tab nav) on both desktop and mobile 390x844
      const hostHintBtn = hostPage.getByRole('button', {
        name: 'Hints Off — disabled for this race',
      });
      const guestHintBtn = guestPage.getByRole('button', {
        name: 'Hints Off — disabled for this race',
      });
      await expect(hostHintBtn).toBeDisabled();
      await expect(guestHintBtn).toBeDisabled();

      const hostStrip = hostPage.getByTestId('h2h-opponent-strip');
      const guestStrip = guestPage.getByTestId('h2h-opponent-strip');
      await expect(hostStrip).toBeVisible();
      await expect(guestStrip).toBeVisible();

      await expectZeroOverflowAndHiddenNav(hostPage, 'Host H2H Desktop 1280x800');
      await expectZeroOverflowAndHiddenNav(guestPage, 'Guest H2H Mobile 390x844');

      // 5. Solve clues locally in test & verify live spoiler-free Opponent Strip + 4-theme Board Axe
      const solution1 = solveSudokuClues(hostBoard1.clues);
      const hostAllMoves = computeRemainingMoves(hostBoard1.values, solution1);
      expect(hostAllMoves.length).toBeGreaterThan(10);

      const hostInitialProgress = Number(
        await guestStrip
          .getByRole('progressbar', { name: 'Alex progress' })
          .getAttribute('aria-valuenow'),
      );
      await placeDigitsOnBoard(hostPage, hostAllMoves.slice(0, 4));

      await expect
        .poll(
          async () =>
            Number(
              await guestStrip
                .getByRole('progressbar', { name: 'Alex progress' })
                .getAttribute('aria-valuenow'),
            ),
          { timeout: 10_000 },
        )
        .toBeGreaterThan(hostInitialProgress);

      // Confirm no server WebSocket frame ever leaked solution or opponent cell coordinates/digits
      expect(inboundWsFrames.length).toBeGreaterThan(0);
      for (const frame of inboundWsFrames) {
        expect(frame).not.toContain('"solution"');
        expect(frame).not.toContain('solutionGrid');
      }

      await auditAllFourThemeModes(hostPage, 'Active H2H Board with Opponent Strip (Desktop)');
      await expectNoSevereAxeViolations(guestPage, 'Active H2H Board with Opponent Strip (Mobile)');

      // 6. D52 Reconnect Resiliency:
      //    a) Guest places 3 digits, reloads via /?room=<CODE>, and restores exact board from IndexedDB
      const guestInitialMoves = computeRemainingMoves(guestBoard1.values, solution1);
      const guestFirstThree = guestInitialMoves.slice(0, 3);
      await placeDigitsOnBoard(guestPage, guestFirstThree);

      await expect
        .poll(
          async () => {
            const savedValues = await readH2HSaveValuesFromIdb(guestPage, rawCode);
            if (!savedValues) return false;
            return guestFirstThree.every((m) => savedValues[m.index] === m.digit);
          },
          { timeout: 10_000 },
        )
        .toBe(true);

      await guestPage.goto(`${serverOrigin}/?room=${rawCode}`);
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      await expect(guestPage.getByRole('grid', { name: '9 by 9 Sudoku board' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(guestPage.getByTestId('h2h-opponent-strip')).toBeVisible();
      const restoredGuestBoard = await readBoardDigits(guestPage);
      for (const move of guestFirstThree) {
        expect(restoredGuestBoard.values[move.index]).toBe(move.digit);
      }

      //    b) Temporary offline drop & recovery mid-match -> live progress updates resume
      allowOfflineNetworkErrors = true;
      dropGuestWs = true;
      await guestContext.setOffline(true);
      if (activeGuestWs) {
        const pair = activeGuestWs;
        activeGuestWs = null;
        await Promise.allSettled([
          pair.server.close({ code: 4000, reason: 'offline' }),
          pair.ws.close({ code: 4000, reason: 'offline' }),
        ]);
      }
      await expect(
        guestPage.getByTestId('h2h-opponent-strip').getByText('Reconnecting…'),
      ).toBeVisible({ timeout: 15_000 });
      await expect(hostStrip.getByText('Offline', { exact: true })).toBeVisible({
        timeout: 15_000,
      });

      dropGuestWs = false;
      await guestContext.setOffline(false);
      await expect(
        guestPage.getByTestId('h2h-opponent-strip').getByText('Reconnecting…'),
      ).toBeHidden({ timeout: 15_000 });
      await expect(hostStrip.getByText('Offline', { exact: true })).toBeHidden({
        timeout: 15_000,
      });
      allowOfflineNetworkErrors = false;

      const guestPostDropMoves = computeRemainingMoves(restoredGuestBoard.values, solution1);
      const blairProgressBefore = Number(
        await hostStrip
          .getByRole('progressbar', { name: 'Blair progress' })
          .getAttribute('aria-valuenow'),
      );
      await placeDigitsOnBoard(guestPage, guestPostDropMoves.slice(0, 2));
      await expect
        .poll(
          async () =>
            Number(
              await hostStrip
                .getByRole('progressbar', { name: 'Blair progress' })
                .getAttribute('aria-valuenow'),
            ),
          { timeout: 10_000 },
        )
        .toBeGreaterThan(blairProgressBefore);

      // 7. Authoritative Finish, Match Podium, Focus Trapping, 4-Theme Podium Axe, and Rematch
      const hostCurrentBoard = await readBoardDigits(hostPage);
      await placeDigitsOnBoard(hostPage, computeRemainingMoves(hostCurrentBoard.values, solution1));

      const hostPartialPodium = hostPage.getByRole('dialog', { name: 'Puzzle Solved!' });
      await expect(hostPartialPodium).toBeVisible({ timeout: 15_000 });
      await expect(hostPartialPodium.getByText('#1')).toBeVisible();
      await expect(hostPartialPodium.getByText('Alex (You)')).toBeVisible();
      await expect(hostPartialPodium.getByText(/Racing… \(\d+%\)/)).toBeVisible();
      await expect(
        hostPartialPodium.getByText('Waiting for other racers to finish…'),
      ).toBeVisible();

      // Guest Opponent Strip immediately reflects Host finished #1 while Guest finishes
      await expect(
        guestPage.getByTestId('h2h-opponent-strip').getByText(/#1 · \d{2}:\d{2}/),
      ).toBeVisible({
        timeout: 10_000,
      });

      const guestCurrentBoard = await readBoardDigits(guestPage);
      await placeDigitsOnBoard(
        guestPage,
        computeRemainingMoves(guestCurrentBoard.values, solution1),
      );

      const hostResultsDialog = hostPage.getByRole('dialog', { name: 'Race Results' });
      const guestResultsDialog = guestPage.getByRole('dialog', { name: 'Race Results' });
      await expect(hostResultsDialog).toBeVisible({ timeout: 15_000 });
      await expect(guestResultsDialog).toBeVisible({ timeout: 15_000 });

      for (const dialog of [hostResultsDialog, guestResultsDialog]) {
        const items = dialog.getByRole('listitem');
        await expect(items).toHaveCount(2);
        await expect(items.nth(0)).toContainText('#1');
        await expect(items.nth(0)).toContainText('Alex');
        await expect(items.nth(0)).toContainText(/\d{2}:\d{2}/);
        await expect(items.nth(1)).toContainText('#2');
        await expect(items.nth(1)).toContainText('Blair');
        await expect(items.nth(1)).toContainText(/\d{2}:\d{2}/);
      }

      // Verify keyboard focus trapping inside Host's Match Podium dialog (Back to Play focused first when Host solved early)
      const rematchBtn = hostResultsDialog.getByRole('button', { name: 'Rematch' });
      const backToPlayBtn = hostResultsDialog.getByRole('button', { name: 'Back to Play' });
      await expect(rematchBtn).toBeEnabled();
      await expect(backToPlayBtn).toBeFocused();
      await hostPage.keyboard.press('Tab');
      await expect(rematchBtn).toBeFocused();
      await hostPage.keyboard.press('Tab');
      await expect(backToPlayBtn).toBeFocused();
      await hostPage.keyboard.press('Shift+Tab');
      await expect(rematchBtn).toBeFocused();

      // 4-theme/mode WCAG 2.1 AA audit on Match Podium modal
      await auditAllFourThemeModes(hostPage, 'Match Podium Modal');

      // Rematch returns both players to Lobby, then starts Match 2 with a distinct puzzle
      await rematchBtn.click();
      await expect(hostLobby).toBeVisible({ timeout: 15_000 });
      await expect(guestLobby).toBeVisible({ timeout: 15_000 });

      await guestLobby.getByRole('button', { name: 'Ready Up' }).click();
      const rematchStartBtn = hostLobby.getByRole('button', { name: 'Start Race' });
      await expect(rematchStartBtn).toBeEnabled({ timeout: 10_000 });
      await rematchStartBtn.click();

      await expect(hostPage.getByTestId('h2h-countdown-overlay')).toBeHidden({ timeout: 15_000 });
      await expect(guestPage.getByTestId('h2h-countdown-overlay')).toBeHidden({ timeout: 15_000 });

      const hostBoard2 = await readBoardDigits(hostPage);
      const guestBoard2 = await readBoardDigits(guestPage);
      expect(hostBoard2.clues).toBe(guestBoard2.clues);
      expect(hostBoard2.clues).not.toBe(hostBoard1.clues);

      // Escape on Match Podium restores shell navigation cleanly back to Play
      const solution2 = solveSudokuClues(hostBoard2.clues);
      await placeDigitsOnBoard(hostPage, computeRemainingMoves(hostBoard2.values, solution2));
      await expect(hostPartialPodium).toBeVisible({ timeout: 15_000 });
      await expect(hostPartialPodium.getByRole('button', { name: 'Back to Play' })).toBeFocused();
      await hostPage.keyboard.press('Escape');
      await expect(hostPage.getByRole('navigation', { name: 'Primary' })).toBeVisible({
        timeout: 10_000,
      });
      await expect(hostPage.getByRole('region', { name: 'Head-to-Head Race' })).toBeVisible();

      expect(pageErrors).toEqual([]);
      expect(onlineConsoleErrors).toEqual([]);
    } finally {
      await hostContext.close();
      await guestContext.close();
    }
  });
});
