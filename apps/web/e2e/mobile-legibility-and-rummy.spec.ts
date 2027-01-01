import { expect, test, type Page } from '@playwright/test';
import { completeOfflineOnboarding, expectNoSevereAxeViolations } from './helpers/shell';

async function seedSoloSave(
  page: Page,
  record: {
    schemaVersion: number;
    profileId: string;
    gameId: string;
    slot: string;
    updatedAt: string;
    summary: Record<string, unknown>;
    payload: string;
  },
) {
  await page.evaluate(async (entry) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('hearthside-db');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('saves', 'readwrite');
      tx.objectStore('saves').put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, record);
}

async function expectOuterZeroScroll(page: Page, label: string) {
  const dims = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(dims.scrollHeight, `${label} outer v-overflow`).toBeLessThanOrEqual(dims.innerHeight + 1);
  expect(dims.scrollWidth, `${label} outer h-overflow`).toBeLessThanOrEqual(dims.innerWidth + 1);
}

test.describe('Mobile card legibility, 4-color deck & Rummy ergonomics', () => {
  test('FreeCell mobile (390x844) renders top-bar indices with unclipped suit pips, 4-color toggle & zero overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await completeOfflineOnboarding(page);
    await page.getByRole('tab', { name: 'Card Games' }).click();
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'FreeCell' }) })
      .getByRole('button', { name: /Play|Solo/i })
      .first()
      .click();

    await page.getByTestId('freecell-start-freeplay').click();
    await expect(page.getByTestId('freecell-tableau')).toBeVisible({ timeout: 15_000 });
    await expectOuterZeroScroll(page, 'FreeCell mobile 390x844');

    // Assert every buried face-up card in all 8 columns exposes its full top-bar rank+suit strip
    const clearance = await page.evaluate(() => {
      const violations: string[] = [];
      const tableauRect = document
        .querySelector('[data-testid="freecell-tableau"]')!
        .getBoundingClientRect();
      for (let colIdx = 0; colIdx < 8; colIdx++) {
        const col = document.querySelector(`[data-testid="freecell-col-${colIdx}"]`);
        if (!col) continue;
        const items = Array.from(col.querySelectorAll('.hs-fc-col-item'));
        for (let i = 0; i < items.length; i++) {
          const card = items[i]!.querySelector('[data-card]');
          if (!card) continue;
          if (card.getAttribute('data-index-layout') !== 'top-bar') {
            violations.push(`col ${colIdx} card ${i} missing top-bar layout`);
          }
          const suitEl = card.querySelector('.hs-ct-card-suit-topbar');
          if (!suitEl) {
            violations.push(`col ${colIdx} card ${i} missing top-bar suit`);
            continue;
          }
          const suitRect = suitEl.getBoundingClientRect();
          if (i < items.length - 1) {
            const nextRect = items[i + 1]!.getBoundingClientRect();
            if (suitRect.bottom > nextRect.top + 1) {
              violations.push(
                `col ${colIdx} card ${i} suit bottom (${suitRect.bottom.toFixed(1)}) > next top (${nextRect.top.toFixed(1)})`,
              );
            }
          } else {
            const cardRect = items[i]!.getBoundingClientRect();
            if (cardRect.bottom > tableauRect.bottom + 1) {
              violations.push(`col ${colIdx} bottom card clipped`);
            }
          }
        }
      }
      return violations;
    });
    expect(clearance, 'FreeCell cascade top-bar clearance').toEqual([]);

    // Toggle 4-color deck and verify Diamond differs from Heart and Club differs from Spade
    const toggle = page.getByTestId('freecell-four-color-toggle');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');

    const colors = await page.evaluate(() => {
      const sample = (suit: string) => {
        const el = document.querySelector(`[data-testid="freecell-tableau"] [data-suit="${suit}"]`);
        return el ? window.getComputedStyle(el).color : null;
      };
      return { H: sample('H'), D: sample('D'), C: sample('C'), S: sample('S') };
    });
    if (colors.H && colors.D) expect(colors.D).not.toBe(colors.H);
    if (colors.C && colors.S) expect(colors.C).not.toBe(colors.S);

    await expectNoSevereAxeViolations(page, 'FreeCell mobile 390x844');
  });

  test('Solitaire mobile (390x844) uses top-bar layout and 4-color quick toggle cleanly', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await completeOfflineOnboarding(page);
    await page.getByRole('tab', { name: 'Card Games' }).click();
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: /Klondike Solitaire|Solitaire/i }) })
      .getByRole('button', { name: /Play|Free Play|Solo/i })
      .first()
      .click();

    await page
      .getByRole('button', { name: /Deal|Start|New Deal/i })
      .first()
      .click();
    await expect(page.getByTestId('solitaire-tableau')).toBeVisible({ timeout: 15_000 });
    await expectOuterZeroScroll(page, 'Solitaire mobile 390x844');

    const topBarCount = await page
      .locator('[data-testid="solitaire-tableau"] [data-index-layout="top-bar"]')
      .count();
    expect(topBarCount).toBeGreaterThanOrEqual(7);

    const toggle = page.getByTestId('solitaire-four-color-toggle');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expectNoSevereAxeViolations(page, 'Solitaire mobile 390x844');
  });

  for (const vp of [
    { name: 'mobile-390x844', width: 390, height: 844 },
    { name: 'desktop-1280x800', width: 1280, height: 800 },
  ]) {
    test(`Rummy 500 ergonomics & controls on ${vp.name}`, async ({ page }) => {
      await page.addInitScript(() => {
        (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ =
          true;
      });
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await completeOfflineOnboarding(page);
      await page.getByRole('tab', { name: 'Card Games' }).click();
      await page
        .getByRole('region', { name: 'Card Games' })
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Rummy 500' }) })
        .getByRole('button', { name: /Solo|Play/i })
        .first()
        .click();

      await page.getByRole('button', { name: /Deal Cards/i }).click();
      await expect(page.getByRole('region', { name: 'Rummy 500 table' })).toBeVisible({
        timeout: 15_000,
      });
      await expectOuterZeroScroll(page, `Rummy 500 ${vp.name}`);

      const sortBtn = page.getByTestId('rummy500-sort-btn');
      await expect(sortBtn).toHaveText('Sort: Rank');
      await sortBtn.click();
      await expect(sortBtn).toHaveText('Sort: Suit');

      const prompt = page.getByTestId('rummy500-turn-prompt');
      await expect(prompt).toBeVisible();

      // Wait for human draw turn (in case CPU goes first)
      const stockBtn = page.getByTestId('rummy500-stock-btn');
      await expect(stockBtn).toBeEnabled({ timeout: 15_000 });
      await stockBtn.click();

      await expect(prompt).toContainText('Meld, Lay Off, or pick 1 card to Discard');
      // Select first card in hand -> Discard button shows short label
      await page.locator('.hs-ct-hand button[data-card]').first().click();
      const discardBtn = page.getByTestId('rummy500-discard-btn');
      await expect(discardBtn).toBeEnabled();
      await expect(discardBtn).toContainText('Discard ');

      await expectOuterZeroScroll(page, `Rummy 500 playing ${vp.name}`);
      await expectNoSevereAxeViolations(page, `Rummy 500 ${vp.name}`);
    });
  }

  for (const vp of [
    { name: 'mobile-390x844', width: 390, height: 844 },
    { name: 'desktop-1280x800', width: 1280, height: 800 },
  ]) {
    test(`Rummy 500 Hand 1 -> Hand 2 modal fits viewport and deals Hand 2 on ${vp.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await completeOfflineOnboarding(page);

      const hand1SummaryState = {
        seed: 20261231,
        options: { targetScore: 500, includeJokers: false, aceValue: 15, rummyBonus: true },
        seats: [
          { index: 0, kind: 'human', displayName: 'Guest', connected: true, expression: 'idle' },
          {
            index: 1,
            kind: 'cpu',
            displayName: 'Pip',
            characterId: 'pip',
            difficulty: 'easy',
            connected: true,
            expression: 'idle',
          },
        ],
        phase: 'hand_summary',
        handNumber: 1,
        dealer: 0,
        turn: 0,
        hands: [[], ['2C', '3D']],
        stock: ['4H', '5S'],
        discardPile: ['9C'],
        tableMelds: [{ id: 'm1', ownerSeat: 0, kind: 'set', cards: ['7H', '7D', '7S'] }],
        meldedPoints: [45, 20],
        hasMeldedHand: [true, true],
        meldedThisTurn: false,
        startTurnMelded: true,
        scores: [45, 15],
        nextMeldNum: 2,
        lastRound: {
          handNumber: 1,
          outSeat: 0,
          rows: [
            { seat: 0, meldedPoints: 45, deadwood: 0, roundDelta: 45, totalAfter: 45 },
            { seat: 1, meldedPoints: 20, deadwood: 5, roundDelta: 15, totalAfter: 15 },
          ],
        },
        winnerSeat: -1,
        rummyBonuses: [0, 0],
        bigMelds: [0, 0],
        actionSeq: 12,
        lastBanner: 'Guest went out! Hand 1 complete.',
      };

      await seedSoloSave(page, {
        schemaVersion: 1,
        profileId: 'guest',
        gameId: 'rummy500',
        slot: 'solo',
        updatedAt: new Date().toISOString(),
        summary: {
          puzzleId: `rummy500:${hand1SummaryState.seed}`,
          completed: false,
          elapsedMs: 0,
          filledCells: 1,
          progressLabel: 'Hand 1 · 45–15',
        },
        payload: JSON.stringify({
          state: hand1SummaryState,
          options: hand1SummaryState.options,
          elapsedMs: 0,
        }),
      });

      await page.getByRole('tab', { name: 'Card Games' }).click();
      await page
        .getByRole('region', { name: 'Card Games' })
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Rummy 500' }) })
        .getByRole('button', { name: /Solo|Play/i })
        .first()
        .click();

      const modal = page.getByTestId('rummy500-hand-summary');
      await expect(modal).toBeVisible({ timeout: 15_000 });
      await expect(modal).toContainText('Hand 1 Complete');

      const nextBtn = page.getByTestId('rummy500-next-hand-btn');
      await expect(nextBtn).toHaveText('Deal Hand 2');
      const btnBox = await nextBtn.boundingBox();
      expect(btnBox, 'Rummy 500 Deal Hand 2 bounding box').not.toBeNull();
      expect(btnBox!.y + btnBox!.height).toBeLessThanOrEqual(vp.height + 1);

      await expectNoSevereAxeViolations(page, `Rummy 500 Hand Summary ${vp.name}`);

      await nextBtn.click();
      await expect(modal).toBeHidden({ timeout: 10_000 });
      await expect(page.getByTestId('rummy500-hand-badge')).toHaveText('Hand 2');
      await expectOuterZeroScroll(page, `Rummy 500 Hand 2 ${vp.name}`);
      await expectNoSevereAxeViolations(page, `Rummy 500 Hand 2 ${vp.name}`);
    });
  }

  test('Gin Rummy Hand 1 -> Hand 2 modal fits mobile viewport (390x844) and deals Hand 2', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    const hand1SummaryState = {
      seed: 20261231,
      seats: [
        { index: 0, kind: 'human', displayName: 'Guest', connected: true, expression: 'idle' },
        {
          index: 1,
          kind: 'cpu',
          displayName: 'Zorp',
          characterId: 'zorp',
          difficulty: 'easy',
          connected: true,
          expression: 'idle',
        },
      ],
      phase: 'hand_summary',
      handNumber: 1,
      dealerSeat: 0,
      hands: [
        ['AS', '2S', '3S', '4H', '4D', '4C', '7H', '7D', '7S', 'KC'],
        ['5S', '6S', '7S', '8H', '9H', '10H', '2D', '3C', '9C', 'QD'],
      ],
      stock: ['AH', '2H', '3H'],
      discard: ['8C'],
      firstDrawPasses: 2,
      mustDrawStock: false,
      oppPickups: [[], []],
      oppDiscards: [[], []],
      activeSeat: 0,
      scores: [28, 0],
      gins: [0, 0],
      undercuts: [0, 0],
      targetScore: 100,
      variant: 'standard',
      maxKnockDeadwood: 10,
      doublePoints: false,
      lastHandResult: {
        outcome: 'knock',
        knockerSeat: 0,
        scoringSeat: 0,
        pointsAwarded: 28,
        knockerMelds: [
          ['AS', '2S', '3S'],
          ['4H', '4D', '4C'],
          ['7H', '7D', '7S'],
        ],
        knockerDeadwood: ['KC'],
        knockerDWPoints: 10,
        defenderMelds: [
          ['5S', '6S', '7S'],
          ['8H', '9H', '10H'],
        ],
        defenderDeadwood: ['2D', '3C', '9C', 'QD'],
        defenderDWPoints: 38,
      },
      winnerSeat: -1,
      turnCount: 10,
      rngState: 987654321,
    };

    await seedSoloSave(page, {
      schemaVersion: 1,
      profileId: 'guest',
      gameId: 'ginrummy',
      slot: 'solo',
      updatedAt: new Date().toISOString(),
      summary: {
        puzzleId: `ginrummy:${hand1SummaryState.seed}`,
        completed: false,
        elapsedMs: 12000,
        filledCells: 10,
        label: 'Solo vs. CPU',
      },
      payload: JSON.stringify({
        gameId: 'ginrummy',
        schemaVersion: 1,
        state: hand1SummaryState,
        elapsedMs: 12000,
      }),
    });

    await page.getByRole('tab', { name: 'Card Games' }).click();
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Gin Rummy' }) })
      .getByRole('button', { name: /Solo|Play/i })
      .first()
      .click();

    const nextBtn = page.getByTestId('ginrummy-next-hand-btn');
    await expect(nextBtn).toBeVisible({ timeout: 15_000 });
    await expect(nextBtn).toHaveText('Deal Hand 2');
    const btnBox = await nextBtn.boundingBox();
    expect(btnBox, 'Gin Rummy Deal Hand 2 bounding box').not.toBeNull();
    expect(btnBox!.y + btnBox!.height).toBeLessThanOrEqual(844 + 1);

    await expectNoSevereAxeViolations(page, 'Gin Rummy Hand Summary mobile 390x844');

    await nextBtn.click();
    await expect(nextBtn).toBeHidden({ timeout: 10_000 });
    await expect(page.getByRole('region', { name: 'Gin Rummy table' })).toBeVisible();
    await expect(page.getByText(/Deadwood:/)).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.hs-gr-turn-pill')).not.toHaveText(/Hand 1 Done/);
    await expect(page.locator('.hs-ct-hand button[data-card]')).toHaveCount(10);
    await expectOuterZeroScroll(page, 'Gin Rummy Hand 2 mobile 390x844');
    await expectNoSevereAxeViolations(page, 'Gin Rummy Hand 2 mobile 390x844');
  });
});
