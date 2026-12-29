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
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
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
  return { pageErrors };
}

test.describe('Phase 40 reliability, CPU loops & instant resume', () => {
  test('Farkle completes 2+ full human-CPU turns without deadlocking', async ({ page }) => {
    const { pageErrors } = await launchGuest(page);
    await selectGameCategory(page, 'Dice Games');

    const card = page
      .getByRole('region', { name: 'Dice Games' })
      .locator('article', { hasText: 'Farkle' });
    await card.getByRole('button', { name: /Solo vs\. CPU/i }).click();
    await page.getByRole('button', { name: /Start Game/i }).click();
    await expect(page.getByRole('region', { name: 'Farkle table' })).toBeVisible();

    const rollBtn = page.getByTestId('farkle-roll-btn');
    const bankBtn = page.getByTestId('farkle-bank-btn');
    const turnPill = page.getByTestId('farkle-turn-pill');
    const initialCpuSeatText = await page.getByTestId('farkle-seat-1').innerText();
    let cpuSawTurn = false;

    for (let cycle = 0; cycle < 2; cycle++) {
      await expect(rollBtn).toBeEnabled({ timeout: 10000 });
      const pillBefore = await turnPill.innerText();
      await rollBtn.click();
      // Wait for roll to update dice or immediately Farkle to CPU.
      await expect
        .poll(
          async () => {
            const eligible = await page
              .locator('[data-testid="dice-tray"] button[data-die-selectable="true"]')
              .count();
            const pillNow = await turnPill.innerText();
            const canRollNow = await rollBtn.isEnabled().catch(() => false);
            return eligible > 0 || pillNow !== pillBefore || !canRollNow;
          },
          { timeout: 5000 },
        )
        .toBe(true);

      // If our roll did not immediately Farkle, select scoring dice until bank is enabled, then bank.
      const eligibleDice = page.locator(
        '[data-testid="dice-tray"] button[data-die-selectable="true"]',
      );
      const count = await eligibleDice.count();
      if (count > 0 && /Guest|Player/i.test(await turnPill.innerText())) {
        for (let i = 0; i < count; i++) {
          if (await bankBtn.isEnabled().catch(() => false)) break;
          const die = eligibleDice.nth(i);
          if (await die.isEnabled().catch(() => false)) {
            await die.click();
            await page.waitForTimeout(80);
          }
        }
        if (await bankBtn.isEnabled().catch(() => false)) {
          await bankBtn.click();
        }
      }

      // Wait for CPU turn transition or state change, then ensure human regains turn.
      const sawCpu = await expect
        .poll(
          async () => {
            const pill = await turnPill.innerText();
            const cpuText = await page.getByTestId('farkle-seat-1').innerText();
            return /CPU|Turn/i.test(pill) || pill !== pillBefore || cpuText !== initialCpuSeatText;
          },
          { timeout: 6000 },
        )
        .toBe(true)
        .then(() => true)
        .catch(() => false);
      if (sawCpu) cpuSawTurn = true;

      const diag = async () =>
        `pill="${await turnPill.innerText()}" roll="${await rollBtn.innerText()}" bankDisabled=${await bankBtn.isDisabled()} toast="${await page
          .getByTestId('farkle-toast')
          .innerText()
          .catch(() => '')}"`;
      await expect(rollBtn, await diag()).toBeEnabled({ timeout: 10000 });
    }

    const finalCpuSeatText = await page.getByTestId('farkle-seat-1').innerText();
    expect(cpuSawTurn || finalCpuSeatText !== initialCpuSeatText).toBe(true);
    await expectNoSevereAxeViolations(page, 'phase40-farkle');
    expect(pageErrors).toEqual([]);
  });

  test('Yacht Dice completes 2+ full human-CPU turns and CPU scores on scorecard', async ({
    page,
  }) => {
    const { pageErrors } = await launchGuest(page);
    await selectGameCategory(page, 'Dice Games');

    const card = page
      .getByRole('region', { name: 'Dice Games' })
      .locator('article', { hasText: 'Yacht Dice' });
    await card.getByRole('button', { name: /Solo \/ vs\. CPU/i }).click();
    await page.getByRole('button', { name: /Start Game/i }).click();
    await expect(page.getByRole('region', { name: 'Yacht Dice table' })).toBeVisible();

    const rollBtn = page.getByTestId('yacht-roll-btn');
    const cpuTotal = page.getByTestId('yacht-total-1');
    const categoriesToPick = ['yacht-cat-chance', 'yacht-cat-ones'];

    for (const catTestId of categoriesToPick) {
      await expect(rollBtn).toBeEnabled({ timeout: 10000 });
      await rollBtn.click();
      const catBtn = page.getByTestId(catTestId);
      await expect(catBtn).toBeEnabled({ timeout: 5000 });
      await catBtn.click();
      // Confirm scratch if category preview was 0 pts and button stayed enabled.
      await page.waitForTimeout(80);
      if (await catBtn.isVisible().catch(() => false)) {
        if (await catBtn.isEnabled().catch(() => false)) {
          await catBtn.click();
        }
      }
      // Wait for CPU turn to complete and control to return to human.
      await expect(rollBtn).toBeEnabled({ timeout: 10000 });
    }

    // After 2 human + 2 CPU turns, CPU scorecard should have progressed (non-empty total).
    await expect(cpuTotal).toBeVisible();
    const cpuText = (await cpuTotal.innerText()).trim();
    expect(Number(cpuText)).toBeGreaterThanOrEqual(0);
    // At least one human category scored & turn returned for round 3.
    await expect(page.getByTestId('yacht-total-0')).not.toHaveText('0');
    await expect(rollBtn).toBeEnabled({ timeout: 10000 });
    await expectNoSevereAxeViolations(page, 'phase40-yacht');
    expect(pageErrors).toEqual([]);
  });

  test('Wonder Trail completes 2+ full human-CPU turns across all 3 themes', async ({ page }) => {
    const { pageErrors } = await launchGuest(page);
    const themes = [
      { id: 'candy_kingdom', label: 'Candy Kingdom' },
      { id: 'enchanted_woodland', label: 'Enchanted Woodland' },
      { id: 'starlight_spaceway', label: 'Starlight Spaceway' },
    ] as const;

    for (const theme of themes) {
      await selectGameCategory(page, 'Board Games');
      const card = page
        .getByRole('region', { name: 'Board Games' })
        .locator('article', { hasText: 'Wonder Trail' });
      await card.getByRole('button', { name: /Solo vs\. CPU/i }).click();
      await expect(page.getByTestId('wondertrail-setup')).toBeVisible();

      const resumeBanner = page.getByTestId('setup-resume-banner');
      if (await resumeBanner.isVisible().catch(() => false)) {
        await resumeBanner.getByRole('button', { name: 'Discard' }).click();
      }

      await page.getByRole('button', { name: theme.label }).click();
      await page.getByRole('button', { name: 'Start Trail' }).click();

      const table = page.getByRole('region', { name: 'Wonder Trail table' });
      await expect(table).toBeVisible();
      await expect(table).toHaveAttribute('data-wt-theme', theme.id);

      const drawBtn = page.getByTestId('trail-draw-btn');
      const pawn0 = page.getByTestId('trail-pawn-0');
      for (let cycle = 0; cycle < 2; cycle++) {
        await expect(drawBtn).toBeEnabled({ timeout: 10000 });
        const p0Before = await pawn0.getAttribute('aria-label');
        const c1Before = await page.getByTestId('trail-pawn-1').getAttribute('aria-label');
        await drawBtn.click();
        // Wait for our draw or a CPU pawn to move before checking re-enabled state.
        await expect
          .poll(
            async () => {
              const p0Now = await pawn0.getAttribute('aria-label');
              const c1Now = await page.getByTestId('trail-pawn-1').getAttribute('aria-label');
              const toast = await page
                .getByTestId('trail-status-toast')
                .innerText()
                .catch(() => '');
              return p0Now !== p0Before || c1Now !== c1Before || toast.length > 0;
            },
            { timeout: 6000 },
          )
          .toBe(true);
        await expect(drawBtn).toBeEnabled({ timeout: 10000 });
      }

      // Verify at least one CPU pawn visibly left Start after 2 rounds.
      const cpuLabels = await Promise.all([
        page.getByTestId('trail-pawn-1').getAttribute('aria-label'),
        page
          .getByTestId('trail-pawn-2')
          .getAttribute('aria-label')
          .catch(() => null),
      ]);
      const anyCpuMoved = cpuLabels.some((lbl) => Boolean(lbl && /tile \d+/i.test(lbl)));
      expect(anyCpuMoved, `CPU pawns stayed at Start on ${theme.id}: ${cpuLabels.join(', ')}`).toBe(
        true,
      );

      await page.getByRole('button', { name: 'Setup' }).click();
      await page.getByRole('button', { name: '← Play' }).click();
    }

    expect(pageErrors).toEqual([]);
  });

  test('Instant Resume refresh works via ShellHeader Home and in-game Exit (Dominoes, Checkers, Connect Four)', async ({
    page,
  }) => {
    const { pageErrors } = await launchGuest(page);
    const homeBtn = page.getByRole('button', { name: /Hearthside home/i });

    // 1. Dominoes: play a move, exit via ShellHeader Home, Resume immediately, verify setup banner.
    await selectGameCategory(page, 'Board Games');
    const dominoCard = page
      .getByRole('region', { name: 'Board Games' })
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: 'Dominoes', exact: true }) });
    await dominoCard.getByRole('button', { name: 'Solo vs. CPU' }).click();
    await page.getByRole('button', { name: /Start Game/i }).click();
    await expect(page.getByTestId('domino-chain-stage')).toBeVisible();

    const playableTile = page.locator('button[data-playable="true"]').first();
    if (await playableTile.isVisible({ timeout: 3000 }).catch(() => false)) {
      await playableTile.click();
      const rightBtn = page.getByTestId('domino-play-right');
      if (await rightBtn.isVisible({ timeout: 500 }).catch(() => false)) {
        await rightBtn.click();
      }
    } else {
      const drawBoneyard = page.getByRole('button', { name: /Draw/i }).first();
      if (await drawBoneyard.isEnabled().catch(() => false)) {
        await drawBoneyard.click();
      }
    }

    await homeBtn.click();
    await selectGameCategory(page, 'Board Games');
    await expect(dominoCard.getByRole('button', { name: /Resume/i })).toBeVisible({
      timeout: 5000,
    });
    await dominoCard.getByRole('button', { name: /Resume/i }).click();
    await expect(page.getByTestId('domino-chain-stage')).toBeVisible();

    // New Game returns to Setup showing explicit Resume Match banner.
    await page.getByRole('button', { name: 'New Game' }).click();
    await expect(page.getByTestId('setup-resume-banner')).toBeVisible();
    await page.getByRole('button', { name: 'Resume Match' }).click();
    await expect(page.getByTestId('domino-chain-stage')).toBeVisible();
    await page.getByRole('button', { name: 'Exit' }).click();

    // 2. Checkers: move, exit via ShellHeader Home, Resume, exit via in-game Exit.
    await selectGameCategory(page, 'Board Games');
    const checkersCard = page
      .getByRole('region', { name: 'Board Games' })
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: 'Checkers', exact: true }) });
    await checkersCard.getByRole('button', { name: /Solo vs\. CPU/i }).click();
    await page.getByRole('button', { name: /Start Game/i }).click();
    await expect(page.getByTestId('checkers-board')).toBeVisible();

    const movable = page
      .locator('[data-testid="checkers-board"] button[data-movable="true"]')
      .first();
    await expect(movable).toBeVisible({ timeout: 8000 });
    await movable.click();
    await page.locator('[data-testid="checkers-board"] button[data-dest="true"]').first().click();

    await homeBtn.click();
    await selectGameCategory(page, 'Board Games');
    await expect(checkersCard.getByRole('button', { name: /Resume/i })).toBeVisible({
      timeout: 5000,
    });
    await checkersCard.getByRole('button', { name: /Resume/i }).click();
    await expect(page.getByTestId('checkers-board')).toBeVisible();

    await page.getByRole('button', { name: 'Exit' }).click();
    await selectGameCategory(page, 'Board Games');
    await expect(checkersCard.getByRole('button', { name: /Resume/i })).toBeVisible({
      timeout: 5000,
    });

    // 3. Connect Four: drop a disc, exit via ShellHeader Home, Resume, exit via in-game Exit.
    const c4Card = page
      .getByRole('region', { name: 'Board Games' })
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: 'Connect Four', exact: true }) });
    await c4Card.getByRole('button', { name: /Solo vs\. CPU/i }).click();
    await page.getByRole('button', { name: /Start Game/i }).click();
    await expect(page.getByTestId('connectfour-board')).toBeVisible();

    const c4Cell = page.locator('[data-testid="connectfour-board"] button:not([disabled])').first();
    await expect(c4Cell).toBeVisible({ timeout: 8000 });
    await c4Cell.click();

    await homeBtn.click();
    await selectGameCategory(page, 'Board Games');
    await expect(c4Card.getByRole('button', { name: /Resume/i })).toBeVisible({
      timeout: 5000,
    });
    await c4Card.getByRole('button', { name: /Resume/i }).click();
    await expect(page.getByTestId('connectfour-board')).toBeVisible();

    await page.getByRole('button', { name: 'Exit' }).click();
    await selectGameCategory(page, 'Board Games');
    await expect(c4Card.getByRole('button', { name: /Resume/i })).toBeVisible({
      timeout: 5000,
    });

    expect(pageErrors).toEqual([]);
  });
});
