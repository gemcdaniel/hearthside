import { expect, test, type Page } from '@playwright/test';
import { completeOfflineOnboarding, expectNoSevereAxeViolations } from './helpers/shell';

const VIEWPORTS = [
  { name: 'desktop-1280x800', width: 1280, height: 800, requireNoScroll: true },
  { name: 'laptop-1280x720', width: 1280, height: 720, requireNoScroll: true },
  { name: 'tablet-landscape-1024x768', width: 1024, height: 768, requireNoScroll: true },
  { name: 'tablet-portrait-820x1180', width: 820, height: 1180, requireNoScroll: true },
  { name: 'mobile-390x844', width: 390, height: 844, requireNoScroll: false },
] as const;

async function startYachtSolo(page: Page) {
  await page.goto('/');
  await completeOfflineOnboarding(page);
  await page.getByRole('tab', { name: 'Dice Games' }).click();
  await page
    .getByRole('region', { name: 'Dice Games' })
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: 'Yacht Dice' }) })
    .getByRole('button', { name: /Solo \/ vs\. CPU/i })
    .click();

  const discardBtn = page.getByRole('button', { name: /Discard/i });
  if (await discardBtn.isVisible().catch(() => false)) {
    await discardBtn.click();
  }
  await page.getByRole('button', { name: /Start Game/i }).click();
  await expect(page.getByRole('region', { name: 'Yacht Dice table' })).toBeVisible({
    timeout: 15_000,
  });
}

test.describe('Yacht Dice scorecard visibility & zero-shift regression', () => {
  for (const vp of VIEWPORTS) {
    test(`keeps Chance row unclipped with zero layout shift on ${vp.name}`, async ({ page }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.addInitScript(() => {
        (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ =
          true;
      });
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await startYachtSolo(page);

      const scorecard = page.getByTestId('yacht-scorecard');
      const scrollContainer = page.getByTestId('yacht-scorecard-scroll');
      const chanceRow = page.locator('[data-category="chance"]');
      const chanceBtn = page.getByTestId('yacht-cat-chance');
      const rollBtn = page.getByTestId('yacht-roll-btn');

      // 0px outer tabletop scroll overflow on every viewport.
      const assertOuterZeroScroll = async (stage: string) => {
        const dims = await page.evaluate(() => ({
          scrollHeight: document.documentElement.scrollHeight,
          innerHeight: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(dims.scrollHeight, `${vp.name} ${stage} outer v-overflow`).toBeLessThanOrEqual(
          dims.innerHeight + 1,
        );
        expect(dims.scrollWidth, `${vp.name} ${stage} outer h-overflow`).toBeLessThanOrEqual(
          dims.innerWidth + 1,
        );
      };

      await assertOuterZeroScroll('idle');
      const idleBox = await scorecard.boundingBox();
      expect(idleBox).not.toBeNull();
      const idleTop = idleBox!.y;

      // Roll dice and assert zero vertical shift of scorecard top edge.
      await expect(rollBtn).toBeEnabled({ timeout: 10_000 });
      await rollBtn.click();
      await expect(chanceBtn).toBeEnabled({ timeout: 8_000 });

      const afterRollBox = await scorecard.boundingBox();
      expect(
        Math.abs((afterRollBox?.y ?? 0) - idleTop),
        `${vp.name} shift after roll`,
      ).toBeLessThanOrEqual(1);

      // Trigger banter visibility shift check if banter is active.
      const banter = page.getByTestId('yacht-banter');
      if (await banter.isVisible().catch(() => false)) {
        const bBox = await banter.boundingBox();
        const duringBanterBox = await scorecard.boundingBox();
        expect(
          Math.abs((duringBanterBox?.y ?? 0) - idleTop),
          `${vp.name} shift during banter`,
        ).toBeLessThanOrEqual(1);
        if (bBox) {
          expect(bBox.x).toBeGreaterThanOrEqual(-1);
          expect(bBox.x + bBox.width).toBeLessThanOrEqual(vp.width + 1);
        }
      }

      // Trigger a 0-point scratch confirmation state (try up to 3 rolls if needed).
      let triggeredScratch = false;
      for (let attempt = 0; attempt < 3 && !triggeredScratch; attempt++) {
        const zeroBtn = scorecard.locator('button.hs-yd-cell-zero').first();
        if (await zeroBtn.isVisible().catch(() => false)) {
          await zeroBtn.scrollIntoViewIfNeeded();
          await zeroBtn.click();
          await expect(page.getByTestId('yacht-scratch-prompt')).toBeVisible();
          await expect(zeroBtn).toHaveText('0?');
          triggeredScratch = true;
          break;
        }
        if (await rollBtn.isEnabled().catch(() => false)) {
          await rollBtn.click();
        }
      }
      if (triggeredScratch) {
        const duringScratchBox = await scorecard.boundingBox();
        expect(
          Math.abs((duringScratchBox?.y ?? 0) - idleTop),
          `${vp.name} shift during scratch confirm`,
        ).toBeLessThanOrEqual(1);
        await page.getByRole('button', { name: 'Cancel' }).click();
        await expect(page.getByTestId('yacht-scratch-prompt')).toHaveCount(0);
      }

      if (vp.requireNoScroll) {
        // Desktop & tablets: Chance must be completely visible WITHOUT scrolling.
        await scrollContainer.evaluate((el) => {
          el.scrollTop = 0;
        });
        const containerBox = await scrollContainer.boundingBox();
        const chanceBox = await chanceRow.boundingBox();
        expect(containerBox && chanceBox).toBeTruthy();
        expect(
          chanceBox!.y,
          `${vp.name} Chance top inside scroll container`,
        ).toBeGreaterThanOrEqual(containerBox!.y - 1);
        expect(
          chanceBox!.y + chanceBox!.height,
          `${vp.name} Chance bottom inside scroll container`,
        ).toBeLessThanOrEqual(containerBox!.y + containerBox!.height + 1);
        expect(
          chanceBox!.y + chanceBox!.height,
          `${vp.name} Chance bottom inside viewport`,
        ).toBeLessThanOrEqual(vp.height + 1);
      } else {
        // Mobile: scroll container scrolls smoothly down to Chance and Grand Total; cue clears at bottom.
        const overflows = await scrollContainer.evaluate(
          (el) => el.scrollHeight > el.clientHeight + 4,
        );
        if (overflows) {
          await expect(page.getByTestId('yacht-scroll-cue')).toBeVisible();
          await scrollContainer.evaluate((el) => {
            el.scrollTop = el.scrollHeight;
          });
          await expect(page.getByTestId('yacht-scroll-cue')).toHaveCount(0);
        }
        await chanceBtn.scrollIntoViewIfNeeded();
        const chanceBox = await chanceRow.boundingBox();
        expect(chanceBox).not.toBeNull();
        expect(chanceBox!.y + chanceBox!.height).toBeLessThanOrEqual(vp.height + 1);
        const grandBox = await page.locator('.hs-yd-grand-band').boundingBox();
        expect(grandBox).not.toBeNull();
        expect(grandBox!.y + grandBox!.height).toBeLessThanOrEqual(vp.height + 1);
      }

      // Click Chance to verify score commits cleanly.
      await chanceBtn.click();
      await expect(page.getByTestId('yacht-total-0')).not.toHaveText('0');
      await expect(chanceBtn).toHaveCount(0);

      await assertOuterZeroScroll('after-score');
      await expectNoSevereAxeViolations(page, `yacht-visibility-${vp.name}`);
      expect(pageErrors).toEqual([]);
    });
  }
});
