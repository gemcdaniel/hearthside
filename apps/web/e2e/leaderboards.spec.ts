import { expect, test } from '@playwright/test';
import {
  preapproveEmailAsAdmin,
  signInAndOpenApp,
  startE2EServer,
  type E2EServerHandle,
} from './helpers/server';
import { auditAllFourThemeModes, goToTab, launchDailyEasy } from './helpers/shell';

test.describe('Phase 6/16 Unified Family Leaderboards E2E (v3.0.0)', () => {
  test.describe.configure({ mode: 'serial' });

  let server: E2EServerHandle;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    server = await startE2EServer();
  });

  test.afterAll(async () => {
    await server?.stop();
  });

  test('renders unified Family Leaderboard without Household/Friends tabs and ranks verified Daily submissions', async ({
    browser,
  }) => {
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await signInAndOpenApp(adminPage, server.serverOrigin, {
      email: server.adminEmail,
      name: 'Jordan',
    });

    await preapproveEmailAsAdmin(adminContext, server.serverOrigin, 'kid@hearthside.test', true);
    const kidContext = await browser.newContext();
    const kidPage = await kidContext.newPage();
    await signInAndOpenApp(kidPage, server.serverOrigin, {
      email: 'kid@hearthside.test',
      name: 'Sunny',
    });

    // Fetch today's canonical Daily Easy puzzle from the server so we submit genuine verified solutions.
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const dailyRes = await adminContext.request.get(
      `${server.serverOrigin}/api/v1/puzzles/daily?date=${today}&difficulty=easy`,
    );
    expect(dailyRes.status()).toBe(200);
    const dailyBody = (await dailyRes.json()) as {
      puzzle: { id: string; solution: string };
    };

    // Submit slower hint-assisted result for Admin, faster no-hint result for Kid.
    const adminSubmit = await adminContext.request.post(
      `${server.serverOrigin}/api/v1/leaderboards/submissions`,
      {
        headers: { Origin: server.serverOrigin },
        data: {
          gameId: 'sudoku',
          puzzleId: dailyBody.puzzle.id,
          mode: 'daily',
          dailyDate: today,
          difficulty: 'easy',
          solutionGrid: dailyBody.puzzle.solution,
          elapsedMs: 95_000,
          hintsUsed: 1,
          completedAt: new Date().toISOString(),
        },
      },
    );
    expect([200, 201]).toContain(adminSubmit.status());

    const kidSubmit = await kidContext.request.post(
      `${server.serverOrigin}/api/v1/leaderboards/submissions`,
      {
        headers: { Origin: server.serverOrigin },
        data: {
          gameId: 'sudoku',
          puzzleId: dailyBody.puzzle.id,
          mode: 'daily',
          dailyDate: today,
          difficulty: 'easy',
          solutionGrid: dailyBody.puzzle.solution,
          elapsedMs: 42_000,
          hintsUsed: 0,
          completedAt: new Date().toISOString(),
        },
      },
    );
    expect([200, 201]).toContain(kidSubmit.status());

    // Open Leaderboards tab -> unified Family Leaderboard with NO Household/Friends scope tabs.
    await goToTab(adminPage, 'Leaderboards');
    const lbScreen = adminPage.getByRole('region', { name: 'Leaderboards' });
    await expect(lbScreen.getByText('Family Leaderboard')).toBeVisible({ timeout: 10_000 });
    await expect(lbScreen.getByRole('tab', { name: 'Household' })).toHaveCount(0);
    await expect(lbScreen.getByRole('tab', { name: 'Friends' })).toHaveCount(0);

    const standings = lbScreen.getByRole('region', { name: 'Leaderboard Standings' });
    await expect(standings.getByText('Sunny')).toBeVisible({ timeout: 10_000 });
    await expect(standings.getByText('Jordan')).toBeVisible();
    await expect(standings.getByText('00:42')).toBeVisible();

    // No-Hint Only filter keeps Sunny and hides Jordan (who used 1 hint).
    const noHintBtn = lbScreen.getByRole('button', { name: 'No-Hint Only' });
    await noHintBtn.click();
    await expect(noHintBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(standings.getByText('Sunny')).toBeVisible();
    await expect(standings.getByText('Jordan')).toHaveCount(0);
    await noHintBtn.click();

    // Daily summary displays both players.
    const familyDaily = lbScreen.getByRole('region', { name: /Family Daily/i });
    await expect(familyDaily.getByText('Sunny')).toBeVisible();
    await expect(familyDaily.getByText('Jordan')).toBeVisible();

    // 4-theme WCAG 2.1 AA audit on unified Family Leaderboard.
    await auditAllFourThemeModes(adminPage, 'Unified Family Leaderboards');

    // Quick sanity: approved user can launch Daily Easy from Play.
    await goToTab(kidPage, 'Play');
    await launchDailyEasy(kidPage);
    await expect(kidPage.getByRole('grid', { name: '9 by 9 Sudoku board' })).toBeVisible({
      timeout: 20_000,
    });

    await adminContext.close();
    await kidContext.close();
  });
});
