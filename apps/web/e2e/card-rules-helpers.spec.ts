import { expect, test } from '@playwright/test';
import {
  preapproveEmailAsAdmin,
  signInAndOpenApp,
  startE2EServer,
  type E2EServerHandle,
} from './helpers/server';
import { auditAllFourThemeModes, completeOfflineOnboarding, goToTab } from './helpers/shell';

test.describe('Phase 27 Multi-Round Crazy Eights, Optional Rules & Helpers E2E', () => {
  test.describe.configure({ mode: 'serial' });

  let server: E2EServerHandle;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    server = await startE2EServer();
    serverOrigin = server.serverOrigin;
  });

  test.afterAll(async () => {
    await server?.stop();
  });

  test('Crazy Eights multi-round setup, How to Play drawer active rules, Favorite Presets & Reset to Defaults pass 4-theme Axe', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });

    await page.goto('/');
    await completeOfflineOnboarding(page);
    await goToTab(page, 'Play');

    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Crazy Eights' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();

    await expect(page.getByRole('region', { name: 'Crazy Eights setup' })).toBeVisible();
    await page.getByRole('button', { name: 'First to 100' }).click();
    await page.getByRole('button', { name: 'Draw Until Playable' }).click();
    await auditAllFourThemeModes(page, 'Crazy Eights TableSetup House Rules');

    await page.getByRole('button', { name: 'Deal Cards' }).click();
    await expect(page.getByRole('region', { name: 'Crazy Eights table' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByLabel('Match scoreboard')).toBeVisible();

    // Verify `?` How to Play drawer shows active house rules and passes 4-theme Axe.
    await page.getByRole('button', { name: 'How to play' }).click();
    const drawer = page.getByRole('dialog', { name: 'How to Play: Crazy Eights' });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('Multi-Round to 100')).toBeVisible();
    await expect(drawer.getByText('Draw Until Playable')).toBeVisible();
    await auditAllFourThemeModes(page, 'How to Play Drawer');
    await page.getByRole('button', { name: 'Close How to Play' }).click();

    // Exit back to Play, discard paused save, then reopen setup and verify Favorite Table Preset restored the rules.
    await page.getByRole('button', { name: 'Exit' }).click();
    await page.getByRole('button', { name: 'Discard Crazy Eights save' }).click();
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Crazy Eights' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await expect(page.getByRole('button', { name: 'First to 100' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('button', { name: 'Draw Until Playable' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Reset to Defaults clears back to Single Hand & Draw 1 & Pass.
    await page.getByRole('button', { name: 'Reset to Defaults' }).click();
    await expect(page.getByRole('button', { name: 'Single Hand' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await context.close();
  });

  test('Hearts Jack of Diamonds, Gin Rummy Oklahoma Gin badges, and mobile two-step tap-to-confirm', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });

    await page.goto('/');
    await completeOfflineOnboarding(page);
    await goToTab(page, 'Play');

    // Hearts: enable Jack of Diamonds (-10) and verify badge in How to Play drawer.
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Hearts' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await page.getByRole('checkbox', { name: 'Jack of Diamonds (-10)' }).check();
    await page.getByRole('button', { name: 'Deal Cards' }).click();
    await expect(page.getByRole('region', { name: 'Hearts table' })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole('button', { name: 'How to play' }).click();
    await expect(
      page.getByRole('dialog', { name: 'How to Play: Hearts' }).getByText('Jack of Diamonds (-10)'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Close How to Play' }).click();

    // Complete trick 1 in Hearts (pass 3 cards, then play 1 card when prompted) to verify Last Trick Peek + 4-theme Axe.
    const passBtn = page.getByRole('button', { name: /Pass 3 Cards/i });
    if (await passBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      const handCards = page.locator('.hs-ct-hand button:not([disabled])');
      await handCards.nth(0).click();
      await handCards.nth(1).click();
      await handCards.nth(2).click();
      await passBtn.click();
    }
    const lastTrickBtn = page.getByRole('button', { name: 'Last trick' });
    for (let attempt = 0; attempt < 15; attempt++) {
      if (await lastTrickBtn.isVisible().catch(() => false)) {
        break;
      }
      const playable = page
        .locator('.hs-ct-hand button[data-playable="true"]:not([disabled])')
        .first();
      if (await playable.isVisible().catch(() => false)) {
        await playable.click();
        const confirmBtn = page.locator('[data-tap-confirm-btn="true"]');
        if (await confirmBtn.isVisible().catch(() => false)) {
          await confirmBtn.click();
        }
      }
      await page.waitForTimeout(300);
    }
    await expect(lastTrickBtn).toBeVisible({ timeout: 15_000 });
    await lastTrickBtn.click();
    await expect(page.getByRole('dialog', { name: 'Last trick' })).toBeVisible();
    await auditAllFourThemeModes(page, 'Last Trick Popover');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Exit' }).click();
    await page.getByRole('button', { name: 'Discard Hearts save' }).click();

    // Gin Rummy: select Oklahoma Gin and verify badge in How to Play drawer.
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Gin Rummy' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await page.getByRole('button', { name: 'Oklahoma Gin' }).click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();
    await expect(page.getByRole('region', { name: 'Gin Rummy table' })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole('button', { name: 'How to play' }).click();
    await expect(
      page.getByRole('dialog', { name: 'How to Play: Gin Rummy' }).getByText(/Oklahoma Gin/i),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Close How to Play' }).click();

    // Crazy Eights mobile portrait (390x844): verify two-step tap-to-confirm elevates on tap 1 and shows confirm button.
    await page.getByRole('button', { name: 'Exit' }).click();
    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Crazy Eights' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await page.getByRole('button', { name: 'Deal Cards' }).click();
    await expect(page.getByRole('region', { name: 'Crazy Eights table' })).toBeVisible({
      timeout: 20_000,
    });

    const playableCard = page
      .locator('.hs-ct-hand button[data-playable="true"]:not([disabled])')
      .first();
    await expect(playableCard).toBeVisible({ timeout: 15_000 });
    await playableCard.click();
    await expect(page.locator('[data-tap-confirm-btn="true"]')).toBeVisible();

    await context.close();
  });

  test('smart isChild defaults select Easy difficulty and shorter target scores', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const childEmail = 'p27-child@example.com';
    const adminCtx = await browser.newContext({ baseURL: serverOrigin });
    const adminPage = await adminCtx.newPage();
    await signInAndOpenApp(adminPage, serverOrigin, {
      email: server.adminEmail,
      nickname: 'Admin',
    });
    await preapproveEmailAsAdmin(adminCtx, serverOrigin, childEmail, true);
    await adminCtx.close();

    const childCtx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 1280, height: 800 },
    });
    const childPage = await childCtx.newPage();
    await signInAndOpenApp(childPage, serverOrigin, {
      email: childEmail,
      nickname: 'Kid Player',
    });
    await goToTab(childPage, 'Play');

    // Hearts defaults to Easy + 50 pts for child accounts.
    await childPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: childPage.getByRole('heading', { name: 'Hearts' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await expect(childPage.getByRole('button', { name: 'Easy' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(childPage.getByRole('button', { name: '50 pts' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await childPage.getByRole('button', { name: 'Back' }).click();

    // Euchre defaults to Easy + 5 pts for child accounts.
    await childPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: childPage.getByRole('heading', { name: 'Euchre' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();
    await expect(childPage.getByRole('button', { name: 'Easy' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(childPage.getByRole('button', { name: '5 pts' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await childCtx.close();
  });
});
