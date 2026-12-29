import { expect, test, type Page } from '@playwright/test';
import {
  completeOfflineOnboarding,
  expectNoSevereAxeViolations,
  selectGameCategory,
} from './helpers/shell';

const PRODUCTION_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'wasm-unsafe-eval'; " +
  "style-src 'self' 'unsafe-inline'; " +
  "style-src-elem 'self'; " +
  "style-src-attr 'unsafe-inline'; " +
  "img-src 'self' data: blob:; " +
  "font-src 'self' data:; " +
  "connect-src 'self'; " +
  "worker-src 'self'; " +
  "manifest-src 'self'; " +
  "frame-ancestors 'none'; " +
  "base-uri 'self'; " +
  "form-action 'self'";

async function launchGuest(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
  });
  await page.route('**/*', async (route) => {
    const type = route.request().resourceType();
    if (type === 'document' || type === 'script' || type === 'worker') {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), 'content-security-policy': PRODUCTION_CSP },
      });
      return;
    }
    await route.continue();
  });
  await page.goto('/');
  await completeOfflineOnboarding(page);
  await expect(page.getByRole('tablist', { name: /Game categories/i })).toBeVisible();
}

async function assertZeroOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => ({
    scrollY: document.documentElement.scrollHeight - window.innerHeight,
    scrollX: document.documentElement.scrollWidth - window.innerWidth,
  }));
  expect(overflow.scrollY, `${label} v-overflow`).toBeLessThanOrEqual(2);
  expect(overflow.scrollX, `${label} h-overflow`).toBeLessThanOrEqual(2);
}

