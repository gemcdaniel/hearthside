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

function lineRuns(bits: readonly boolean[]): number[] {
  const runs: number[] = [];
  let cur = 0;
  for (const b of bits) {
    if (b) {
      cur += 1;
    } else if (cur > 0) {
      runs.push(cur);
      cur = 0;
    }
  }
  if (cur > 0) {
    runs.push(cur);
  }
  return runs.length > 0 ? runs : [0];
}

function sameRuns(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function generateLinePatterns(length: number, clues: readonly number[]): boolean[][] {
  if (clues.length === 1 && clues[0] === 0) {
    return [new Array<boolean>(length).fill(false)];
  }
  const results: boolean[][] = [];
  const line = new Array<boolean>(length).fill(false);

  const place = (clueIdx: number, startPos: number) => {
    const run = clues[clueIdx] ?? 0;
    let minRem = 0;
    for (let k = clueIdx + 1; k < clues.length; k += 1) {
      minRem += (clues[k] ?? 0) + 1;
    }
    const maxStart = length - run - minRem;
    for (let pos = startPos; pos <= maxStart; pos += 1) {
      for (let i = pos; i < pos + run; i += 1) {
        line[i] = true;
      }
      if (clueIdx + 1 === clues.length) {
        results.push([...line]);
      } else {
        place(clueIdx + 1, pos + run + 1);
      }
      for (let i = pos; i < pos + run; i += 1) {
        line[i] = false;
      }
    }
  };
  place(0, 0);
  return results;
}

function solveNonogramFromClues(
  rowClues: readonly (readonly number[])[],
  colClues: readonly (readonly number[])[],
): boolean[] {
  const size = rowClues.length;
  const rowCandidates = rowClues.map((c) => generateLinePatterns(size, c));
  const grid: boolean[][] = new Array<boolean[]>(size);

  const dfs = (rowIdx: number): boolean => {
    if (rowIdx === size) {
      for (let c = 0; c < size; c += 1) {
        const colBits: boolean[] = [];
        for (let r = 0; r < size; r += 1) {
          colBits.push(Boolean(grid[r]?.[c]));
        }
        if (!sameRuns(lineRuns(colBits), colClues[c] ?? [0])) {
          return false;
        }
      }
      return true;
    }
    const cands = rowCandidates[rowIdx] ?? [];
    for (const pat of cands) {
      grid[rowIdx] = pat;
      if (dfs(rowIdx + 1)) {
        return true;
      }
    }
    return false;
  };

  if (!dfs(0)) {
    throw new Error(`Unable to solve ${size}x${size} Nonogram from visible clues`);
  }
  const flat: boolean[] = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      flat.push(Boolean(grid[r]?.[c]));
    }
  }
  return flat;
}

async function readCluesAndSolve(page: Page): Promise<{
  readonly size: number;
  readonly rowClues: number[][];
  readonly colClues: number[][];
  readonly solution: boolean[];
}> {
  const clues = await page.evaluate(() => {
    const parseGroup = (selector: string): number[][] =>
      Array.from(document.querySelectorAll(selector)).map((el) =>
        Array.from(el.querySelectorAll('.hs-ng-clue-num')).map((n) =>
          Number(n.textContent?.trim() ?? '0'),
        ),
      );
    const rowClues = parseGroup('.hs-ng-row-clues .hs-ng-row-clue');
    const colClues = parseGroup('.hs-ng-col-clues .hs-ng-col-clue');
    return { rowClues, colClues };
  });
  const solution = solveNonogramFromClues(clues.rowClues, clues.colClues);
  return {
    size: clues.rowClues.length,
    rowClues: clues.rowClues,
    colClues: clues.colClues,
    solution,
  };
}

async function fillSolutionCells(
  page: Page,
  size: number,
  solution: readonly boolean[],
  options?: { readonly limit?: number; readonly skipAlreadyFilled?: boolean },
): Promise<number> {
  let filled = 0;
  const maxToFill = options?.limit ?? Number.MAX_SAFE_INTEGER;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!solution[r * size + c]) {
        continue;
      }
      if (filled >= maxToFill) {
        return filled;
      }
      const cell = page.locator(`.hs-ng-grid [data-row="${r}"][data-col="${c}"]`);
      if (options?.skipAlreadyFilled) {
        const current = await cell.getAttribute('data-state');
        if (current === 'filled') {
          continue;
        }
      }
      await cell.focus();
      await cell.press('Enter');
      filled += 1;
    }
  }
  return filled;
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

