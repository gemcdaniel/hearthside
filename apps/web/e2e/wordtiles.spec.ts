import { expect, test, type BrowserContext, type Page } from '@playwright/test';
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
  openSettingsTab,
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
      await expectAllVisibleImagesLoaded(page, 'Play screen with Wordtiles cover');

      await selectGameCategory(page, 'Word & Letter');
      const wordtilesCard = page.locator('.hs-boutique-game-card', { hasText: 'Word Tiles' });
      await expect(wordtilesCard).toBeVisible();

      // Verify 4-Letter & 6-Letter launch and 100dvh zero-scroll
      for (const [label, gridName] of [
        ['4-Letter', '6 by 4 Wordtiles board'],
        ['6-Letter', '6 by 6 Wordtiles board'],
      ] as const) {
        await wordtilesCard.getByRole('button', { name: label, exact: true }).click();
        await expect(page.getByRole('grid', { name: gridName })).toBeVisible({ timeout: 20_000 });
        await expectZeroOverflowAndHiddenNav(page, `Wordtiles ${label} Desktop`);
        await page.getByRole('button', { name: 'Back to Play' }).click();
        await selectGameCategory(page, 'Word & Letter');
        await expect(wordtilesCard).toBeVisible();
      }

      // Enable Hard Mode in Settings -> Gameplay & Pacing -> Wordtiles
      await goToTab(page, 'Settings');
      await openSettingsTab(page, 'Gameplay & Pacing');
      const hardModeCheckbox = page.getByLabel(
        'Hard Mode (revealed hints must be used in subsequent guesses)',
      );
      await hardModeCheckbox.check();
      await expect(hardModeCheckbox).toBeChecked();

      await goToTab(page, 'Play');
      await selectGameCategory(page, 'Word & Letter');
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

      // Ensure async IndexedDB save is committed before offline cold-reload
      await page.getByRole('button', { name: 'Back to Play' }).click();
      await expect(page.getByRole('region', { name: 'Continue Playing' })).toBeVisible({
        timeout: 10_000,
      });

      // Offline cold-reload resilience
      allowOfflineNoise = true;
      await context.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await completeOfflineOnboarding(page);
      await selectGameCategory(page, 'Word & Letter');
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

      await selectGameCategory(page, 'Word & Letter');
      const wordtilesCard = page.locator('.hs-boutique-game-card', { hasText: 'Word Tiles' });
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
    const creatorCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const solverCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await creatorCtx.newPage();
    const solverPage = await solverCtx.newPage();

    try {
      await signInAndOpenApp(page, serverOrigin, {
        email: server.adminEmail,
        name: 'Morgan',
      });
      await preapproveEmailAsAdmin(creatorCtx, serverOrigin, 'sam-wt@hearthside.test', false);
      await signInAndOpenApp(solverPage, serverOrigin, {
        email: 'sam-wt@hearthside.test',
        name: 'Sam',
      });

      // Morgan creates Family Word Challenge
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

      // Sam reloads Play and solves Morgan's challenge
      await solverPage.reload();
      await expect(solverPage.getByText('Welcome, Sam')).toBeVisible({ timeout: 15_000 });
      const solverChallengesCard = solverPage.getByRole('region', {
        name: 'Family Word Challenges',
      });
      await solverChallengesCard.getByRole('button', { name: 'Play', exact: true }).click();
      await expect(solverPage.getByRole('grid', { name: '6 by 5 Wordtiles board' })).toBeVisible({
        timeout: 20_000,
      });

      // Secret word must not leak in DOM while playing
      const bodyTextWhilePlaying = await solverPage.evaluate(() => document.body.innerText);
      expect(bodyTextWhilePlaying.toUpperCase()).not.toContain('CRANE');

      await submitWordViaKeyboard(solverPage, 'SLATE');
      await expect(
        solverPage.getByRole('gridcell', {
          name: /^Row 1, letter 1: S, (?:correct spot|in word, wrong spot|not in word)/,
        }),
      ).toBeVisible({ timeout: 10_000 });

      await submitWordViaKeyboard(solverPage, 'CRANE');
      const solvedHeading = solverPage.getByRole('heading', { name: 'Word Solved!' });
      await expect(solvedHeading).toBeVisible({ timeout: 10_000 });

      const summaryModal = solverPage.getByRole('dialog');
      await expect(summaryModal).toContainText('CRANE');
      const resultsList = summaryModal.getByRole('list', { name: 'Household Challenge Results' });
      await expect(resultsList).toContainText('Sam');
      await expect(resultsList).toContainText('2/6');
    } finally {
      await creatorCtx.close();
      await solverCtx.close();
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
      // 1. Sign in Host (Morgan) and pre-approve Guest (Blair)
      await signInAndOpenApp(hostPage, serverOrigin, {
        email: server.adminEmail,
        name: 'Morgan',
      });
      await preapproveEmailAsAdmin(hostContext, serverOrigin, 'blair-wt@hearthside.test', false);
      await signInAndOpenApp(guestPage, serverOrigin, {
        email: 'blair-wt@hearthside.test',
        name: 'Blair',
      });

      // 2. Host creates Wordtiles 5-Letter race; Guest joins via /?room=<CODE>
      const h2hEntryHost = hostPage.getByRole('region', { name: 'Head-to-Head Race' });
      await h2hEntryHost.getByRole('button', { name: 'Host Race' }).click();
      const hostOptions = h2hEntryHost.getByRole('region', { name: 'Host Race Options' });
      await hostOptions.getByRole('button', { name: 'Word Tiles', exact: true }).click();
      await hostOptions.getByRole('button', { name: '5-Letter', exact: true }).click();
      await hostOptions.getByRole('button', { name: 'Create Room' }).click();

      const hostLobby = hostPage.getByRole('region', { name: 'Head-to-Head Lobby' });
      await expect(hostLobby.getByRole('heading', { name: 'Word Tiles Race Room' })).toBeVisible({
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
      await expect(guestLobby.getByRole('heading', { name: 'Word Tiles Race Room' })).toBeVisible({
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

      await guestPage.waitForTimeout(300);
      await guestPage.reload();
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
      await expect(hostLobby.getByRole('heading', { name: 'Word Tiles Race Room' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(guestLobby.getByRole('heading', { name: 'Word Tiles Race Room' })).toBeVisible({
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