for (const vp of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test.describe(`Phase 39 Parlor Classics & Pass-and-Play (${vp.name})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test('Dominoes Solo vs. CPU & Pass-and-Play privacy curtain, overflow, zero shift, and WCAG', async ({
      page,
    }) => {
      await launchGuest(page);
      await selectGameCategory(page, 'Board Games');

      const dominoCard = page
        .getByRole('region', { name: 'Board Games' })
        .locator('article', { hasText: 'Dominoes' });
      await expect(dominoCard).toBeVisible();
      await dominoCard.getByRole('button', { name: 'Solo vs. CPU' }).click();
      await expect(page.getByTestId('dominoes-setup')).toBeVisible();
      await page.getByRole('button', { name: /Start Game/i }).click();
      await expect(page.getByTestId('domino-chain-stage')).toBeVisible();
      const stageBefore = await page.getByTestId('domino-chain-stage').boundingBox();
      await assertZeroOverflow(page, `dominoes-solo-${vp.name}`);
      const playableTile = page.locator('button[data-playable="true"]').first();
      if (await playableTile.isVisible({ timeout: 2000 }).catch(() => false)) {
        await playableTile.click();
        const rightBtn = page.getByTestId('domino-play-right');
        if (await rightBtn.isVisible({ timeout: 500 }).catch(() => false)) {
          await rightBtn.click();
        }
      }
      const stageAfter = await page.getByTestId('domino-chain-stage').boundingBox();
      expect(stageAfter?.y).toBe(stageBefore?.y);
      expect(stageAfter?.height).toBe(stageBefore?.height);
      await expectNoSevereAxeViolations(page, `dominoes-solo-${vp.name}`);

      // Exit to Play & open Pass & Play
      await page.getByRole('button', { name: 'Exit' }).click();
      await selectGameCategory(page, 'Board Games');
      await dominoCard.getByRole('button', { name: 'Pass & Play' }).click();

      await expect(page.getByTestId('dominoes-setup')).toBeVisible();
      await page.getByRole('textbox', { name: 'Seat 1' }).fill('Alice');
      await page.getByRole('textbox', { name: 'Seat 2' }).fill('Bob');
      await page.getByRole('button', { name: 'Start Pass & Play' }).click();

      await expect(page.getByTestId('pass-and-play-curtain')).toBeVisible();
      await expectNoSevereAxeViolations(page, `dominoes-curtain-${vp.name}`);
      await page.getByRole('button', { name: /Show Hand/i }).click();
      await expect(page.getByTestId('domino-chain-stage')).toBeVisible();
      await assertZeroOverflow(page, `dominoes-pnp-${vp.name}`);
      await expectNoSevereAxeViolations(page, `dominoes-pnp-${vp.name}`);
    });

    test('FreeCell Free Play & Daily Deal with 0px bottom clipping, zero shift, and WCAG', async ({
      page,
    }) => {
      await launchGuest(page);
      const fcCard = page
        .getByRole('region', { name: 'Card Games' })
        .locator('article', { hasText: 'FreeCell' });
      await expect(fcCard).toBeVisible();
      await fcCard.getByRole('button', { name: 'Free Play' }).click();

      await expect(page.getByTestId('freecell-setup')).toBeVisible();
      await page.getByTestId('freecell-start-freeplay').click();
      await expect(page.getByTestId('freecell-table')).toBeVisible();

      const tabBefore = await page.getByTestId('freecell-tableau').boundingBox();
      await page.getByRole('button', { name: 'Hint' }).click();
      const tabAfter = await page.getByTestId('freecell-tableau').boundingBox();
      expect(tabAfter?.y).toBe(tabBefore?.y);
      await assertZeroOverflow(page, `freecell-freeplay-${vp.name}`);

      const maxBottom = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('.hs-fc-col-item'));
        return items.reduce((max, el) => Math.max(max, el.getBoundingClientRect().bottom), 0);
      });
      expect(maxBottom).toBeLessThanOrEqual(vp.height);
      await expectNoSevereAxeViolations(page, `freecell-freeplay-${vp.name}`);

      await page.getByRole('button', { name: 'New' }).click();
      await expect(page.getByTestId('freecell-setup')).toBeVisible();
      await page.getByTestId('freecell-start-daily').click();
      await expect(page.getByTestId('freecell-table')).toBeVisible();
      await assertZeroOverflow(page, `freecell-daily-${vp.name}`);
      await expectNoSevereAxeViolations(page, `freecell-daily-${vp.name}`);
    });

    test('Pass-and-Play alternating turns on Connect Four and Chess', async ({ page }) => {
      await launchGuest(page);
      await selectGameCategory(page, 'Board Games');

      const c4Card = page
        .getByRole('region', { name: 'Board Games' })
        .locator('article', { hasText: 'Connect Four' });
      await c4Card.getByRole('button', { name: 'Pass & Play' }).click();
      await expect(page.getByTestId('connectfour-setup')).toBeVisible();
      await page.getByRole('textbox', { name: 'Seat 1' }).fill('P1');
      await page.getByRole('textbox', { name: 'Seat 2' }).fill('P2');
      await page.getByRole('button', { name: 'Start Pass & Play' }).click();
      const turnPill = page.getByText(/P[12]'s Turn/i);
      await expect(turnPill).toBeVisible();
      const firstTurnText = await turnPill.textContent();
      const expectedNext = firstTurnText?.includes('P1') ? /P2's Turn/i : /P1's Turn/i;
      await page
        .getByRole('button', { name: /Column 4/i })
        .first()
        .click();
      await expect(page.getByText(expectedNext).first()).toBeVisible();
      await assertZeroOverflow(page, `connectfour-pnp-${vp.name}`);
      await expectNoSevereAxeViolations(page, `connectfour-pnp-${vp.name}`);

      await page.getByRole('button', { name: 'Exit' }).click();
      await selectGameCategory(page, 'Board Games');
      const chessCard = page
        .getByRole('region', { name: 'Board Games' })
        .locator('article', { hasText: 'Chess' });
      await chessCard.getByRole('button', { name: 'Pass & Play' }).click();
      await expect(page.getByTestId('chess-setup')).toBeVisible();
      await page.getByRole('button', { name: 'Start Pass & Play' }).click();
      await expect(page.getByTestId('chess-board')).toBeVisible();
      await page.getByRole('button', { name: /^e2 white pawn/i }).click();
      await page.getByRole('button', { name: /^e4 empty/i }).click();
      await expect(page.getByText(/Black/i).first()).toBeVisible();
      await assertZeroOverflow(page, `chess-pnp-${vp.name}`);
      await expectNoSevereAxeViolations(page, `chess-pnp-${vp.name}`);
    });
  });
}
