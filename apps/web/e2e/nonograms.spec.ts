import { expect, test, type Page } from '@playwright/test';
import {
  preapproveEmailAsAdmin,
  signInAndOpenApp,
  startE2EServer,
  type E2EServerHandle,
} from './helpers/server';
import {
  completeOfflineOnboarding,
  expectNoSevereAxeViolations,
  goToTab,
  selectGameCategory,
  THEME_MODES,
} from './helpers/shell';

async function auditAllFourThemeModes(page: Page, labelPrefix: string): Promise<void> {
  const original = await page.evaluate(() => ({
    theme: document.documentElement.getAttribute('data-theme') ?? 'warm-hearthside',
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

test.describe('Phase 13 Nonograms E2E & WCAG 2.1 AA Suite', () => {
  test.describe.configure({ mode: 'serial' });

  let server: E2EServerHandle;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    server = await startE2EServer();
    serverOrigin = server.serverOrigin;
  });

  test.afterAll(async () => {
    await server?.stop();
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

      await selectGameCategory(page, 'Logic & Grid');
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
      await selectGameCategory(page, 'Logic & Grid');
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
      await signInAndOpenApp(page, serverOrigin, {
        email: server.adminEmail,
        name: 'Alex',
      });

      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

      // Tamper rejection check via authenticated API call -> 422.
      const badRes = await context.request.post(`${serverOrigin}/api/v1/leaderboards/submissions`, {
        headers: { Origin: serverOrigin },
        data: {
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
      // 0. Sign in Host (Alex) and pre-approve Guest (Blair)
      await signInAndOpenApp(hostPage, serverOrigin, {
        email: server.adminEmail,
        name: 'Alex',
      });
      await preapproveEmailAsAdmin(hostCtx, serverOrigin, 'blair-ng-h2h@hearthside.test', false);
      await signInAndOpenApp(guestPage, serverOrigin, {
        email: 'blair-ng-h2h@hearthside.test',
        name: 'Blair',
      });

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
