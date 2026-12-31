import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  completeOfflineOnboarding,
  expectNoSevereAxeViolations,
  selectGameCategory,
} from './helpers/shell';

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  pad = 0,
): boolean {
  return (
    a.x + pad < b.x + b.width &&
    a.x + a.width - pad > b.x &&
    a.y + pad < b.y + b.height &&
    a.y + a.height - pad > b.y
  );
}

async function openCardFromPlay(page: Page, gameTitle: string): Promise<void> {
  const playTab = page.getByRole('button', { name: 'Play', exact: true });
  if ((await playTab.count()) > 0 && (await playTab.first().isVisible())) {
    await playTab.first().click();
  }
  const categories = page.getByRole('tablist', { name: 'Game categories' });
  if (await categories.isVisible()) {
    await selectGameCategory(page, 'All Games');
  }
  const card = page.locator('.hs-boutique-game-card', { hasText: gameTitle }).first();
  await card.scrollIntoViewIfNeeded();
  await card.getByRole('button').first().click();
}

async function assertEffectiveTouchTarget(locator: Locator, label: string, minPx = 44) {
  const box = await locator.boundingBox();
  expect(box, `${label} must have a bounding box`).not.toBeNull();
  expect(box!.width, `${label} width (${box!.width.toFixed(1)}px)`).toBeGreaterThanOrEqual(
    minPx - 0.5,
  );
  expect(box!.height, `${label} height (${box!.height.toFixed(1)}px)`).toBeGreaterThanOrEqual(
    minPx - 0.5,
  );
}

