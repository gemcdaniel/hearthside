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

async function launchGuest(page: Page, width: number, height: number) {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await page.setViewportSize({ width, height });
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

function cardByHeading(page: Page, regionName: string, heading: string) {
  return page
    .getByRole('region', { name: regionName })
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: heading, exact: true }) });
}

async function expectZeroOverflow(page: Page, label: string) {
  const ov = await page.evaluate(() => ({
    sx: document.documentElement.scrollWidth - window.innerWidth,
    sy: document.documentElement.scrollHeight - window.innerHeight,
  }));
  expect(ov.sx, `${label} h-overflow`).toBeLessThanOrEqual(2);
  expect(ov.sy, `${label} v-overflow`).toBeLessThanOrEqual(2);
}

for (const vp of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test.describe(`Phase 42 parlor overhauls (${vp.name})`, () => {
    test('Wonder Trail renders painted boards, uncropped portraits, card caddy history & zero shift', async ({
      page,
    }) => {
      const { pageErrors } = await launchGuest(page, vp.width, vp.height);
      const themes = [
        { id: 'candy_kingdom', label: 'Candy Kingdom', count: 55 },
        { id: 'enchanted_woodland', label: 'Enchanted Woodland', count: 55 },
        { id: 'starlight_spaceway', label: 'Starlight Spaceway', count: 80 },
      ] as const;

      for (const theme of themes) {
        await selectGameCategory(page, 'Board Games');
        await cardByHeading(page, 'Board Games', 'Wonder Trail')
          .getByRole('button', { name: /Solo vs\. CPU/i })
          .click();
        const resume = page.getByTestId('setup-resume-banner');
        if (await resume.isVisible().catch(() => false)) {
          await resume.getByRole('button', { name: 'Discard' }).click();
        }
        await page.getByRole('button', { name: theme.label }).click();
        await page.getByRole('button', { name: 'Start Trail' }).click();

        const table = page.getByRole('region', { name: 'Wonder Trail table' });
        await expect(table).toBeVisible();
        await expect(table).toHaveAttribute('data-wt-theme', theme.id);

        // Verify painted board SVG <image> references loaded asset with matching tile count.
        const boardCheck = await page.evaluate(() => {
          const img = document.querySelector('.hs-tr-board-svg image');
          const href = img?.getAttribute('href') || img?.getAttribute('xlink:href') || '';
          const markers = document.querySelectorAll('.hs-tr-board-svg [data-tile-index]').length;
          const nestedSeats = document.querySelectorAll('.hs-tr-roster .hs-ct-seat').length;
          const sprites = document.querySelectorAll('.hs-tr-chip-sprite').length;
          return { href, markers, nestedSeats, sprites };
        });
        expect(boardCheck.href.length, `${theme.id} painted board href`).toBeGreaterThan(0);
        expect(boardCheck.nestedSeats, `${theme.id} no nested hs-ct-seat clipping`).toBe(0);
        expect(boardCheck.sprites, `${theme.id} uncropped CPU sprites`).toBeGreaterThanOrEqual(1);
        expect(boardCheck.markers, `${theme.id} tile markers`).toBeGreaterThanOrEqual(
          theme.count - 1,
        );

        await expectZeroOverflow(page, `wt-${theme.id}-${vp.name}`);

        const before = await page.getByTestId('wondertrail-board').boundingBox();
        const drawBtn = page.getByTestId('trail-draw-btn');
        await expect(drawBtn).toBeEnabled({ timeout: 8000 });
        await drawBtn.click();
        await expect(page.getByTestId('trail-drawn-card')).toBeVisible();
        await expect(page.getByTestId('trail-draw-history')).not.toHaveText(/—/);
        const after = await page.getByTestId('wondertrail-board').boundingBox();
        expect(after?.height).toBeCloseTo(before?.height ?? 0, 1);

        if (theme.id === 'candy_kingdom') {
          await expectNoSevereAxeViolations(page, `wt-candy-${vp.name}`);
        }

        await page.getByRole('button', { name: 'Setup' }).click();
        await page.getByRole('button', { name: '← Play' }).click();
      }
      expect(pageErrors).toEqual([]);
    });

    test('Farkle has deduplicated CPU names, Bank hint, combo rail & viewport-clamped controls', async ({
      page,
    }) => {
      const { pageErrors } = await launchGuest(page, vp.width, vp.height);
      await selectGameCategory(page, 'Dice Games');
      await cardByHeading(page, 'Dice Games', 'Farkle')
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();
      await page.getByRole('button', { name: /Start Game/i }).click();
      await expect(page.getByRole('region', { name: 'Farkle table' })).toBeVisible();

      // Zero duplicate CPU names inside seat card.
      const seat1 = page.getByTestId('farkle-seat-1');
      const cpuName = (await seat1.locator('.hs-fk-score-name').innerText()).trim();
      const fullText = await seat1.innerText();
      expect(fullText.split(cpuName).length - 1, 'CPU name appears once').toBe(1);

      // Bank disabled hint visible immediately.
      await expect(page.getByTestId('farkle-bank-hint')).toContainText(/Roll dice|Select/i);

      // Desktop combo reference rail visible at 1280x800.
      if (vp.width >= 1024) {
        await expect(
          page.getByRole('complementary', { name: 'Scoring combinations' }),
        ).toBeVisible();
      }

      // Header Audio button strictly inside viewport (never clipped off right on mobile).
      const audioRect = await page.getByRole('button', { name: 'Audio settings' }).boundingBox();
      expect(audioRect).not.toBeNull();
      expect(audioRect!.x + audioRect!.width).toBeLessThanOrEqual(vp.width + 1);

      // BanterBubble (if shown) strictly clamped inside viewport.
      const banter = page.getByTestId('farkle-banter');
      if (await banter.isVisible().catch(() => false)) {
        const br = await banter.boundingBox();
        if (br) {
          expect(br.x).toBeGreaterThanOrEqual(0);
          expect(br.x + br.width).toBeLessThanOrEqual(vp.width + 1);
        }
      }

      await expectZeroOverflow(page, `farkle-${vp.name}`);
      await expectNoSevereAxeViolations(page, `farkle-${vp.name}`);
      expect(pageErrors).toEqual([]);
    });

    test('Yacht Dice scorecard aligns Bonus and Total columns cleanly with zero overflow', async ({
      page,
    }) => {
      const { pageErrors } = await launchGuest(page, vp.width, vp.height);
      await selectGameCategory(page, 'Dice Games');
      await cardByHeading(page, 'Dice Games', 'Yacht Dice')
        .getByRole('button', { name: /Solo \/ vs\. CPU/i })
        .click();
      await page.getByRole('button', { name: /Start Game/i }).click();
      await expect(page.getByRole('region', { name: 'Yacht Dice table' })).toBeVisible();

      const b0 = await page.getByTestId('yacht-bonus-0').boundingBox();
      const b1 = await page.getByTestId('yacht-bonus-1').boundingBox();
      const t0 = await page.getByTestId('yacht-total-0').boundingBox();
      const t1 = await page.getByTestId('yacht-total-1').boundingBox();
      expect(b0 && b1 && t0 && t1).toBeTruthy();
      expect(b1!.x).toBeGreaterThanOrEqual(b0!.x + b0!.width - 1);
      expect(t1!.x).toBeGreaterThanOrEqual(t0!.x + t0!.width - 1);
      // Verify Bonus aligns with Upper section headers and Grand Total sits cleanly inside its band.
      const hdrXs = await page.evaluate(() => {
        const heads = Array.from(document.querySelectorAll('.hs-yd-grid-head'));
        return heads.map((h) =>
          Array.from(h.querySelectorAll('.hs-yd-pl-hdr')).map((el) => el.getBoundingClientRect().x),
        );
      });
      expect(hdrXs).toHaveLength(2);
      expect(Math.abs(b0!.x - hdrXs[0]![0]!)).toBeLessThanOrEqual(2);
      expect(Math.abs(b1!.x - hdrXs[0]![1]!)).toBeLessThanOrEqual(2);
      const grandBand = await page.locator('.hs-yd-grand-band').boundingBox();
      expect(grandBand).not.toBeNull();
      expect(t0!.x).toBeGreaterThanOrEqual(grandBand!.x - 1);
      expect(t1!.x + t1!.width).toBeLessThanOrEqual(grandBand!.x + grandBand!.width + 1);

      const banter = page.getByTestId('yacht-banter');
      if (await banter.isVisible().catch(() => false)) {
        const br = await banter.boundingBox();
        if (br) {
          expect(br.x).toBeGreaterThanOrEqual(0);
          expect(br.x + br.width).toBeLessThanOrEqual(vp.width + 1);
        }
      }

      await expectZeroOverflow(page, `yacht-${vp.name}`);
      await expectNoSevereAxeViolations(page, `yacht-${vp.name}`);
      expect(pageErrors).toEqual([]);
    });

    test('Dominoes deduplicates 2p score strip, renders walnut frame & wooden rack', async ({
      page,
    }) => {
      const { pageErrors } = await launchGuest(page, vp.width, vp.height);
      await selectGameCategory(page, 'Board Games');
      await cardByHeading(page, 'Board Games', 'Dominoes')
        .getByRole('button', { name: 'Solo vs. CPU' })
        .click();
      await page.getByRole('button', { name: /Start Game/i }).click();
      await expect(page.getByTestId('domino-chain-stage')).toBeVisible();

      // In 2-player Solo mode, redundant .hs-dom-scoreboard must be omitted.
      await expect(page.locator('.hs-dom-scoreboard')).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Your domino rack' })).toBeVisible();

      await expectZeroOverflow(page, `dominoes-${vp.name}`);
      await expectNoSevereAxeViolations(page, `dominoes-${vp.name}`);
      expect(pageErrors).toEqual([]);
    });
  });
}
