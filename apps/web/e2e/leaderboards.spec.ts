import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  completeOfflineOnboarding,
  ensureServiceWorkerReady,
  expectNoSevereAxeViolations,
  goToTab,
  launchDailyEasy,
  launchStandardSudoku,
  THEME_MODES,
} from './helpers/shell';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(CURRENT_DIR, '../../..');
const WEB_DIST_DIR = path.resolve(REPO_ROOT, 'apps/web/dist');

function getLocalDateYYYYMMDD(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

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
      // Server still booting.
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for Go server healthz at ${baseUrl}`);
}

async function syncViaSettings(page: Page): Promise<void> {
  await goToTab(page, 'Settings');
  const syncCard = page.getByRole('region', { name: 'Cloud Sync Status' });
  await expect(syncCard).toBeVisible();
  await syncCard.getByRole('button', { name: 'Sync Now' }).click();
  await expect(syncCard.getByText('Synced', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(syncCard.getByRole('button', { name: 'Sync Now' })).toBeEnabled({ timeout: 15_000 });
  await goToTab(page, 'Play');
}

interface EmptyCellStep {
  readonly index: number;
  readonly row: number;
  readonly col: number;
  readonly digit: string;
}

async function readActiveSaveStepsFromIdb(
  page: Page,
  targetSlot: string,
): Promise<EmptyCellStep[] | null> {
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
        state: {
          completed?: boolean;
          puzzle: { solution: string };
          cells: Array<{ value: number; given: boolean }>;
        };
      };
      if (parsed.state.completed) {
        return null;
      }
      const steps: EmptyCellStep[] = [];
      for (let idx = 0; idx < parsed.state.cells.length; idx += 1) {
        const cell = parsed.state.cells[idx];
        const digit = parsed.state.puzzle.solution[idx];
        if (cell && !cell.given && cell.value === 0 && digit) {
          steps.push({
            index: idx,
            row: Math.floor(idx / 9) + 1,
            col: (idx % 9) + 1,
            digit,
          });
        }
      }
      return steps;
    } finally {
      db.close();
    }
  }, targetSlot);
}

async function readRemainingCellsForSlot(page: Page, slot: string): Promise<EmptyCellStep[]> {
  let steps = await readActiveSaveStepsFromIdb(page, slot);
  if (!steps) {
    const pauseBtn = page.getByRole('button', { name: 'Pause', exact: true });
    await expect(pauseBtn).toBeEnabled({ timeout: 15_000 });
    await pauseBtn.click();
    await expect(page.getByTestId('pause-curtain')).toBeVisible();
    await expect
      .poll(
        async () => {
          steps = await readActiveSaveStepsFromIdb(page, slot);
          return steps !== null;
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    await page.getByRole('button', { name: 'Resume Game' }).click();
    await expect(page.getByTestId('pause-curtain')).toBeHidden();
    await expect(page.getByRole('grid', { name: '9 by 9 Sudoku board' })).toBeVisible();
  }
  if (!steps) {
    throw new Error(`Active save not found in IndexedDB for slot "${slot}"`);
  }
  return steps;
}

async function solveActiveBoardFromIndexedDb(
  page: Page,
  slot: string,
  options: { readonly useOneHint?: boolean } = {},
): Promise<void> {
  const grid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
  await expect(grid).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight))
    .toBe(true);

  if (options.useOneHint) {
    await page.getByRole('button', { name: 'Hint' }).click();
    await expect(page.getByTestId('sudoku-hint-card')).toBeVisible({ timeout: 15_000 });
  }

  const steps = await readRemainingCellsForSlot(page, slot);
  if (steps.length === 0) {
    throw new Error(`Expected at least 1 empty cell to solve in slot "${slot}"`);
  }

  const notesBtn = page.getByRole('button', { name: 'Notes' });
  if ((await notesBtn.getAttribute('aria-pressed')) === 'true') {
    await notesBtn.click();
    await expect(notesBtn).toHaveAttribute('aria-pressed', 'false');
  }

  const allButLast = steps.slice(0, -1);
  const lastStep = steps[steps.length - 1]!;
  for (const step of allButLast) {
    await grid
      .getByRole('gridcell', { name: new RegExp(`Row ${step.row}, Column ${step.col}`) })
      .click();
    await page.keyboard.press(step.digit);
  }

  // Wait until elapsedMs >= 2s to stay cleanly above D35's 1000ms server validation minimum.
  await expect(page.getByLabel(/^Elapsed time /)).toHaveText(
    /^(?:00:0[2-9]|00:[1-5]\d|0[1-9]:|[1-9]\d:)/,
    { timeout: 10_000 },
  );

  await grid
    .getByRole('gridcell', { name: new RegExp(`Row ${lastStep.row}, Column ${lastStep.col}`) })
    .click();
  await page.keyboard.press(lastStep.digit);

  await expect(page.getByRole('dialog', { name: /Puzzle Solved!/ })).toBeVisible({
    timeout: 15_000,
  });
}

test.describe('Phase 6 Multi-Household Leaderboards, Privacy & WCAG 2.1 AA E2E', () => {
  test.describe.configure({ mode: 'serial' });

  let tmpDir = '';
  let serverProc: ChildProcess | null = null;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearthside-lb-e2e-'));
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
    const dbPath = path.join(tmpDir, 'leaderboards-e2e.db');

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
        // Two households plus 4-theme Axe tab switching share 127.0.0.1 in E2E; rate limiting is tested in security_test.go.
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

  test('verifies multi-household leaderboards, tamper 422, offline child queue, privacy toggles, nickname picker, and 4-theme WCAG 2.1 AA', async ({
    browser,
  }) => {
    test.setTimeout(180_000);

    const householdAContext: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      extraHTTPHeaders: { 'X-Forwarded-For': '203.0.113.21' },
    });
    const householdBContext: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      extraHTTPHeaders: { 'X-Forwarded-For': '203.0.113.22' },
    });

    const pageA = await householdAContext.newPage();
    const pageB = await householdBContext.newPage();

    const pageErrors: string[] = [];
    const onlineConsoleErrors: string[] = [];
    let allowOfflineNetworkErrors = false;

    for (const p of [pageA, pageB]) {
      p.on('pageerror', (err) => pageErrors.push(err.message));
      p.on('console', (msg) => {
        if (msg.type() === 'error' && !allowOfflineNetworkErrors) {
          onlineConsoleErrors.push(msg.text());
        }
      });
    }

    const todayDate = getLocalDateYYYYMMDD();
    const dailySlot = `daily:${todayDate}:easy`;

    try {
      // 1. Bootstrap Household A on Settings, then link & add child profile on Family
      await pageA.goto(serverOrigin);
      await completeOfflineOnboarding(pageA);
      await ensureServiceWorkerReady(pageA);
      await goToTab(pageA, 'Settings');
      const accountA = pageA.getByRole('region', { name: 'Account and Sync' });
      const bootForm = accountA.getByRole('form', { name: 'Set Up Household' });
      await bootForm.getByLabel('Household name').fill('Oakwood Family');
      await bootForm.getByLabel('Your display name').fill('Alex');
      await bootForm.getByLabel('Email address').fill('alex@example.com');
      await bootForm.getByLabel('Password (min 10 characters)').fill('oakwood-pass-123');
      await bootForm.getByRole('button', { name: 'Set Up Household' }).click();
      await expect(accountA.getByText('Oakwood Family')).toBeVisible();

      await goToTab(pageA, 'Family');
      const familyA = pageA.getByRole('region', { name: 'Family' });
      await familyA.getByRole('button', { name: 'Link Local' }).click();
      await expect(familyA.getByText('On device (Alex)')).toBeVisible();

      const childForm = familyA.getByRole('form', { name: 'Add Child Profile' });
      const childNameInput = childForm.getByLabel(
        'Add child profile (no email or password needed)',
      );
      await childNameInput.fill('https://bad.example.com');
      await childForm.getByRole('button', { name: 'Add Child Profile' }).click();
      await expect(
        familyA.getByText(/Nicknames cannot contain website links or URLs/i),
      ).toBeVisible();

      await childNameInput.fill('<script>');
      await childForm.getByRole('button', { name: 'Add Child Profile' }).click();
      await expect(familyA.getByText(/Nicknames cannot include < or > brackets/i)).toBeVisible();

      await childForm.getByRole('button', { name: 'Fun Nicknames' }).click();
      await childForm.getByRole('button', { name: 'Cozy Fox' }).click();
      await expect(childNameInput).toHaveValue('Cozy Fox');
      await childForm.getByRole('button', { name: 'Add Child Profile' }).click();
      await expect(familyA.getByText('Added child profile "Cozy Fox".')).toBeVisible();

      const childFriendsCheckbox = familyA.getByLabel('Show Cozy Fox on Friends leaderboards');
      await expect(childFriendsCheckbox).not.toBeChecked();

      const inviteForm = familyA.getByRole('form', { name: 'Create Invite' });
      await inviteForm.getByLabel('Invite type').selectOption('new_household');
      await inviteForm.getByLabel('Email hint (optional)').fill('blair@example.com');
      await inviteForm.getByRole('button', { name: 'Create Invite' }).click();
      const inviteUrl = await familyA.getByLabel('One-time invite link').inputValue();
      expect(inviteUrl).toContain('/?invite=');

      // Add Cozy Fox to device, then switch active profile back to Alex in Who's Playing
      await familyA.getByRole('button', { name: 'Add to Device' }).first().click();
      await expect(pageA.getByRole('button', { name: /Active profile: Cozy Fox/ })).toBeVisible();

      const whosPlayingA = familyA.getByRole('region', { name: "Who's Playing" });
      await whosPlayingA.getByRole('button', { name: /^Alex/ }).click();
      await expect(pageA.getByRole('button', { name: /Active profile: Alex/ })).toBeVisible();
      await goToTab(pageA, 'Play');

      // Household B opens invite URL on Welcome screen -> Redeem Invite prefilled -> lands directly on Play as linked Blair
      await pageB.goto(inviteUrl);
      await expect(pageB).toHaveURL(`${serverOrigin}/`);
      await expect(pageB.getByRole('heading', { name: 'Welcome to Hearthside' })).toBeVisible();
      const accountB = pageB.getByRole('region', { name: 'Sign In or Create Account' });
      const redeemForm = accountB.getByRole('form', { name: 'Redeem Invite' });
      await redeemForm.getByLabel('Your display name').fill('Blair');
      await redeemForm.getByLabel('Email address').fill('blair@example.com');
      await redeemForm.getByLabel('Password (min 10 characters)').fill('birchwood-pass-123');
      await redeemForm
        .getByLabel('New household name (only for new-household invites)')
        .fill('Birchwood Family');
      await redeemForm.getByRole('button', { name: 'Create Account from Invite' }).click();
      await expect(pageB.getByText('Welcome, Blair')).toBeVisible({ timeout: 15_000 });

      // 2. D35 Server-side tamper rejection: altered 81-char grid returns 422 and creates 0 entries
      const meRes = await householdAContext.request.get(`${serverOrigin}/api/v1/auth/me`);
      expect(meRes.ok()).toBe(true);
      const meJson = (await meRes.json()) as {
        profiles: Array<{ id: string; isChild: boolean }>;
      };
      const adultA = meJson.profiles.find((p) => !p.isChild);
      expect(adultA).toBeTruthy();

      const dailyRes = await householdAContext.request.get(
        `${serverOrigin}/api/v1/puzzles/daily?date=${encodeURIComponent(todayDate)}&difficulty=easy`,
      );
      expect(dailyRes.ok()).toBe(true);
      const dailyJson = (await dailyRes.json()) as { puzzle: { id: string } };

      const tamperRes = await householdAContext.request.post(
        `${serverOrigin}/api/v1/leaderboards/submissions`,
        {
          headers: { Origin: serverOrigin },
          data: {
            profileId: adultA!.id,
            gameId: 'sudoku',
            puzzleId: dailyJson.puzzle.id,
            mode: 'daily',
            dailyDate: todayDate,
            solutionGrid: '1'.repeat(81),
            elapsedMs: 15_000,
            hintsUsed: 0,
          },
        },
      );
      expect(tamperRes.status()).toBe(422);

      const emptyBoardRes = await householdAContext.request.get(
        `${serverOrigin}/api/v1/leaderboards/daily?date=${encodeURIComponent(todayDate)}&difficulty=easy&scope=household`,
      );
      expect(emptyBoardRes.ok()).toBe(true);
      const emptyBoardJson = (await emptyBoardRes.json()) as { entries: unknown[] };
      expect(emptyBoardJson.entries).toHaveLength(0);

      // 3. Online Daily Solve on Household A (1 hint) -> Victory rank snippet & 4-theme Victory audit -> Full Leaderboards screen
      await launchDailyEasy(pageA);
      await solveActiveBoardFromIndexedDb(pageA, dailySlot, { useOneHint: true });
      const victoryA = pageA.getByRole('dialog', { name: /Puzzle Solved!/ });
      await expect(victoryA.getByText(/#1 of 1 in Household/)).toBeVisible({ timeout: 15_000 });
      await expect(victoryA.getByRole('button', { name: 'View Leaderboard' })).toBeVisible();

      for (const variant of THEME_MODES) {
        await pageA.evaluate(
          ([theme, mode]) => {
            document.documentElement.setAttribute('data-theme', theme);
            document.documentElement.setAttribute('data-mode', mode);
          },
          [variant.themeId, variant.modeId],
        );
        await expect(pageA.locator('body')).toHaveCSS('background-color', variant.bodyBgRgb);
        await expectNoSevereAxeViolations(
          pageA,
          `Victory Modal with rank (${variant.themeId}/${variant.modeId})`,
        );
      }
      await pageA.evaluate(() => {
        document.documentElement.setAttribute('data-theme', 'clean-minimal');
        document.documentElement.setAttribute('data-mode', 'light');
      });
      await expect(pageA.locator('body')).toHaveCSS('background-color', 'rgb(248, 250, 252)');

      await victoryA.getByRole('button', { name: 'View Leaderboard' }).click();
      const lbScreenA = pageA.getByRole('region', { name: 'Leaderboards' });
      const standingsA = lbScreenA.getByRole('region', { name: 'Leaderboard Standings' });
      await expect(lbScreenA).toBeVisible();
      await expect(
        pageA
          .getByRole('navigation', { name: 'Primary' })
          .getByRole('button', { name: 'Leaderboards', exact: true }),
      ).toHaveAttribute('aria-current', 'page');
      await expect(standingsA.getByText('Alex')).toBeVisible();
      await expect(standingsA.getByText('1 hint')).toBeVisible();
      await goToTab(pageA, 'Play');

      // Household B solves cleanly (0 hints) -> Friends board shows Clean vs 1 hint, zero PII, No-Hint Only filter
      await launchDailyEasy(pageB);
      await solveActiveBoardFromIndexedDb(pageB, dailySlot, { useOneHint: false });
      const victoryB = pageB.getByRole('dialog', { name: /Puzzle Solved!/ });
      await expect(victoryB.getByText(/#1 of 1 in Household/)).toBeVisible({ timeout: 15_000 });
      await victoryB.getByRole('button', { name: 'View Leaderboard' }).click();

      const lbScreenB = pageB.getByRole('region', { name: 'Leaderboards' });
      const standingsB = lbScreenB.getByRole('region', { name: 'Leaderboard Standings' });
      await expect(lbScreenB).toBeVisible();
      await lbScreenB.getByRole('tab', { name: 'Friends' }).click();
      await expect(standingsB.getByText('Alex')).toBeVisible({ timeout: 10_000 });
      await expect(standingsB.getByText('Oakwood Family')).toBeVisible();
      await expect(standingsB.getByText('1 hint')).toBeVisible();
      await expect(standingsB.getByText('Blair')).toBeVisible();
      await expect(standingsB.getByText('Clean')).toBeVisible();
      await expect(lbScreenB).not.toContainText('@example.com');

      const noHintBtnB = lbScreenB.getByRole('button', { name: 'No-Hint Only' });
      await noHintBtnB.click();
      await expect(standingsB.getByText('Blair')).toBeVisible();
      await expect(standingsB.getByText('Alex')).toBeHidden();
      await noHintBtnB.click();
      await expect(standingsB.getByText('Alex')).toBeVisible();
      await goToTab(pageB, 'Play');

      // 4. Child offline Daily solve -> reconnect auto-post -> Family Daily & Friends privacy toggle
      await goToTab(pageA, 'Family');
      await whosPlayingA.getByRole('button', { name: /^Cozy Fox/ }).click();
      await expect(pageA.getByRole('button', { name: /Active profile: Cozy Fox/ })).toBeVisible();
      await goToTab(pageA, 'Play');

      allowOfflineNetworkErrors = true;
      await householdAContext.setOffline(true);

      await launchDailyEasy(pageA);
      await solveActiveBoardFromIndexedDb(pageA, dailySlot, { useOneHint: false });
      const childVictory = pageA.getByRole('dialog', { name: /Puzzle Solved!/ });
      await expect(
        childVictory.getByText('Saved — will post to leaderboard when online'),
      ).toBeVisible({ timeout: 10_000 });
      await childVictory.getByRole('button', { name: 'Back to Library' }).click();

      await householdAContext.setOffline(false);
      allowOfflineNetworkErrors = false;
      await syncViaSettings(pageA);

      await goToTab(pageA, 'Leaderboards');
      const familyDailyA = lbScreenA.getByRole('region', { name: "Today's Family Daily" });
      await expect(familyDailyA.getByText('Alex')).toBeVisible({ timeout: 10_000 });
      await expect(familyDailyA.getByText('Cozy Fox')).toBeVisible({ timeout: 10_000 });
      await expect(familyDailyA.getByLabel(/^Easy: Solved in /)).toHaveCount(2);
      await expect(standingsA.getByText('Alex')).toBeVisible();
      await expect(standingsA.getByText('Cozy Fox')).toBeVisible();

      // Household B Friends board MUST hide Cozy Fox while friendsVisible is OFF
      await goToTab(pageB, 'Leaderboards');
      await lbScreenB.getByRole('tab', { name: 'Friends' }).click();
      await expect(standingsB.getByText('Alex')).toBeVisible();
      await expect(standingsB.getByText('Cozy Fox')).toBeHidden();
      await goToTab(pageB, 'Play');

      // Household A enables Show Cozy Fox on Friends leaderboards on Family -> Household B sees Cozy Fox cleanly
      await goToTab(pageA, 'Family');
      await childFriendsCheckbox.click();
      await expect(familyA.getByText('Cozy Fox is now shown on Friends leaderboards.')).toBeVisible(
        { timeout: 10_000 },
      );
      await expect(childFriendsCheckbox).toBeChecked();
      await goToTab(pageA, 'Play');

      await goToTab(pageB, 'Leaderboards');
      await lbScreenB.getByRole('tab', { name: 'Friends' }).click();
      await expect(standingsB.getByText('Cozy Fox')).toBeVisible({ timeout: 10_000 });
      await expect(lbScreenB).not.toContainText('@example.com');
      await goToTab(pageB, 'Play');

      // 5. Per-puzzle leaderboard verification from Standard Easy solve
      await launchStandardSudoku(pageA, 'Easy');
      await solveActiveBoardFromIndexedDb(pageA, 'easy', { useOneHint: false });
      const stdVictory = pageA.getByRole('dialog', { name: /Puzzle Solved!/ });
      await expect(stdVictory.getByText(/#1 of 1 in Household/)).toBeVisible({ timeout: 15_000 });
      await stdVictory.getByRole('button', { name: 'View Leaderboard' }).click();
      await expect(lbScreenA).toBeVisible();
      await expect(standingsA.getByText('This Puzzle')).toBeVisible();
      await expect(standingsA.getByText('Cozy Fox')).toBeVisible();
      await standingsA.getByRole('button', { name: 'Switch to Daily Boards' }).click();

      // 6. WCAG 2.1 AA 4-theme/mode audit across Settings, Family Nickname Picker & friendsVisible, and full-page Leaderboards tabs
      for (const variant of THEME_MODES) {
        await goToTab(pageA, 'Settings');
        const lookA = pageA.getByRole('region', { name: 'Look and Sound' });
        await lookA.getByRole('button', { name: variant.themeLabel }).click();
        await lookA.getByRole('button', { name: variant.modeLabel }).click();
        await expect(pageA.locator('html')).toHaveAttribute('data-theme', variant.themeId);
        await expect(pageA.locator('html')).toHaveAttribute('data-mode', variant.modeId);
        await expect(pageA.locator('body')).toHaveCSS('background-color', variant.bodyBgRgb);

        await goToTab(pageA, 'Family');
        const funNickBtn = familyA
          .getByRole('form', { name: 'Add Child Profile' })
          .getByRole('button', { name: /^Fun Nicknames$/ });
        if (
          (await funNickBtn.count()) > 0 &&
          (await funNickBtn.getAttribute('aria-expanded')) !== 'true'
        ) {
          await funNickBtn.click();
        }
        await expectNoSevereAxeViolations(
          pageA,
          `Family Nickname Picker & friendsVisible (${variant.themeId}/${variant.modeId})`,
        );

        await goToTab(pageA, 'Leaderboards');
        await lbScreenA.getByRole('tab', { name: 'Household' }).click();
        await expect(familyDailyA.getByText('Alex')).toBeVisible();
        await expectNoSevereAxeViolations(
          pageA,
          `Leaderboards Household (${variant.themeId}/${variant.modeId})`,
        );

        await lbScreenA.getByRole('tab', { name: 'Friends' }).click();
        await expect(lbScreenA.getByText('Blair')).toBeVisible();
        await expectNoSevereAxeViolations(
          pageA,
          `Leaderboards Friends (${variant.themeId}/${variant.modeId})`,
        );

        const filterBtn = lbScreenA.getByRole('button', { name: 'No-Hint Only' });
        await filterBtn.click();
        await expect(filterBtn).toHaveAttribute('aria-pressed', 'true');
        await expectNoSevereAxeViolations(
          pageA,
          `Leaderboards Friends No-Hint Only (${variant.themeId}/${variant.modeId})`,
        );
        await filterBtn.click();
        await expect(filterBtn).toHaveAttribute('aria-pressed', 'false');
      }

      expect(pageErrors).toEqual([]);
      expect(onlineConsoleErrors).toEqual([]);
    } finally {
      await householdAContext.close();
      await householdBContext.close();
    }
  });
});
