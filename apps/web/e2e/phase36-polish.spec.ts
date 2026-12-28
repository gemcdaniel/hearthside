import { expect, test, type Page } from '@playwright/test';
import { completeOfflineOnboarding, expectNoSevereAxeViolations } from './helpers/shell';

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

async function attachCsp(page: Page) {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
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
  return { pageErrors };
}

function expectSameBox(
  before: { x: number; y: number; width: number; height: number } | null,
  after: { x: number; y: number; width: number; height: number } | null,
  label: string,
) {
  expect(before, `${label} before box`).not.toBeNull();
  expect(after, `${label} after box`).not.toBeNull();
  expect(Math.abs(after!.x - before!.x), `${label} x-shift`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(after!.y - before!.y), `${label} y-shift`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(after!.width - before!.width), `${label} w-shift`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(after!.height - before!.height), `${label} h-shift`).toBeLessThanOrEqual(0.5);
}

test.describe('Phase 36 Visual Overhaul, Chess CPU Fix & Zero-Shift Layout', () => {
  test('Chess CPU reliably responds after e2→e4 at normal pacing (without FAST_BOTS) and board stays locked', async ({
    page,
  }) => {
    const { pageErrors } = await attachCsp(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);
    await page.getByRole('tab', { name: 'Board Games' }).click();
    await page
      .getByRole('region', { name: 'Board Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Chess' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();

    const startBtn = page.getByRole('button', { name: /Start Game/i });
    const table = page.getByRole('region', { name: 'Chess table' });
    await expect(startBtn.or(table)).toBeVisible();
    if (await startBtn.isVisible()) {
      await startBtn.click();
    }
    const board = page.getByTestId('chess-board');
    await expect(board).toBeVisible();
    const beforeBox = await board.boundingBox();

    // Opening move e2 -> e4
    await board.locator('[data-square="e2"]').click();
    const e4 = board.locator('[data-square="e4"]');
    await expect(e4).toHaveAttribute('data-legal-dest', 'true');
    await e4.click();
    await expect(e4).toHaveAttribute('aria-label', /White Pawn/i);

    // Wait for CPU Black response (must happen promptly at normal pacing without FAST_BOTS)
    await expect
      .poll(
        async () =>
          board.evaluate((el) => {
            const rank7 = ['a7', 'b7', 'c7', 'd7', 'e7', 'f7', 'g7', 'h7'];
            const rank8 = ['b8', 'g8'];
            return [...rank7, ...rank8].some((sq) => {
              const label =
                el.querySelector(`[data-square="${sq}"]`)?.getAttribute('aria-label') ?? '';
              return label.includes('empty');
            });
          }),
        { timeout: 5000, message: 'Expected CPU to make a legal Black opening move' },
      )
      .toBe(true);

    await expect(table.getByText('Your Move', { exact: true })).toBeVisible();

    const afterBox = await board.boundingBox();
    expectSameBox(beforeBox, afterBox, 'Chess board');
    await expectNoSevereAxeViolations(page, 'Chess Phase 36 1280x800');
    expect(pageErrors).toEqual([]);
  });

  test('Solitaire full-bleed card table keeps all 7 initial tableau columns unclipped inside viewport with 0px shift', async ({
    page,
  }) => {
    const { pageErrors } = await attachCsp(page);
    for (const vp of [
      { width: 390, height: 844 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      await completeOfflineOnboarding(page);
      await page
        .getByRole('region', { name: 'Card Games' })
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Klondike Solitaire' }) })
        .getByRole('button', { name: /Free Play/i })
        .click();

      const setup = page.getByTestId('solitaire-setup');
      const table = page.getByTestId('solitaire-table');
      await expect(setup.or(table)).toBeVisible();
      if (await setup.isVisible()) {
        await page.getByRole('button', { name: /(Deal|Resume) Free Play/i }).click();
      }
      await expect(table).toBeVisible();
      await page.waitForTimeout(120);

      // Assert full-bleed felt fills the game host cleanly with zero clipping or empty band below
      const hostBox = await page.locator('.hs-game-host').boundingBox();
      const feltBox = await page.locator('.hs-sol-felt').boundingBox();
      expect(hostBox).not.toBeNull();
      expect(feltBox).not.toBeNull();
      expect(
        Math.abs(feltBox!.y + feltBox!.height - (hostBox!.y + hostBox!.height)),
      ).toBeLessThanOrEqual(2);
      expect(feltBox!.width).toBeGreaterThanOrEqual(hostBox!.width - 2);

      // Assert every initial tableau column's bottom card is completely inside viewport
      const bottomCheck = await page.evaluate(() => {
        const vh = window.innerHeight;
        const results: { col: number; bottom: number; vh: number }[] = [];
        for (let c = 0; c < 7; c++) {
          const items = document.querySelectorAll(
            `[data-testid="solitaire-col-${c}"] .hs-sol-col-item`,
          );
          const last = items[items.length - 1];
          if (last) {
            results.push({ col: c, bottom: last.getBoundingClientRect().bottom, vh });
          }
        }
        return {
          results,
          scrollH: document.documentElement.scrollHeight,
          innerH: window.innerHeight,
        };
      });
      expect(bottomCheck.scrollH).toBeLessThanOrEqual(bottomCheck.innerH);
      for (const item of bottomCheck.results) {
        expect(
          item.bottom,
          `Solitaire ${vp.width}x${vp.height} col ${item.col} bottom`,
        ).toBeLessThanOrEqual(item.vh);
      }

      // Draw from stock -> verify zero shift on stock & tableau
      const beforeStock = await page.getByTestId('solitaire-stock').boundingBox();
      const beforeTab = await page.getByTestId('solitaire-tableau').boundingBox();
      await page.getByTestId('solitaire-stock').click();
      await page.waitForTimeout(100);
      expectSameBox(
        beforeStock,
        await page.getByTestId('solitaire-stock').boundingBox(),
        'Solitaire stock',
      );
      expectSameBox(
        beforeTab,
        await page.getByTestId('solitaire-tableau').boundingBox(),
        'Solitaire tableau',
      );
      await expectNoSevereAxeViolations(page, `Solitaire Phase 36 ${vp.width}x${vp.height}`);
    }
    expect(pageErrors).toEqual([]);
  });

  test('Mancala glass-gem board and Backgammon brass-hinged case stay locked with 0px shift on actions', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);
    await page.getByRole('tab', { name: 'Board Games' }).click();

    // Mancala
    await page
      .getByRole('region', { name: 'Board Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Mancala' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    const mcStart = page.getByRole('button', { name: /Start Game/i });
    const mcBoard = page.getByTestId('mancala-board');
    await expect(mcStart.or(mcBoard)).toBeVisible();
    if (await mcStart.isVisible()) await mcStart.click();
    await expect(mcBoard).toBeVisible();
    const mcBefore = await mcBoard.boundingBox();
    const legalPit = page.locator('[data-testid="mancala-board"] [data-legal="true"]').first();
    if (await legalPit.isVisible()) {
      await legalPit.click();
      await page.waitForTimeout(150);
    }
    expectSameBox(mcBefore, await mcBoard.boundingBox(), 'Mancala board');
    await expectNoSevereAxeViolations(page, 'Mancala Phase 36 1280x800');

    // Backgammon
    await page.getByRole('button', { name: 'Exit' }).click();
    await page.getByRole('tab', { name: 'Board Games' }).click();
    await page
      .getByRole('region', { name: 'Board Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Backgammon' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    const bgStart = page.getByRole('button', { name: /Start Game/i });
    const bgBoard = page.getByTestId('backgammon-board');
    await expect(bgStart.or(bgBoard)).toBeVisible();
    if (await bgStart.isVisible()) await bgStart.click();
    await expect(bgBoard).toBeVisible();
    const bgBefore = await bgBoard.boundingBox();
    const rollBtn = page.getByRole('button', { name: 'Roll Dice' });
    if (await rollBtn.isVisible().catch(() => false)) {
      await rollBtn.click();
      await page.waitForTimeout(150);
    }
    expectSameBox(bgBefore, await bgBoard.boundingBox(), 'Backgammon board');
    await expectNoSevereAxeViolations(page, 'Backgammon Phase 36 1280x800');
  });
});
