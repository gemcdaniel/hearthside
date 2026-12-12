import { expect, test } from '@playwright/test';
import {
  completeOfflineOnboarding,
  expectNoSevereAxeViolations,
  goToTab,
  launchStandardSudoku,
  THEME_MODES,
  type ShellTab,
} from './helpers/shell';

test.describe('WCAG 2.1 AA Accessibility Audit & Keyboard/Focus Management', () => {
  for (const variant of THEME_MODES) {
    test(`passes WCAG 2.1 AA across all 4 shell tabs, active board, and modals in ${variant.themeLabel} (${variant.modeLabel})`, async ({
      page,
    }) => {
      await page.goto('/');
      if (variant.themeId === 'clean-minimal' && variant.modeId === 'light') {
        await expect(page.getByRole('heading', { name: 'Welcome to Hearthside' })).toBeVisible();
        await expectNoSevereAxeViolations(page, 'Welcome Onboarding View (Light)');
      }
      await completeOfflineOnboarding(page);

      // 1. Switch to target theme & mode on Settings, expand Data & Diagnostics, and audit Settings
      await goToTab(page, 'Settings');
      const lookAndSound = page.getByRole('region', { name: 'Look and Sound' });
      await lookAndSound.getByRole('button', { name: variant.themeLabel }).click();
      await lookAndSound.getByRole('button', { name: variant.modeLabel }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', variant.themeId);
      await expect(page.locator('html')).toHaveAttribute('data-mode', variant.modeId);
      await expect(page.locator('body')).toHaveCSS('background-color', variant.bodyBgRgb);

      const dataCard = page.getByRole('region', { name: 'Data and Diagnostics' });
      await dataCard.getByText('Data & Diagnostics').click();
      await expect(dataCard.getByRole('button', { name: 'Export Save Data (JSON)' })).toBeVisible();
      await expectNoSevereAxeViolations(
        page,
        `Settings tab (${variant.themeId}/${variant.modeId})`,
      );

      // 2. Audit Leaderboards screen
      await goToTab(page, 'Leaderboards');
      await expect(page.getByRole('region', { name: 'Leaderboard Standings' })).toBeVisible();
      await expectNoSevereAxeViolations(
        page,
        `Leaderboards tab (${variant.themeId}/${variant.modeId})`,
      );

      // 3. Audit Family screen (Who's Playing? + expanded Add Local Profile + Player Stats)
      await goToTab(page, 'Family');
      await expect(page.getByRole('region', { name: "Who's Playing" })).toBeVisible();
      await page.getByRole('button', { name: '+ Add Local Profile' }).click();
      await expect(page.getByRole('form', { name: 'Add Local Profile' })).toBeVisible();
      await expectNoSevereAxeViolations(page, `Family tab (${variant.themeId}/${variant.modeId})`);

      // 4. Create an in-progress save on Play so Continue Playing renders, then audit Play
      await goToTab(page, 'Play');
      await launchStandardSudoku(page, 'Easy');
      const grid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
      await expect(grid).toBeVisible();

      const emptyCells = grid.getByRole('gridcell', { name: /, empty/ });
      await emptyCells.first().click();
      await page.getByRole('button', { name: /Enter 5,/ }).click();
      await page.getByRole('button', { name: 'Back to Library' }).click();

      await expect(page.getByRole('region', { name: 'Continue Playing' })).toBeVisible();
      await expectNoSevereAxeViolations(page, `Play tab (${variant.themeId}/${variant.modeId})`);

      // 5. Resume Easy Sudoku and exercise Notes, Auto-Show, Conflict, and WASM Hint
      await launchStandardSudoku(page, 'Easy');
      const activeGrid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
      await expect(activeGrid).toBeVisible();

      const remainingEmpty = activeGrid.getByRole('gridcell', { name: /, empty/ });
      await remainingEmpty.first().click();
      await page.getByRole('button', { name: 'Notes' }).click();
      await page.getByRole('button', { name: /Note 2,/ }).click();
      await page.getByRole('button', { name: 'Notes' }).click();

      await page.getByRole('button', { name: 'Auto-Show' }).click();

      const cellR1C1 = activeGrid.getByRole('gridcell', { name: /Row 1, Column 1/ });
      await cellR1C1.click();
      await page.getByRole('button', { name: /Enter 8,/ }).click();
      await expect(cellR1C1).toHaveAttribute('data-conflict', 'true');

      await page.getByRole('button', { name: 'Hint' }).click();
      await expect(page.getByTestId('sudoku-hint-card')).toBeVisible({ timeout: 15_000 });

      await expectNoSevereAxeViolations(
        page,
        `Active Sudoku board (${variant.themeId}/${variant.modeId})`,
      );

      // 6. Advance saved puzzle to 1 empty cell remaining via IndexedDB and audit Victory modal
      const lastDigit = await page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open('hearthside-db');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        try {
          const tx = db.transaction('saves', 'readwrite');
          const store = tx.objectStore('saves');
          const allRecords = await new Promise<
            Array<{
              profileId: string;
              gameId: string;
              slot: string;
              payload: string;
              [key: string]: unknown;
            }>
          >((resolve, reject) => {
            const req = store.getAll();
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
          const easySave = allRecords.find((r) => r.gameId === 'sudoku' && r.slot === 'easy');
          if (!easySave) {
            throw new Error('Expected active easy save in IndexedDB');
          }
          const parsed = JSON.parse(easySave.payload) as {
            schemaVersion: number;
            state: {
              puzzle: { solution: string };
              cells: Array<{ value: number }>;
              completed: boolean;
            };
          };
          const solution = parsed.state.puzzle.solution;
          for (let i = 0; i < 81; i += 1) {
            parsed.state.cells[i]!.value = i === 0 ? 0 : Number(solution.charAt(i));
          }
          parsed.state.completed = false;
          easySave.payload = JSON.stringify(parsed);
          store.put(easySave);
          await new Promise<void>((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
          return Number(solution.charAt(0));
        } finally {
          db.close();
        }
      });

      await page.reload();
      await launchStandardSudoku(page, 'Easy');
      const resumedGrid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
      const resumedR1C1 = resumedGrid.getByRole('gridcell', { name: /Row 1, Column 1/ });
      await resumedR1C1.click();
      await page.getByRole('button', { name: new RegExp(`Enter ${lastDigit},`) }).click();

      const victoryDialog = page.getByRole('dialog', { name: /Puzzle Solved/i });
      await expect(victoryDialog).toBeVisible();
      await expectNoSevereAxeViolations(
        page,
        `Victory modal (${variant.themeId}/${variant.modeId})`,
      );
    });
  }

  test('supports keyboard-only 4-tab navigation, roving grid focus, and modal focus trapping/restoration', async ({
    page,
  }) => {
    await page.goto('/');
    await completeOfflineOnboarding(page);

    // Keyboard activation across all 4 Primary navigation destinations
    const nav = page.getByRole('navigation', { name: 'Primary' });
    for (const tab of [
      'Leaderboards',
      'Family',
      'Settings',
      'Play',
    ] as const satisfies ShellTab[]) {
      const tabBtn = nav.getByRole('button', { name: tab, exact: true });
      await tabBtn.focus();
      await page.keyboard.press('Enter');
      await expect(tabBtn).toHaveAttribute('aria-current', 'page');
    }

    // Launch Easy Sudoku via keyboard Enter
    const gamesRegion = page.getByRole('region', { name: 'Games' });
    const easyBtn = gamesRegion.getByRole('button', { name: 'Easy', exact: true });
    await easyBtn.focus();
    await page.keyboard.press('Enter');

    const grid = page.getByRole('grid', { name: '9 by 9 Sudoku board' });
    await expect(grid).toBeVisible();
    await expect(nav).toHaveCount(0);

    // Focus first grid cell and verify ArrowRight/ArrowLeft roving focus
    const r1c1 = grid.getByRole('gridcell', { name: /Row 1, Column 1/ });
    const r1c2 = grid.getByRole('gridcell', { name: /Row 1, Column 2/ });
    await r1c1.focus();
    await page.keyboard.press('ArrowRight');
    await expect(r1c2).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(r1c1).toBeFocused();

    // Toggle Notes ON ('n'), enter note 4, verify cell aria-label communicates notes
    await page.keyboard.press('n');
    await expect(page.getByRole('button', { name: 'Notes' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.keyboard.press('4');
    await expect(r1c1).toHaveAttribute('aria-label', /notes.*4/);

    // Toggle Notes OFF ('n'), toggle Auto-Show ('a'), trigger Hint ('h')
    await page.keyboard.press('n');
    await page.keyboard.press('a');
    await expect(page.getByRole('button', { name: 'Auto-Show' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.keyboard.press('h');
    await expect(page.getByTestId('sudoku-hint-card')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('sudoku-live-announcer')).toContainText(/Hint 1\/4/);

    // Pause ('p') moves focus to Resume Game; Enter resumes cleanly and restores focus to Pause
    await page.keyboard.press('p');
    const resumeBtn = page.getByRole('button', { name: 'Resume Game' });
    await expect(resumeBtn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('pause-curtain')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Pause' })).toBeFocused();

    // Place a digit so New Puzzle triggers confirmation, verify focus trap & Escape restores focus
    await r1c1.focus();
    await page.keyboard.press('1');
    const newPuzzleBtn = page.getByRole('button', { name: 'New Puzzle' });
    await newPuzzleBtn.focus();
    await page.keyboard.press('Enter');
    const confirmDialog = page.getByRole('dialog', { name: 'New Puzzle?' });
    await expect(confirmDialog).toBeVisible();

    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press('Tab');
      const insideDialog = await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
        return Boolean(dialog && document.activeElement && dialog.contains(document.activeElement));
      });
      expect(insideDialog).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(confirmDialog).toBeHidden();
    await expect(newPuzzleBtn).toBeFocused();
  });
});
