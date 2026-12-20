import { expect, test } from '@playwright/test';
import { signInAndOpenApp, startE2EServer, type E2EServerHandle } from './helpers/server';
import {
  auditAllFourThemeModes,
  goToTab,
  launchDailyEasy,
  launchStandardSudoku,
} from './helpers/shell';

test.describe('Phase 5/16 Cloud Sync E2E (v3.0.0 1-Account-1-Player)', () => {
  test.describe.configure({ mode: 'serial' });

  let server: E2EServerHandle;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    server = await startE2EServer();
  });

  test.afterAll(async () => {
    await server?.stop();
  });

  test('syncs active Sudoku save and LWW preferences across two devices for the same user', async ({
    browser,
  }) => {
    const deviceA = await browser.newContext();
    const pageA = await deviceA.newPage();
    await signInAndOpenApp(pageA, server.serverOrigin, {
      email: server.adminEmail,
      name: 'Jordan',
    });

    // Customize theme & mode on Device A -> pushes preferences to /api/v1/sync/me/preferences.
    await goToTab(pageA, 'Settings');
    const lookA = pageA.getByRole('region', { name: 'Look and Sound' });
    await lookA.getByRole('button', { name: 'Warm Hearthside' }).click();
    await lookA.getByRole('button', { name: 'Dark' }).click();
    await expect(pageA.locator('html')).toHaveAttribute('data-theme', 'warm-hearthside');
    await expect(pageA.locator('html')).toHaveAttribute('data-mode', 'dark');

    // Start Easy Sudoku and place a digit on Device A.
    await goToTab(pageA, 'Play');
    await launchStandardSudoku(pageA, 'Easy');
    const gridA = pageA.getByRole('grid', { name: '9 by 9 Sudoku board' });
    await expect(gridA).toBeVisible();
    const firstEmpty = gridA.getByRole('gridcell', { name: /, empty/ }).first();
    const emptyLabel = (await firstEmpty.getAttribute('aria-label')) ?? '';
    const coordMatch = /Row \d+, Column \d+/.exec(emptyLabel)?.[0] ?? 'Row 1, Column 1';
    await firstEmpty.click();
    await pageA.getByRole('button', { name: /Enter 5,/ }).click();
    await expect(gridA.getByRole('gridcell', { name: new RegExp(coordMatch) })).toContainText('5');
    await pageA.getByRole('button', { name: 'Back to Library' }).click();

    // Trigger explicit sync on Device A so save + prefs are pushed before Device B opens.
    await goToTab(pageA, 'Settings');
    const syncBtn = pageA.getByRole('button', { name: 'Sync Now' });
    await expect(syncBtn).toBeVisible();
    await syncBtn.click();
    await expect
      .poll(
        async () => {
          const res = await deviceA.request.get(`${server.serverOrigin}/api/v1/sync/me`);
          if (!res.ok()) return false;
          const body = (await res.json()) as {
            saves?: Array<{ gameId: string; slot: string }>;
            preferences?: { theme?: string; mode?: string } | null;
          };
          const hasEasy = body.saves?.some((s) => s.gameId === 'sudoku' && s.slot === 'easy');
          return (
            Boolean(hasEasy) &&
            body.preferences?.theme === 'warm-hearthside' &&
            body.preferences?.mode === 'dark'
          );
        },
        { timeout: 15_000 },
      )
      .toBe(true);

    // Open Device B signed in as the SAME Google user -> pulls theme, mode, and Easy save.
    const deviceB = await browser.newContext();
    const pageB = await deviceB.newPage();
    await signInAndOpenApp(pageB, server.serverOrigin, {
      email: server.adminEmail,
      name: 'Jordan',
    });

    await expect(pageB.locator('html')).toHaveAttribute('data-theme', 'warm-hearthside', {
      timeout: 15_000,
    });
    await expect(pageB.locator('html')).toHaveAttribute('data-mode', 'dark');
    await expect(pageB.getByRole('region', { name: 'Continue Playing' })).toBeVisible({
      timeout: 15_000,
    });

    await launchStandardSudoku(pageB, 'Easy');
    const gridB = pageB.getByRole('grid', { name: '9 by 9 Sudoku board' });
    await expect(gridB.getByRole('gridcell', { name: new RegExp(coordMatch) })).toContainText('5', {
      timeout: 10_000,
    });

    // Quick Daily launch + 4-theme Axe check on Play.
    await pageB.getByRole('button', { name: 'Back to Library' }).click();
    await launchDailyEasy(pageB);
    await expect(pageB.getByRole('grid', { name: '9 by 9 Sudoku board' })).toBeVisible({
      timeout: 20_000,
    });
    await pageB.getByRole('button', { name: 'Back to Library' }).click();
    await auditAllFourThemeModes(pageB, 'Cloud-Synced Play');

    await deviceA.close();
    await deviceB.close();
  });
});
