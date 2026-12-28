import { expect, test } from '@playwright/test';
import { completeOfflineOnboarding } from './helpers/shell';

test.describe('Phase 31 v3.1.0 Polish & Final Integration', () => {
  test('Banter bubbles stay clamped inside viewport on mobile (390x844 & 375x667) without clipping', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });

    for (const vp of [
      { width: 390, height: 844 },
      { width: 375, height: 667 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      await completeOfflineOnboarding(page);

      // Launch 4-player Hearts to exercise West/North/East compass seats & banter overlay
      await page
        .getByRole('region', { name: 'Card Games' })
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Hearts' }) })
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();
      const dealBtn = page.getByRole('button', { name: /Deal Cards|Start Game/i });
      const heartsTable = page.getByRole('region', { name: 'Hearts table' });
      await expect(dealBtn.or(heartsTable)).toBeVisible();
      if (await dealBtn.isVisible()) {
        await dealBtn.click();
      }
      await expect(heartsTable).toBeVisible();

      const bubble = page.locator('[data-testid="banter-overlay"] [role="status"][data-banter-id]');
      const visible = await bubble
        .first()
        .isVisible({ timeout: 2500 })
        .catch(() => false);
      if (visible) {
        const metrics = await bubble.first().evaluate((el) => {
          const r = el.getBoundingClientRect();
          const cs = window.getComputedStyle(el);
          return {
            left: r.left,
            right: r.right,
            width: r.width,
            pointerEvents: cs.pointerEvents,
          };
        });
        expect(metrics.left).toBeGreaterThanOrEqual(0);
        expect(metrics.right).toBeLessThanOrEqual(vp.width);
        expect(metrics.width).toBeLessThanOrEqual(260);
        expect(metrics.pointerEvents).toBe('none');
      }

      // Check Connect Four board game banter bar clamping
      await page.getByRole('button', { name: /Exit/i }).first().click();
      await page.getByRole('tab', { name: 'Board Games' }).click();
      await page
        .getByRole('region', { name: 'Board Games' })
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Connect Four' }) })
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();
      const c4StartBtn = page.getByRole('button', { name: /Start Game/i });
      const c4Table = page.getByRole('region', { name: 'Connect Four table' });
      await expect(c4StartBtn.or(c4Table)).toBeVisible();
      if (await c4StartBtn.isVisible()) {
        await c4StartBtn.click();
      }
      await expect(c4Table).toBeVisible();

      const boardBubble = page.locator(
        '[data-testid="banter-overlay"] [role="status"][data-banter-id]',
      );
      if (
        await boardBubble
          .first()
          .isVisible({ timeout: 2500 })
          .catch(() => false)
      ) {
        const bMetrics = await boardBubble.first().evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, width: r.width };
        });
        expect(bMetrics.left).toBeGreaterThanOrEqual(0);
        expect(bMetrics.right).toBeLessThanOrEqual(vp.width);
        expect(bMetrics.width).toBeLessThanOrEqual(260);
      }
    }
  });

  test('Rummy 500 setup has no scrollbar on desktop (1280x800) and hover causes zero layout shift', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Rummy 500' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await expect(page.getByTestId('rummy500-setup')).toBeVisible();

    const setupScroll = await page.getByTestId('rummy500-setup').evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      docScrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(setupScroll.scrollHeight).toBeLessThanOrEqual(setupScroll.clientHeight);
    expect(setupScroll.docScrollHeight).toBeLessThanOrEqual(setupScroll.innerHeight);

    // Start Solo Rummy 500 and verify zero layout shift when hovering discard pile
    await page.getByRole('button', { name: 'Deal Cards' }).click();
    await expect(page.getByRole('region', { name: 'Rummy 500 table' })).toBeVisible();
    await expect(page.getByTestId('fanned-discard-pile')).toBeVisible();

    const stockBtn = page.getByRole('button', { name: /Draw from stock pile/i });
    const meldsZone = page.locator('.hs-ct-melds-zone');
    const handGroup = page.getByRole('group', { name: /Your hand/i });

    const before = {
      stock: await stockBtn.boundingBox(),
      melds: await meldsZone.boundingBox(),
      hand: await handGroup.boundingBox(),
    };

    const discardCard = page
      .locator('[data-testid="fanned-discard-pile"] .hs-ct-fanned-slot')
      .first();
    await discardCard.hover();
    await page.waitForTimeout(180);

    const after = {
      stock: await stockBtn.boundingBox(),
      melds: await meldsZone.boundingBox(),
      hand: await handGroup.boundingBox(),
    };

    expect(Math.abs((after.stock?.y ?? 0) - (before.stock?.y ?? 0))).toBeLessThanOrEqual(0.5);
    expect(Math.abs((after.melds?.y ?? 0) - (before.melds?.y ?? 0))).toBeLessThanOrEqual(0.5);
    expect(Math.abs((after.hand?.y ?? 0) - (before.hand?.y ?? 0))).toBeLessThanOrEqual(0.5);

    const clipCheck = await page.evaluate(() => {
      const track = document.querySelector('.hs-ct-fanned-track');
      const slot = document.querySelector('.hs-ct-fanned-slot');
      if (!track || !slot) return null;
      const tr = track.getBoundingClientRect();
      const sr = slot.getBoundingClientRect();
      return { trackTop: tr.top, slotTop: sr.top };
    });
    expect(clipCheck).not.toBeNull();
    expect(clipCheck?.slotTop ?? 0).toBeGreaterThanOrEqual((clipCheck?.trackTop ?? 0) - 1);
  });

  test('Cribbage heirloom pegboard renders milestones, Skunk markers, and fits 0px overflow', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });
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
        .filter({ has: page.getByRole('heading', { name: 'Cribbage' }) })
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();
      await page.getByRole('button', { name: 'Deal Cards' }).click();

      const board = page.getByTestId('cribbage-pegboard');
      await expect(board).toBeVisible();
      await expect(board).toContainText('S 91');
      await expect(board).toContainText('SS 61');

      const overflow = await page.evaluate(() => ({
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollHeight).toBeLessThanOrEqual(overflow.innerHeight);
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
    }
  });

  test('All v3.1 cover images load with frameless object-cover styling', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    for (const id of ['cribbage', 'rummy500']) {
      const img = page.locator(`[data-art-slot="${id}-cover"] img`);
      await expect(img).toBeVisible();
      const info = await img.evaluate((el) => ({
        naturalWidth: (el as HTMLImageElement).naturalWidth,
        objectFit: window.getComputedStyle(el).objectFit,
      }));
      expect(info.naturalWidth).toBeGreaterThan(0);
      expect(info.objectFit).toBe('cover');
    }

    await page.getByRole('tab', { name: 'Board Games' }).click();
    for (const id of ['connectfour', 'checkers', 'reversi']) {
      const img = page.locator(`[data-art-slot="${id}-cover"] img`);
      await expect(img).toBeVisible();
      const info = await img.evaluate((el) => ({
        naturalWidth: (el as HTMLImageElement).naturalWidth,
        objectFit: window.getComputedStyle(el).objectFit,
      }));
      expect(info.naturalWidth).toBeGreaterThan(0);
      expect(info.objectFit).toBe('cover');
    }
  });

  test('Reversi mobile score labels sit above the bar without clipping (375x667 & 390x844)', async ({
    page,
  }) => {
    for (const vp of [
      { width: 375, height: 667 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      await completeOfflineOnboarding(page);
      await page.getByRole('tab', { name: 'Board Games' }).click();
      await page
        .getByRole('region', { name: 'Board Games' })
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Reversi' }) })
        .getByRole('button', { name: /Solo vs\. CPU/i })
        .click();

      const startBtn = page.getByRole('button', { name: /Start Game/i });
      const table = page.getByRole('region', { name: 'Reversi table' });
      await expect(startBtn.or(table)).toBeVisible();
      if (await startBtn.isVisible()) {
        await startBtn.click();
      }
      await expect(table).toBeVisible();

      const metrics = await page.evaluate(() => {
        const labels = document.querySelectorAll('.hs-rv-meter-labels > span');
        const bar = document.querySelector('.hs-rv-bar');
        const stage = document.querySelector('.hs-bt-stage');
        if (labels.length !== 2 || !bar || !stage) return null;
        const barRect = bar.getBoundingClientRect();
        const stageRect = stage.getBoundingClientRect();
        return {
          dark: labels[0]!.getBoundingClientRect(),
          light: labels[1]!.getBoundingClientRect(),
          barTop: barRect.top,
          stageLeft: stageRect.left,
          stageRight: stageRect.right,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        };
      });

      expect(metrics).not.toBeNull();
      expect(metrics!.dark.bottom).toBeLessThanOrEqual(metrics!.barTop + 1);
      expect(metrics!.light.bottom).toBeLessThanOrEqual(metrics!.barTop + 1);
      expect(metrics!.dark.left).toBeGreaterThanOrEqual(0);
      expect(metrics!.light.right).toBeLessThanOrEqual(vp.width);
      expect(metrics!.dark.left).toBeGreaterThanOrEqual(metrics!.stageLeft - 0.5);
      expect(metrics!.light.right).toBeLessThanOrEqual(metrics!.stageRight + 0.5);
      expect(metrics!.scrollWidth).toBeLessThanOrEqual(metrics!.innerWidth);
    }
  });
});