test.describe('Phase 13 Nonograms E2E & WCAG 2.1 AA Suite', () => {
  test.describe.configure({ mode: 'serial' });

  let tmpDir = '';
  let serverProc: ChildProcess | null = null;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearthside-nonograms-e2e-'));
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
    const dbPath = path.join(tmpDir, 'nonograms-e2e.db');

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
        serverProc?.once('exit', () => resolve());
        setTimeout(() => resolve(), 3000);
      });
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('plays 5x5 Nonograms with zero overflow, persistence, Victory reveal, and 4-theme Axe audit', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();

    try {
      await page.goto('/');
      await completeOfflineOnboarding(page);

      const nonogramsCard = page
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Nonograms', exact: true }) });
      await nonogramsCard.getByRole('button', { name: /Easy/i }).click();

      await expect(page.getByRole('grid', { name: '5 by 5 Nonograms board' })).toBeVisible({
        timeout: 15_000,
      });

      await expectZeroOverflowAndHiddenNav(page, 'Nonograms desktop 1280x800');
      await auditAllFourThemeModes(page, 'Nonograms board');

      await page.setViewportSize({ width: 390, height: 844 });
      await expectZeroOverflowAndHiddenNav(page, 'Nonograms mobile 390x844');
      await page.setViewportSize({ width: 1280, height: 800 });

      const { size, solution } = await readCluesAndSolve(page);

      // Test cross-out, Undo, and partial fill.
      const r0c0 = page.locator('.hs-ng-grid [data-row="0"][data-col="0"]');
      await page.getByRole('button', { name: /Cross/i }).click();
      await r0c0.focus();
      await r0c0.press('Enter');
      await expect(r0c0).toHaveAttribute('data-state', 'crossed');

      await page.getByRole('button', { name: 'Undo' }).click();
      await expect(r0c0).toHaveAttribute('data-state', 'empty');

      await page.getByRole('button', { name: /Fill/i }).click();
      await fillSolutionCells(page, size, solution, { limit: 2 });

      // Reload & resume confirms IndexedDB persistence.
      await page.reload();
      await page
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Nonograms', exact: true }) })
        .getByRole('button', {
          name: /Easy/i,
        })
        .click();
      await expect(page.getByRole('grid', { name: '5 by 5 Nonograms board' })).toBeVisible({
        timeout: 15_000,
      });

      // Solve the rest -> Picture Reveal Victory modal.
      await expect(page.getByRole('button', { name: /Fill/i })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await fillSolutionCells(page, size, solution, { skipAlreadyFilled: true });
      const victoryDialog = page.getByRole('dialog');
      await expect(victoryDialog).toBeVisible({ timeout: 10_000 });
      await expect(
        victoryDialog.getByRole('img', { name: /Completed pixel art picture/ }),
      ).toBeVisible();
      await auditAllFourThemeModes(page, 'Nonograms Victory modal');
    } finally {
      await context.close();
    }
  });

  test('verifies authoritative Nonograms Daily leaderboards, tamper rejection, and 4-theme Axe audit', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();

    try {
      await bootstrapHouseholdAndLink(page, 'Ceramic Home', 'Alex', 'ng-lb-alex@example.com');

      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

      // Tamper rejection check via authenticated API call -> 422.
      const meRes = await context.request.get(`${serverOrigin}/api/v1/auth/me`);
      expect(meRes.ok()).toBe(true);
      const meJson = (await meRes.json()) as {
        profiles: Array<{ id: string; name: string }>;
      };
      const adultId = meJson.profiles.find((p) => p.name === 'Alex')?.id;
      expect(adultId).toBeTruthy();

      const badRes = await context.request.post(`${serverOrigin}/api/v1/leaderboards/submissions`, {
        headers: { Origin: serverOrigin },
        data: {
          profileId: adultId,
          gameId: 'nonograms',
          puzzleId: `nonograms-daily-${todayKey}-easy-v1`,
          mode: 'daily',
          dailyDate: todayKey,
          difficulty: 'easy',
          grid: new Array<boolean>(25).fill(false),
          elapsedMs: 15_000,
        },
      });
      expect(badRes.status()).toBe(422);

      // Play & solve today's Nonograms Daily Easy.
      await goToTab(page, 'Play');
      const dailyHero = page.getByRole('region', { name: 'Daily Puzzle' });
      await dailyHero.getByRole('tab', { name: /Nonograms/i }).click();
      await dailyHero.getByRole('button', { name: /Play Daily/i }).click();

      await expect(page.getByRole('grid', { name: '5 by 5 Nonograms board' })).toBeVisible({
        timeout: 15_000,
      });

      const { size, solution } = await readCluesAndSolve(page);
      // Ensure elapsed time exceeds minimum 1000ms server threshold before placing final cell.
      await page.waitForTimeout(1300);
      await fillSolutionCells(page, size, solution);

      const victoryDialog = page.getByRole('dialog');
      await expect(victoryDialog).toBeVisible({ timeout: 10_000 });
      await expect(victoryDialog.getByText('#1 of 1 in Household')).toBeVisible({
        timeout: 15_000,
      });

      await victoryDialog.getByRole('button', { name: 'View Leaderboard' }).click();
      await expect(page.getByRole('region', { name: 'Leaderboards' })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Nonograms', selected: true })).toBeVisible();
      await expect(page.getByRole('region', { name: "Today's Family Daily" })).toContainText(
        'Alex',
      );
      await expect(
        page.getByRole('list', { name: 'Ranked verified times' }).getByText('Alex'),
      ).toBeVisible({
        timeout: 10_000,
      });

      await auditAllFourThemeModes(page, 'Nonograms Leaderboards tab');
    } finally {
      await context.close();
    }
  });

  test('runs two-player H2H Nonograms race with spoiler-free progress, reconnect, podium, and rematch', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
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

    const guestInboundFrames: string[] = [];
    guestPage.on('websocket', (ws) => {
      ws.on('framereceived', (frame) => {
        if (typeof frame.payload === 'string') {
          guestInboundFrames.push(frame.payload);
        }
      });
    });

    try {
      // 0. Sign into Household A (Alex, bootstrapped in prior test) and invite Household B (Blair)
      await hostPage.goto('/');
      await completeOfflineOnboarding(hostPage);
      await goToTab(hostPage, 'Settings');
      const accountHost = hostPage.getByRole('region', { name: 'Account and Sync' });
      const signInForm = accountHost.getByRole('form', { name: 'Sign In' });
      await signInForm.getByLabel('Email address').fill('ng-lb-alex@example.com');
      await signInForm.getByLabel('Password').fill('hearthside-pass-123');
      await signInForm.getByRole('button', { name: 'Sign In' }).click();
      await expect(accountHost.getByText('Ceramic Home')).toBeVisible({ timeout: 15_000 });

      await goToTab(hostPage, 'Family');
      const familyRegion = hostPage.getByRole('region', { name: 'Family' });
      await familyRegion.getByRole('button', { name: 'Link Local' }).first().click();
      await expect(familyRegion.getByText('On device (Alex)')).toBeVisible({ timeout: 10_000 });

      const inviteForm = familyRegion.getByRole('form', { name: 'Create Invite' });
      await inviteForm.getByLabel('Invite type').selectOption('new_household');
      await inviteForm.getByLabel('Email hint (optional)').fill('blair-ng-h2h@example.com');
      await inviteForm.getByRole('button', { name: 'Create Invite' }).click();
      const inviteUrl = await familyRegion.getByLabel('One-time invite link').inputValue();

      // Guest redeems invite & creates Oak Family + Blair
      await guestPage.goto(inviteUrl);
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      const accountGuest = guestPage.getByRole('region', { name: 'Sign In or Create Account' });
      const redeemForm = accountGuest.getByRole('form', { name: 'Redeem Invite' });
      await redeemForm.getByLabel('Your display name').fill('Blair');
      await redeemForm.getByLabel('Email address').fill('blair-ng-h2h@example.com');
      await redeemForm.getByLabel('Password (min 10 characters)').fill('oak-pass-123');
      await redeemForm
        .getByLabel('New household name (only for new-household invites)')
        .fill('Oak Family');
      await redeemForm.getByRole('button', { name: 'Create Account from Invite' }).click();
      await expect(guestPage.getByText('Welcome, Blair')).toBeVisible({ timeout: 15_000 });

      // Host creates a Nonograms Easy (5x5) H2H room.
      await goToTab(hostPage, 'Play');
      const h2hCard = hostPage.getByRole('region', { name: 'Head-to-Head Race' });
      await h2hCard.getByRole('button', { name: 'Host Race' }).click();
      await h2hCard.getByRole('button', { name: 'Nonograms' }).click();
      await h2hCard.getByRole('button', { name: 'Easy (5×5)' }).click();
      await h2hCard.getByRole('button', { name: 'Create Room' }).click();

      const codeEl = hostPage.getByTestId('h2h-room-code');
      await expect(codeEl).toBeVisible({ timeout: 10_000 });
      const roomCode = (await codeEl.innerText()).replace(/[^A-Z0-9]/gi, '').toUpperCase();

      // Guest joins via deep link /?room=<CODE>.
      await guestPage.goto(`/?room=${roomCode}`);
      await expect(guestPage.getByTestId('h2h-room-code')).toBeVisible({ timeout: 15_000 });
      expect(guestPage.url()).not.toContain('room=');

      await auditAllFourThemeModes(hostPage, 'Nonograms H2H Lobby');

      // Ready up & start race.
      await guestPage.getByRole('button', { name: 'Ready Up' }).click();
      await expect(hostPage.getByRole('button', { name: 'Start Race' })).toBeEnabled({
        timeout: 10_000,
      });
      await hostPage.getByRole('button', { name: 'Start Race' }).click();

      // Wait for countdown to finish -> active board on both devices.
      await expect(hostPage.getByRole('grid', { name: '5 by 5 Nonograms board' })).toBeVisible({
        timeout: 10_000,
      });
      await expect(guestPage.getByRole('grid', { name: '5 by 5 Nonograms board' })).toBeVisible({
        timeout: 10_000,
      });
      await expect(hostPage.locator('.hs-ng-countdown-overlay')).toHaveCount(0, {
        timeout: 8_000,
      });

      await expectZeroOverflowAndHiddenNav(hostPage, 'H2H Nonograms desktop 1280x800');
      await expectZeroOverflowAndHiddenNav(guestPage, 'H2H Nonograms mobile 390x844');

      // Assert zero solution leakage over WebSocket while actively playing.
      expect(
        guestInboundFrames.some((f) => f.includes('"solution"')),
        'Active guest WebSocket frame leaked "solution" before finish',
      ).toBe(false);

      // Host fills 2 cells -> Guest Opponent Strip updates percentage spoiler-free.
      const { size, solution } = await readCluesAndSolve(hostPage);
      await fillSolutionCells(hostPage, size, solution, { limit: 2 });
      const guestStrip = guestPage.getByTestId('h2h-opponent-strip');
      await expect(guestStrip.locator('.hs-h2h-opponent-stat')).not.toHaveText('0%', {
        timeout: 10_000,
      });

      // Guest fills 1 cell and reloads mid-match -> seat & progress restore.
      const guestSolved = await readCluesAndSolve(guestPage);
      await fillSolutionCells(guestPage, guestSolved.size, guestSolved.solution, { limit: 1 });
      await guestPage.reload();
      await expect(guestPage.getByRole('grid', { name: '5 by 5 Nonograms board' })).toBeVisible({
        timeout: 15_000,
      });

      await auditAllFourThemeModes(hostPage, 'H2H Nonograms board');

      // Both players finish -> Match Podium reveals picture & standings.
      await fillSolutionCells(hostPage, size, solution, { skipAlreadyFilled: true });
      await fillSolutionCells(guestPage, guestSolved.size, guestSolved.solution, {
        skipAlreadyFilled: true,
      });

      const hostPodium = hostPage.getByRole('dialog', { name: 'Race Results' });
      await expect(hostPodium).toBeVisible({ timeout: 15_000 });
      await expect(hostPodium.getByText('#1')).toBeVisible();
      await expect(hostPodium.getByText('#2')).toBeVisible();
      await expect(
        hostPodium.getByRole('img', { name: /Completed pixel art picture/ }),
      ).toBeVisible();

      await auditAllFourThemeModes(hostPage, 'Nonograms H2H Match Podium');

      // Host triggers Rematch -> both return to Lobby cleanly.
      await hostPodium.getByRole('button', { name: 'Rematch' }).click();
      await expect(hostPage.getByTestId('h2h-room-code')).toBeVisible({ timeout: 10_000 });
      await expect(guestPage.getByTestId('h2h-room-code')).toBeVisible({ timeout: 10_000 });
    } finally {
      await hostCtx.close();
      await guestCtx.close();
    }
  });
});
