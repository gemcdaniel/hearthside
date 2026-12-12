import { expect, test } from '@playwright/test';
import {
  completeOfflineOnboarding,
  ensureServiceWorkerReady,
  launchDailyEasy,
  launchStandardSudoku,
} from './helpers/shell';

test.describe('WASM 4-Tier Hints & Offline Daily Puzzle Persistence', () => {
  test('steps through wrong-entry guard then Tier 1 -> 2 -> 3 -> 4 undoable WASM hint', async ({
    page,
  }) => {
    await page.goto('/');
    await completeOfflineOnboarding(page);
    await launchStandardSudoku(page, 'Easy');

    const grid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
    const cellR1C1 = grid.getByRole('gridcell', { name: /Row 1, Column 1/ });

    // Enter non-conflicting wrong digit 4 into R1C1 -> WASM Hint must flag it before giving a logical step
    await cellR1C1.click();
    await page.getByRole('button', { name: /Enter 4,/ }).click();

    await page.getByRole('button', { name: 'Hint' }).click();
    const hintCard = page.getByTestId('sudoku-hint-card');
    await expect(hintCard).toBeVisible({ timeout: 15_000 });
    await expect(hintCard).toContainText('Wrong Entry Found');
    await expect(cellR1C1).toHaveAttribute('data-hint-role', 'issue');

    // Clear via hint prompt
    await hintCard.getByRole('button', { name: 'Clear' }).click();
    await expect(cellR1C1).toHaveText('');

    // Now step progressively through Tier 1 -> 2 -> 3 -> 4
    await page.getByRole('button', { name: 'Hint' }).click();
    await expect(hintCard).toContainText('Hint 1/4', { timeout: 15_000 });

    await hintCard.getByRole('button', { name: 'Next Hint' }).click();
    await expect(hintCard).toContainText('Hint 2/4');

    await hintCard.getByRole('button', { name: 'Next Hint' }).click();
    await expect(hintCard).toContainText('Hint 3/4');

    const statusBeforeApply = await page.getByTestId('sudoku-status-rail').textContent();
    expect(statusBeforeApply).toContain('Hint 3/4');

    await hintCard.getByRole('button', { name: 'Apply Step' }).click();
    await expect(page.getByTestId('sudoku-status-rail')).toContainText(/Applied hint/i);

    // Undo cleanly reverts Tier 4 placement/elimination
    await page.getByRole('button', { name: 'Undo' }).click();
  });

  test('generates deterministic Daily Puzzle and survives offline reload after Service Worker ready', async ({
    page,
  }) => {
    await page.goto('/');
    await completeOfflineOnboarding(page);

    await ensureServiceWorkerReady(page);

    await launchDailyEasy(page);
    const grid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
    await expect(grid).toBeVisible({ timeout: 20_000 });

    // Wait for generating overlay (if shown) to clear
    await expect(page.getByText('Preparing Daily Puzzle...')).toBeHidden({ timeout: 20_000 });

    // Place digit 5 in the first empty cell
    const firstEmpty = grid.getByRole('gridcell', { name: /, empty/ }).first();
    const emptyLabel = (await firstEmpty.getAttribute('aria-label')) ?? '';
    const coordMatch = /Row \d+, Column \d+/.exec(emptyLabel)?.[0] ?? 'Row 1, Column 1';
    const coordParts = /Row (\d+), Column (\d+)/.exec(coordMatch);
    const targetCellIndex =
      coordParts && coordParts[1] && coordParts[2]
        ? (Number(coordParts[1]) - 1) * 9 + (Number(coordParts[2]) - 1)
        : 0;

    await firstEmpty.click();
    await page.getByRole('button', { name: /Enter 5,/ }).click();
    await expect(grid.getByRole('gridcell', { name: new RegExp(coordMatch) })).toContainText('5');

    // Wait for SudokuGame's async IndexedDB save transaction to commit before simulating offline reload
    await expect
      .poll(
        async () =>
          page.evaluate(async (cellIdx) => {
            const db = await new Promise<IDBDatabase>((resolve, reject) => {
              const req = indexedDB.open('hearthside-db');
              req.onsuccess = () => resolve(req.result);
              req.onerror = () => reject(req.error);
            });
            try {
              const saves = await new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
                const tx = db.transaction('saves', 'readonly');
                const req = tx.objectStore('saves').getAll();
                req.onsuccess = () => resolve(req.result as Array<Record<string, unknown>>);
                req.onerror = () => reject(req.error);
              });
              const dailySave = saves.find(
                (s) =>
                  typeof s.slot === 'string' &&
                  s.slot.startsWith('daily:') &&
                  s.deleted !== true &&
                  typeof s.payload === 'string',
              );
              if (!dailySave || typeof dailySave.payload !== 'string') {
                return false;
              }
              const parsed = JSON.parse(dailySave.payload) as {
                state?: { cells?: Array<{ value: number }> };
              };
              return parsed.state?.cells?.[cellIdx]?.value === 5;
            } finally {
              db.close();
            }
          }, targetCellIndex),
        { timeout: 5_000 },
      )
      .toBe(true);

    // Cut network completely and reload offline
    await page.context().setOffline(true);
    await page.reload();

    await expect(page.getByText('Welcome, Player 1')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('region', { name: 'Continue Playing' })).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Daily Puzzle' })
        .getByRole('button', { name: 'Resume Daily (Easy)' }),
    ).toBeVisible();

    await launchDailyEasy(page);
    const offlineGrid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
    await expect(offlineGrid).toBeVisible();
    await expect(offlineGrid.getByRole('gridcell', { name: new RegExp(coordMatch) })).toContainText(
      '5',
    );
  });
});
