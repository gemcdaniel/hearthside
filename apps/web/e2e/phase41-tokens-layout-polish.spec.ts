import { expect, test, type Page } from '@playwright/test';
import { completeOfflineOnboarding, selectGameCategory } from './helpers/shell';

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
}

function parseRgb(raw: string): [number, number, number] | null {
  const m = raw.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function cardByHeading(page: Page, regionName: string, heading: string) {
  return page
    .getByRole('region', { name: regionName })
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: heading, exact: true }) });
}

test.describe('Phase 41 design system tokens, CSS isolation & shell layout polish', () => {
  test('Semantic & Connect Four tokens resolve cleanly in Light and Dark modes', async ({
    page,
  }) => {
    await launchGuest(page, 1280, 800);

    for (const mode of ['light', 'dark'] as const) {
      await page.evaluate((m) => {
        document.documentElement.setAttribute('data-mode', m);
      }, mode);

      const resolved = await page.evaluate(() => {
        const probe = (token: string) => {
          const el = document.createElement('span');
          el.style.color = `var(${token})`;
          document.body.appendChild(el);
          const color = getComputedStyle(el).color;
          el.remove();
          return color;
        };
        const raw = getComputedStyle(document.documentElement);
        return {
          text: probe('--hs-text'),
          warning: probe('--hs-warning'),
          danger: probe('--hs-danger'),
          success: probe('--hs-success'),
          goldDisc: probe('--hs-c4-disc-gold'),
          redDisc: probe('--hs-c4-disc-red'),
          rawGold: raw.getPropertyValue('--hs-c4-disc-gold').trim(),
        };
      });

      expect(resolved.rawGold.length, `mode ${mode} raw --hs-c4-disc-gold`).toBeGreaterThan(0);
      expect(resolved.warning, `mode ${mode} warning != text`).not.toBe(resolved.text);
      expect(resolved.danger, `mode ${mode} danger != text`).not.toBe(resolved.text);
      expect(resolved.success, `mode ${mode} success != text`).not.toBe(resolved.text);
      expect(resolved.goldDisc, `mode ${mode} gold != text`).not.toBe(resolved.text);

      const goldRgb = parseRgb(resolved.goldDisc);
      expect(goldRgb, `gold RGB parsed in ${mode}`).not.toBeNull();
      // Gold must have high red & green and substantially lower blue (not charcoal/black).
      expect(goldRgb![0]).toBeGreaterThan(180);
      expect(goldRgb![1]).toBeGreaterThan(140);
      expect(goldRgb![2]).toBeLessThan(120);
    }

    // Verify live Connect Four Gold disc renders golden (not black/charcoal).
    await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
    await selectGameCategory(page, 'Board Games');
    await cardByHeading(page, 'Board Games', 'Connect Four')
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await page.getByRole('button', { name: /Start Game/i }).click();
    await expect(page.getByTestId('connectfour-board')).toBeVisible();
    // Ensure a Gold disc is on the board (human drop triggers fast CPU response if human goes first).
    const goldDisc = page.locator('.hs-c4-disc-gold').first();
    if (!(await goldDisc.isVisible({ timeout: 500 }).catch(() => false))) {
      await page
        .locator('[data-testid="connectfour-board"] button:not([disabled])')
        .first()
        .click();
    }
    await expect(goldDisc).toBeVisible({ timeout: 8000 });

    const goldSwatchBg = await goldDisc.evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(goldSwatchBg).toContain('radial-gradient');
    expect(goldSwatchBg).not.toContain('rgb(36, 33, 30)');
  });

  test('Chess, Checkers, Connect Four & Reversi fit cleanly inside 1280x800 with compact opponent bar', async ({
    page,
  }) => {
    await launchGuest(page, 1280, 800);
    const games = [
      { name: 'Chess', boardTestId: 'chess-board' },
      { name: 'Checkers', boardTestId: 'checkers-board' },
      { name: 'Connect Four', boardTestId: 'connectfour-board' },
      { name: 'Reversi', boardTestId: 'reversi-board' },
    ] as const;

    for (const game of games) {
      await selectGameCategory(page, 'Board Games');
      await cardByHeading(page, 'Board Games', game.name)
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();
      await page.getByRole('button', { name: /Start Game/i }).click();

      const board = page.getByTestId(game.boardTestId);
      await expect(board).toBeVisible();

      const metrics = await page.evaluate((tid) => {
        const b = document.querySelector(`[data-testid="${tid}"]`) as HTMLElement;
        const stage = document.querySelector('.hs-bt-stage') as HTMLElement;
        const bar = document.querySelector('.hs-bt-opponent-bar') as HTMLElement;
        const buttons = b.querySelectorAll('button');
        const first = buttons[0]?.getBoundingClientRect();
        const last = buttons[buttons.length - 1]?.getBoundingClientRect();
        return {
          boardRect: b.getBoundingClientRect(),
          stageRect: stage.getBoundingClientRect(),
          barHeight: bar.getBoundingClientRect().height,
          nestedSeatCount: bar.querySelectorAll('.hs-ct-seat').length,
          firstTop: first?.top ?? 0,
          lastBottom: last?.bottom ?? 0,
          vpH: window.innerHeight,
        };
      }, game.boardTestId);

      expect(metrics.barHeight, `${game.name} opponent bar height`).toBeLessThanOrEqual(64);
      expect(metrics.nestedSeatCount, `${game.name} no nested hs-ct-seat`).toBe(0);
      expect(metrics.boardRect.top, `${game.name} board top`).toBeGreaterThanOrEqual(0);
      expect(metrics.boardRect.bottom, `${game.name} board bottom`).toBeLessThanOrEqual(800);
      expect(metrics.firstTop, `${game.name} first row inside stage`).toBeGreaterThanOrEqual(
        metrics.stageRect.top - 1,
      );
      expect(metrics.lastBottom, `${game.name} last row inside stage`).toBeLessThanOrEqual(
        metrics.stageRect.bottom + 1,
      );

      await page.getByRole('button', { name: 'Exit' }).click();
    }
  });

  test('Word Tiles is cleanly centered at 1280x800 with zero hs-wt-* collision', async ({
    page,
  }) => {
    await launchGuest(page, 1280, 800);
    await selectGameCategory(page, 'Word & Letter');
    await page
      .locator('.hs-boutique-game-card', { hasText: 'Word Tiles' })
      .getByRole('button', { name: '5-Letter', exact: true })
      .click();

    await expect(page.getByText(/Guess 1 of 6/i)).toBeVisible({ timeout: 8000 });

    const layout = await page.evaluate(() => {
      const root = document.querySelector('.hs-wt-root') as HTMLElement;
      const stage = document.querySelector('.hs-wt-stage') as HTMLElement;
      const wrap = document.querySelector('.hs-wt-board-wrap') as HTMLElement;
      const grid = document.querySelector('.hs-wt-grid') as HTMLElement;
      const status = document.querySelector('.hs-wt-status-rail') as HTMLElement;
      const rootRect = root.getBoundingClientRect();
      const gridRect = grid.getBoundingClientRect();
      const statusRect = status.getBoundingClientRect();
      return {
        stageFlexDir: getComputedStyle(stage).flexDirection,
        wrapBorderWidth: getComputedStyle(wrap).borderTopWidth,
        gridCenterOffset: Math.abs(
          gridRect.left + gridRect.width / 2 - (rootRect.left + rootRect.width / 2),
        ),
        gridWidth: gridRect.width,
        statusTop: statusRect.top,
        gridBottom: gridRect.bottom,
      };
    });

    expect(layout.stageFlexDir).toBe('column');
    expect(layout.wrapBorderWidth).toBe('0px');
    expect(layout.gridWidth).toBeGreaterThan(220);
    expect(layout.gridCenterOffset).toBeLessThanOrEqual(8);
    expect(layout.statusTop).toBeGreaterThanOrEqual(layout.gridBottom - 2);
  });

  test('Setup screens fit within 1280x800 without vertical clipping and show 1-row 9-cast strip', async ({
    page,
  }) => {
    await launchGuest(page, 1280, 800);

    const setups = [
      {
        category: 'Dice Games',
        heading: 'Farkle',
        launchBtn: /Solo vs\. CPU/i,
        cta: 'Start Game',
      },
      {
        category: 'Board Games',
        heading: 'Wonder Trail',
        launchBtn: /Solo vs\. CPU/i,
        cta: 'Start Trail',
      },
      {
        category: 'Board Games',
        heading: 'Dominoes',
        launchBtn: /Solo vs\. CPU/i,
        cta: 'Start Game',
      },
      {
        category: 'Card Games',
        heading: 'Crazy Eights',
        launchBtn: /Solo vs\. CPU/i,
        cta: 'Deal Cards',
      },
      {
        category: 'Card Games',
        heading: 'Cribbage',
        launchBtn: /Solo vs\. CPU/i,
        cta: 'Deal Cards',
      },
      {
        category: 'Card Games',
        heading: 'Euchre',
        launchBtn: /Solo vs\. CPU/i,
        cta: 'Deal Cards',
      },
    ] as const;

    for (const s of setups) {
      await selectGameCategory(page, s.category);
      await cardByHeading(page, s.category, s.heading)
        .getByRole('button', { name: s.launchBtn })
        .click();

      const ctaBtn = page.getByRole('button', { name: s.cta, exact: true });
      await expect(ctaBtn).toBeVisible();

      const check = await page.evaluate((ctaLabel) => {
        const docScroll = document.documentElement.scrollHeight;
        const docClient = document.documentElement.clientHeight;
        const castItems = Array.from(document.querySelectorAll('.hs-ct-cast-option'));
        const rowTops = new Set(castItems.map((el) => Math.round(el.getBoundingClientRect().top)));
        const btn = Array.from(document.querySelectorAll('button')).find(
          (b) => b.textContent?.trim() === ctaLabel,
        );
        const btnRect = btn?.getBoundingClientRect();
        const scroller = btn?.closest(
          '.hs-bt-setup-screen, .hs-ce-screen, .hs-cr-screen, .hs-eu-screen',
        ) as HTMLElement | null;
        return {
          docScroll,
          docClient,
          scrollerScroll: scroller?.scrollHeight ?? 0,
          scrollerClient: scroller?.clientHeight ?? 0,
          castCount: castItems.length,
          castRows: rowTops.size,
          ctaBottom: btnRect?.bottom ?? 9999,
        };
      }, s.cta);

      expect(check.castCount, `${s.heading} cast count`).toBe(9);
      expect(check.castRows, `${s.heading} cast grid single row`).toBe(1);
      expect(check.ctaBottom, `${s.heading} CTA bottom <= 800`).toBeLessThanOrEqual(800);
      expect(check.docScroll, `${s.heading} doc no v-overflow`).toBeLessThanOrEqual(
        check.docClient + 2,
      );
      if (check.scrollerClient > 0) {
        expect(
          check.scrollerScroll,
          `${s.heading} setup scroller no v-overflow`,
        ).toBeLessThanOrEqual(check.scrollerClient + 2);
      }

      await page.getByRole('button', { name: /Hearthside home/i }).click();
    }
  });

  test('Mobile 390x844 has zero horizontal overflow on boards and Word Tiles', async ({ page }) => {
    await launchGuest(page, 390, 844);

    for (const game of [
      { name: 'Chess', boardTestId: 'chess-board' },
      { name: 'Checkers', boardTestId: 'checkers-board' },
      { name: 'Connect Four', boardTestId: 'connectfour-board' },
      { name: 'Reversi', boardTestId: 'reversi-board' },
    ] as const) {
      await selectGameCategory(page, 'Board Games');
      await cardByHeading(page, 'Board Games', game.name)
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();
      await page.getByRole('button', { name: /Start Game/i }).click();
      await expect(page.getByTestId(game.boardTestId)).toBeVisible();

      const overflow = await page.evaluate(() => ({
        sx: document.documentElement.scrollWidth - window.innerWidth,
        sy: document.documentElement.scrollHeight - window.innerHeight,
      }));
      expect(overflow.sx, `${game.name} mobile h-overflow`).toBeLessThanOrEqual(2);
      expect(overflow.sy, `${game.name} mobile v-overflow`).toBeLessThanOrEqual(2);
      await page.getByRole('button', { name: 'Exit' }).click();
    }

    await selectGameCategory(page, 'Word & Letter');
    await page
      .locator('.hs-boutique-game-card', { hasText: 'Word Tiles' })
      .getByRole('button', { name: '5-Letter', exact: true })
      .click();
    await expect(page.getByText(/Guess 1 of 6/i)).toBeVisible({ timeout: 8000 });
    const wtOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(wtOverflow, 'Word Tiles mobile h-overflow').toBeLessThanOrEqual(2);
  });
});