test.describe('Phase 43 — Commercial Polish Wave 4', () => {
  test('Play screen naming, single desktop chrome, and Settings labels & disclosures', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    // Play screen display names & subtitle
    await expect(page.locator('.hs-subtitle')).toContainText('Offline Family Games & Puzzles');
    await selectGameCategory(page, 'All Games');
    const gamesRegion = page.getByRole('region', { name: 'Games' });
    await expect(gamesRegion.getByRole('heading', { name: 'Word Tiles' })).toBeVisible();
    await expect(gamesRegion.getByRole('heading', { name: 'Letter Grid' })).toBeVisible();

    // Desktop hides duplicate brand & profile trigger inside ShellHeader (sidebar owns them)
    await expect(page.locator('.hs-header .hs-title')).toBeHidden();
    await expect(page.locator('.hs-header .hs-profile-trigger')).toBeHidden();
    await expect(page.locator('.hs-nav-brand-btn')).toBeVisible();
    await expect(page.locator('.hs-nav-profile-btn')).toBeVisible();

    await expectNoSevereAxeViolations(page, 'Phase 43 Play Desktop');

    // Settings -> Gameplay & Pacing label
    await page.locator('.hs-nav-item', { hasText: 'Settings' }).click();
    await page.getByRole('tab', { name: /Gameplay/i }).click();
    await expect(page.getByRole('heading', { name: 'Tabletop & CPU Pacing' })).toBeVisible();

    // Settings -> Sound hides Holiday Override Active when music is unchecked
    await page.getByRole('tab', { name: /Sound/i }).click();
    const musicCheckbox = page.getByRole('checkbox', { name: 'Background music' });
    if (await musicCheckbox.isChecked()) {
      await musicCheckbox.uncheck();
    }
    await expect(page.getByText(/Holiday Override Active/i)).toHaveCount(0);

    // Settings -> Profile & Account shows Data & Diagnostics disclosure chevron & helper subtitle
    await page.getByRole('tab', { name: /Profile & Account/i }).click();
    const summary = page.locator('.hs-accordion-summary', { hasText: 'Data & Diagnostics' });
    await expect(summary).toBeVisible();
    await expect(summary.locator('.hs-accordion-chevron')).toBeVisible();
    await expect(summary.locator('.hs-accordion-summary-sub')).toContainText(
      /Persistent storage, JSON backup/i,
    );

    await expectNoSevereAxeViolations(page, 'Phase 43 Settings Desktop');
  });

  test('Mobile 390x844 Play daily tiers form 3-col row with Featured Games clearance', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    const tierButtons = page.locator('.hs-daily-tier-btn');
    const tierCount = await tierButtons.count();
    expect(tierCount).toBeGreaterThanOrEqual(3);
    const b0 = await tierButtons.nth(0).boundingBox();
    const b1 = await tierButtons.nth(1).boundingBox();
    const b2 = await tierButtons.nth(2).boundingBox();
    expect(b0 && b1 && b2).toBeTruthy();
    // All 3 daily tier buttons share the same single row on mobile
    expect(Math.abs(b0!.y - b1!.y)).toBeLessThan(4);
    expect(Math.abs(b1!.y - b2!.y)).toBeLessThan(4);

    // Zero horizontal overflow
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    // Featured Games section has bottom clearance above bottom nav bar
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const featuredBox = await page.locator('.hs-featured-section').boundingBox();
    const navBox = await page.locator('.hs-nav').boundingBox();
    expect(featuredBox && navBox).toBeTruthy();
    expect(featuredBox!.y + featuredBox!.height).toBeLessThanOrEqual(navBox!.y + 2);
  });

  test('Solitaire/FreeCell parity and Nonograms/Crowns/Word Search polish', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    // FreeCell: formatted date (no raw YYYY-MM-DD), ← Play, SFX toggle
    await openCardFromPlay(page, 'FreeCell');
    const fcSetup = page.getByTestId('freecell-setup');
    await expect(fcSetup).toBeVisible();
    await expect(fcSetup).not.toContainText(/\b\d{4}-\d{2}-\d{2}\b/);
    await page.getByTestId('freecell-start-freeplay').click();
    await expect(page.getByTestId('freecell-table')).toBeVisible();
    await expect(page.locator('.hs-fc-hud').getByRole('button', { name: '← Play' })).toBeVisible();
    await expect(page.locator('.hs-fc-hud').getByRole('button', { name: /SFX/i })).toBeVisible();
    await page.locator('.hs-fc-hud').getByRole('button', { name: '← Play' }).click();

    // Solitaire: ← Play exit parity + labeled Score:
    await openCardFromPlay(page, 'Solitaire');
    await page.getByRole('button', { name: /Deal Free Play|New \/ Resume Free Play/i }).click();
    await expect(page.getByTestId('solitaire-table')).toBeVisible();
    await expect(page.locator('.hs-sol-hud').getByRole('button', { name: '← Play' })).toBeVisible();
    await expect(page.getByTestId('solitaire-score')).toContainText(/^Score:/);
    await page.locator('.hs-sol-hud').getByRole('button', { name: '← Play' }).click();

    // Nonograms: New button present
    await openCardFromPlay(page, 'Nonograms');
    await expect(page.locator('.hs-ng-hud-right').getByRole('button', { name: 'New' })).toBeVisible(
      { timeout: 15000 },
    );
    await page.getByRole('button', { name: /Back to Play|← Play/i }).click();

    // Crowns: HUD toolbar aligned within board width
    await openCardFromPlay(page, 'Crowns');
    const crHud = page.locator('.hs-cr-hud');
    await expect(crHud).toBeVisible({ timeout: 15000 });
    const crHudBox = await crHud.boundingBox();
    expect(crHudBox).toBeTruthy();
    expect(crHudBox!.width).toBeLessThanOrEqual(660);
    await page.getByRole('button', { name: /Back to Play|← Play/i }).click();

    // Word Search: compact initial word bank on mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await openCardFromPlay(page, 'Word Search');
    const wsPanel = page.locator('.hs-ws-word-bank-panel');
    await expect(wsPanel).toBeVisible({ timeout: 15000 });
    const wsBox = await wsPanel.boundingBox();
    expect(wsBox).toBeTruthy();
    expect(wsBox!.height).toBeLessThanOrEqual(844 * 0.36);
  });

  test('Tabletop refinements: North clearance, Cribbage unboxed, Rummy contrast, Go Fish 2x2, Backgammon case rail, Reversi 4-sided frame', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    // Gin Rummy: North opponent fan does not overlap center score pill
    await openCardFromPlay(page, 'Gin Rummy');
    await page.getByRole('button', { name: /Deal/i }).click();
    await expect(page.locator('.hs-ct-compass-north')).toBeVisible({ timeout: 15000 });
    const grNorth = await page.locator('.hs-ct-compass-north').boundingBox();
    const grCenterFirst = await page.locator('.hs-ct-center > *').first().boundingBox();
    if (grNorth && grCenterFirst) {
      expect(rectsOverlap(grNorth, grCenterFirst, 1)).toBe(false);
    }
    await page.getByRole('button', { name: 'Exit' }).click();

    // Go Fish 4p: balanced 2x2 score pill grid
    await openCardFromPlay(page, 'Go Fish');
    const opp3 = page.getByRole('button', { name: '3 Opponents', exact: true });
    if (await opp3.isVisible()) {
      await opp3.click();
    }
    await page.getByRole('button', { name: /Deal/i }).click();
    const booksStrip = page.locator('.hs-gf-books-strip');
    await expect(booksStrip).toBeVisible({ timeout: 15000 });
    await expect(booksStrip).toHaveAttribute('data-seats', '4');
    const gfChips = booksStrip.locator('.hs-gf-book-chip');
    expect(await gfChips.count()).toBe(4);
    const cb0 = await gfChips.nth(0).boundingBox();
    const cb1 = await gfChips.nth(1).boundingBox();
    const cb2 = await gfChips.nth(2).boundingBox();
    const cb3 = await gfChips.nth(3).boundingBox();
    expect(cb0 && cb1 && cb2 && cb3).toBeTruthy();
    expect(Math.abs(cb0!.y - cb1!.y)).toBeLessThan(4);
    expect(Math.abs(cb2!.y - cb3!.y)).toBeLessThan(4);
    expect(cb2!.y).toBeGreaterThan(cb0!.y + 4);
    await page.getByRole('button', { name: 'Exit' }).click();

    // Cribbage: pegboard wrapper has transparent background (rests directly on felt)
    // and desktop North BanterBubble does not overlap pegboard when visible.
    await openCardFromPlay(page, 'Cribbage');
    await page.getByRole('button', { name: /Deal/i }).click();
    const pegboard = page.locator('.hs-ct-pegboard');
    await expect(pegboard).toBeVisible({ timeout: 15000 });
    const pegBg = await pegboard.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(pegBg).toBe('rgba(0, 0, 0, 0)');
    const crBubble = page.locator('[data-testid="banter-overlay"] .hs-ct-banter').first();
    if (await crBubble.isVisible()) {
      const crPegBox = await pegboard.boundingBox();
      const crBubBox = await crBubble.boundingBox();
      if (crPegBox && crBubBox) {
        expect(rectsOverlap(crPegBox, crBubBox, 2)).toBe(false);
      }
    }
    await page.getByRole('button', { name: 'Exit' }).click();

    // Rummy 500: high-contrast light parchment felt ink token on dark felt
    await openCardFromPlay(page, 'Rummy 500');
    await page.getByRole('button', { name: /Deal/i }).click();
    await expect(page.locator('.hs-r5-banner')).toBeVisible({ timeout: 15000 });
    const r5Ink = await page.locator('.hs-r5-banner').evaluate((el) => {
      const rgb = getComputedStyle(el).color.match(/\d+/g)?.map(Number) ?? [0, 0, 0];
      return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000;
    });
    expect(r5Ink).toBeGreaterThan(150);
    await page.getByRole('button', { name: 'Exit' }).click();

    // Backgammon: no duplicate Roll Dice pill in header, integrated bear-off rail inside case
    await openCardFromPlay(page, 'Backgammon');
    await page.getByRole('button', { name: /Start Game/i }).click();
    await expect(page.getByTestId('backgammon-board')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.hs-bt-header .hs-bt-pill-accent')).toHaveText('Your Move');
    await expect(page.locator('.hs-bg-case .hs-bg-bearoff')).toBeVisible();
    const bgBubble = page.locator('[data-testid="banter-overlay"] .hs-ct-banter').first();
    if (await bgBubble.isVisible()) {
      const bgTrayBox = await page.locator('.hs-bg-controls').boundingBox();
      const bgBubBox = await bgBubble.boundingBox();
      if (bgTrayBox && bgBubBox) {
        expect(rectsOverlap(bgTrayBox, bgBubBox, 2)).toBe(false);
      }
    }
    await page.getByRole('button', { name: 'Exit' }).click();

    // Reversi: 4-sided equal walnut frame padding around board
    await openCardFromPlay(page, 'Reversi');
    await page.getByRole('button', { name: /Start Game/i }).click();
    await expect(page.getByTestId('reversi-board')).toBeVisible({ timeout: 15000 });
    const rvFrame = await page.locator('.hs-rv-frame').evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        pt: parseFloat(cs.paddingTop),
        pr: parseFloat(cs.paddingRight),
        pb: parseFloat(cs.paddingBottom),
        pl: parseFloat(cs.paddingLeft),
      };
    });
    expect(rvFrame.pt).toBeGreaterThanOrEqual(8);
    expect(rvFrame.pb).toBeGreaterThanOrEqual(8);
    expect(Math.abs(rvFrame.pt - rvFrame.pl)).toBeLessThanOrEqual(1);
    expect(Math.abs(rvFrame.pb - rvFrame.pr)).toBeLessThanOrEqual(1);
  });

  test('Mobile 390x844 touch targets >=44px for Sudoku, Mancala, and Word Tiles', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    // Sudoku mobile numpad (all 9 digits >=44x44px)
    await openCardFromPlay(page, 'Sudoku');
    const numBtns = page.locator('.hs-sudoku-num-btn');
    await expect(numBtns.first()).toBeVisible({ timeout: 15000 });
    const numCount = await numBtns.count();
    expect(numCount).toBe(9);
    for (let i = 0; i < numCount; i++) {
      await assertEffectiveTouchTarget(numBtns.nth(i), `Sudoku digit ${i + 1}`, 44);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: /Play/i }).first().click();

    // Mancala mobile pits (>=44x44px)
    await openCardFromPlay(page, 'Mancala');
    await page.getByRole('button', { name: /Start Game/i }).click();
    const pits = page.locator('.hs-mc-pit');
    await expect(pits.first()).toBeVisible({ timeout: 15000 });
    const pitCount = await pits.count();
    for (let i = 0; i < pitCount; i++) {
      await assertEffectiveTouchTarget(pits.nth(i), `Mancala pit ${i}`, 44);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: 'Exit' }).click();

    // Word Tiles mobile keyboard key height >=44px
    await openCardFromPlay(page, 'Word Tiles');
    const keys = page.locator('.hs-wt-key');
    await expect(keys.first()).toBeVisible({ timeout: 15000 });
    const keyBox = await keys.first().boundingBox();
    expect(keyBox!.height).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: /Play/i }).first().click();

    // Farkle mobile 390x844: header buttons >=44px, zero overflow, banter clamped inside viewport
    await openCardFromPlay(page, 'Farkle');
    await page.getByRole('button', { name: /Start Game/i }).click();
    await expect(page.locator('.hs-fk-header')).toBeVisible({ timeout: 15000 });
    for (const btnLabel of ['Exit', 'Setup', 'Pts', 'How to play', 'Audio settings']) {
      const btn = page
        .locator('.hs-fk-header')
        .getByRole('button', { name: new RegExp(btnLabel, 'i') })
        .first();
      await assertEffectiveTouchTarget(btn, `Farkle mobile header "${btnLabel}"`, 44);
    }
    const fkBubble = page.locator('.hs-fk-banter-overlay .hs-ct-banter').first();
    if (await fkBubble.isVisible()) {
      const bb = await fkBubble.boundingBox();
      expect(bb!.x).toBeGreaterThanOrEqual(0);
      expect(bb!.x + bb!.width).toBeLessThanOrEqual(390);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(1);
    await expectNoSevereAxeViolations(page, 'Phase 43 Farkle Mobile 390x844');
  });
});
