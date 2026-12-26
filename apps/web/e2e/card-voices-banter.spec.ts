import { expect, test } from '@playwright/test';
import {
  preapproveEmailAsAdmin,
  signInAndOpenApp,
  startE2EServer,
  type E2EServerHandle,
} from './helpers/server';
import {
  auditAllFourThemeModes,
  completeOfflineOnboarding,
  goToTab,
  openSettingsTab,
} from './helpers/shell';

test.describe('Phase 26 Character Voices, Talking Animations, Adult Banter & Pacing E2E', () => {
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

  test('guest mode hides Adult Banter, persists voice/pacing settings, shows talking portrait & captions, and passes 4-theme Axe', async ({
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
    await goToTab(page, 'Settings');
    await openSettingsTab(page, 'Gameplay & Pacing');

    // Guest mode must never display Adult Banter (PG-13).
    await expect(page.getByRole('checkbox', { name: 'Adult Banter (PG-13)' })).toHaveCount(0);

    await page.getByLabel('CPU Speed').selectOption('fast');
    await page.getByRole('checkbox', { name: 'Wait for banter before next CPU turn' }).uncheck();
    await openSettingsTab(page, 'Sound, Music & Voices');
    await page.getByRole('checkbox', { name: 'Character Voices' }).uncheck();
    await page.getByRole('checkbox', { name: 'Banter Captions' }).check();
    await auditAllFourThemeModes(page, 'Settings Voices & Pacing');

    await page.reload();
    await completeOfflineOnboarding(page);
    await goToTab(page, 'Settings');
    await openSettingsTab(page, 'Gameplay & Pacing');
    await expect(page.getByLabel('CPU Speed')).toHaveValue('fast');
    await expect(
      page.getByRole('checkbox', { name: 'Wait for banter before next CPU turn' }),
    ).not.toBeChecked();
    await openSettingsTab(page, 'Sound, Music & Voices');
    await expect(page.getByRole('checkbox', { name: 'Character Voices' })).not.toBeChecked();

    // Launch Crazy Eights and verify BanterBubble caption + speaking portrait + quick caption toggle.
    await goToTab(page, 'Play');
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

    const bubble = page.locator('.hs-ct-banter').first();
    await expect(bubble).toBeVisible({ timeout: 10_000 });
    await expect(bubble).toHaveAttribute('role', 'status');
    await expect(bubble).toHaveAttribute('aria-live', 'polite');
    await expect(page.locator('[data-speaking="true"]').first()).toBeVisible();
    await auditAllFourThemeModes(page, 'Active BanterBubble & Talking Portrait');

    // Quick-toggle captions OFF in the in-table audio popover -> bubble hides immediately.
    await page.getByRole('button', { name: 'Audio settings' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Captions: On' }).click();
    await expect(page.locator('.hs-ct-banter')).toHaveCount(0);

    await context.close();
  });

  test('adult can toggle Adult Banter, child cannot see it, and online mixed room never emits adult-tier banter', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const adultCtx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 1280, height: 800 },
    });
    const childCtx = await browser.newContext({
      baseURL: serverOrigin,
      viewport: { width: 1280, height: 800 },
    });
    const adultPage = await adultCtx.newPage();
    const childPage = await childCtx.newPage();

    const receivedTiers: string[] = [];
    childPage.on('websocket', (ws) => {
      ws.on('framereceived', (frame) => {
        if (typeof frame.payload !== 'string') {
          return;
        }
        try {
          const parsed = JSON.parse(frame.payload) as {
            type?: string;
            banter?: { tier?: string };
          };
          if (parsed.type === 'banter' && parsed.banter?.tier) {
            receivedTiers.push(parsed.banter.tier);
          }
        } catch {
          // Ignore non-JSON frames.
        }
      });
    });

    await signInAndOpenApp(adultPage, serverOrigin, {
      email: server.adminEmail,
      nickname: 'Alice',
    });
    await preapproveEmailAsAdmin(adultCtx, serverOrigin, 'sam-kid@family.example', true);
    await signInAndOpenApp(childPage, serverOrigin, {
      email: 'sam-kid@family.example',
      nickname: 'Sam',
    });

    // Adult sees and enables Adult Banter (PG-13) in Settings.
    await goToTab(adultPage, 'Settings');
    await openSettingsTab(adultPage, 'Gameplay & Pacing');
    const adultToggle = adultPage.getByRole('checkbox', { name: 'Adult Banter (PG-13)' });
    await expect(adultToggle).toBeVisible();
    await adultToggle.check();
    await expect(adultToggle).toBeChecked();

    // Child MUST NEVER see Adult Banter (PG-13) in Settings.
    await goToTab(childPage, 'Settings');
    await openSettingsTab(childPage, 'Gameplay & Pacing');
    await expect(childPage.getByRole('checkbox', { name: 'Adult Banter (PG-13)' })).toHaveCount(0);

    // Adult hosts an online Crazy Eights table; child joins; server MUST suppress adult-tier banter.
    await goToTab(adultPage, 'Play');
    await adultPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: adultPage.getByRole('heading', { name: 'Crazy Eights' }) })
      .getByRole('button', { name: /Host \/ Join Table/i })
      .click();
    await adultPage.getByRole('button', { name: 'Host Table' }).click();
    await expect(adultPage.getByRole('region', { name: 'Crazy Eights lobby' })).toBeVisible({
      timeout: 15_000,
    });
    const codeLabel = await adultPage.locator('.hs-ct-lobby-code').textContent();
    const rawCode = (codeLabel ?? '').replace(/[^A-Z0-9]/g, '');
    expect(rawCode).toHaveLength(6);

    await goToTab(childPage, 'Play');
    await childPage
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: childPage.getByRole('heading', { name: 'Crazy Eights' }) })
      .getByRole('button', { name: /Host \/ Join Table/i })
      .click();
    await childPage.getByLabel('Room code').fill(rawCode);
    await childPage.getByRole('button', { name: 'Join Table' }).click();
    await expect(childPage.getByRole('region', { name: 'Crazy Eights lobby' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(adultPage.getByText('Sam')).toBeVisible({ timeout: 10_000 });

    await adultPage.getByRole('button', { name: 'Start Table' }).click();
    await expect(adultPage.getByRole('region', { name: 'Crazy Eights table' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(childPage.getByRole('region', { name: 'Crazy Eights table' })).toBeVisible({
      timeout: 15_000,
    });

    // Wait briefly for game_start banter, then assert ZERO adult-tier banter was emitted.
    await childPage.waitForTimeout(800);
    expect(receivedTiers.every((tier) => tier !== 'adult')).toBe(true);

    await adultCtx.close();
    await childCtx.close();
  });
});
