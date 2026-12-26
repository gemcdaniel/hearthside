import { expect, test, type Page } from '@playwright/test';
import {
  preapproveEmailAsAdmin,
  signInAndOpenApp,
  startE2EServer,
  type E2EServerHandle,
} from './helpers/server';
import {
  completeOfflineOnboarding,
  expectAllVisibleImagesLoaded,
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

test.describe('Phase 11 Word Search E2E & WCAG 2.1 AA Suite', () => {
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
      if (
        msg.type() === 'error' &&
        !allowOfflineNoise &&
        !msg.text().includes('401 (Unauthorized)')
      ) {
        consoleErrors.push(msg.text());
      }
    });

    try {
      await page.goto(serverOrigin);
      await completeOfflineOnboarding(page);
      await expectAllVisibleImagesLoaded(page, 'Play screen with Word Search cover');

      await selectGameCategory(page, 'Word & Letter');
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
      await selectGameCategory(page, 'Word & Letter');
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
      await signInAndOpenApp(page, serverOrigin, {
        email: server.adminEmail,
        name: 'Morgan',
      });

      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

      // D35 tamper check: incomplete/tampered foundSelections returns 422
      const tamperRes = await context.request.post(
        `${serverOrigin}/api/v1/leaderboards/submissions`,
        {
          headers: { Origin: serverOrigin },
          data: {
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
      // 0. Sign in Host (Morgan) and pre-approve Guest (Blair)
      await signInAndOpenApp(hostPage, serverOrigin, {
        email: server.adminEmail,
        name: 'Morgan',
      });
      await preapproveEmailAsAdmin(
        hostContext,
        serverOrigin,
        'blair-ws-h2h@hearthside.test',
        false,
      );
      await signInAndOpenApp(guestPage, serverOrigin, {
        email: 'blair-ws-h2h@hearthside.test',
        name: 'Blair',
      });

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
