import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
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

interface ManifestEntry {
  readonly lineId: string;
  readonly characterId: string;
  readonly event: string;
  readonly tier: 'family' | 'adult';
}

const MANIFEST_PATH = resolve(import.meta.dirname, '../../../assets/audio/voices/manifest.json');
const MANIFEST_BY_LINE_ID = new Map<string, ManifestEntry>();
{
  const raw = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as { entries: ManifestEntry[] };
  for (const entry of raw.entries) {
    MANIFEST_BY_LINE_ID.set(entry.lineId, entry);
  }
}

interface LaunchTrackers {
  pageErrors: string[];
  consoleErrors: string[];
  voiceRequests: string[];
}

async function launchGuest(page: Page, width: number, height: number): Promise<LaunchTrackers> {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const voiceRequests: string[] = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const locUrl = msg.location().url;
    if (text.includes('502 (Bad Gateway)') || text.includes('ERR_CONNECTION_REFUSED')) {
      return;
    }
    if (
      text.includes('404 (Not Found)') &&
      (locUrl.includes('/assets/audio/voices/') || text.includes('/assets/audio/voices/'))
    ) {
      return;
    }
    consoleErrors.push(text);
  });
  page.on('request', (req) => {
    const url = req.url();
    if (/\/assets\/audio\/voices\/[^/]+\/[^/]+\.ogg$/i.test(url)) {
      voiceRequests.push(url);
    }
  });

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
  return { pageErrors, consoleErrors, voiceRequests };
}

function cardByHeading(page: Page, regionName: string, heading: string): Locator {
  return page
    .getByRole('region', { name: regionName })
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: heading, exact: true }) });
}

async function discardResumeIfVisible(page: Page): Promise<void> {
  const resume = page.getByTestId('setup-resume-banner');
  if (await resume.isVisible().catch(() => false)) {
    const discard = resume.getByRole('button', { name: 'Discard' });
    if (await discard.isVisible().catch(() => false)) {
      await discard.click();
    }
  }
}

async function returnToPlay(page: Page): Promise<void> {
  const exitBtn = page.getByRole('button', { name: /^Exit$|^← Play$|^Back to Play$/i }).first();
  if (await exitBtn.isVisible().catch(() => false)) {
    await exitBtn.click();
    await page.waitForTimeout(150);
  }
  const setupBtn = page.getByRole('button', { name: 'Setup', exact: true }).first();
  if (
    !(await page
      .getByRole('tablist', { name: /Game categories/i })
      .isVisible()
      .catch(() => false)) &&
    (await setupBtn.isVisible().catch(() => false))
  ) {
    await setupBtn.click();
    const backBtn = page.getByRole('button', { name: /← Play|Back to Play/i }).first();
    if (await backBtn.isVisible().catch(() => false)) {
      await backBtn.click();
    }
  }
  const playNav = page.getByRole('button', { name: 'Play', exact: true }).first();
  if (
    !(await page
      .getByRole('tablist', { name: /Game categories/i })
      .isVisible()
      .catch(() => false)) &&
    (await playNav.isVisible().catch(() => false))
  ) {
    await playNav.click();
  }
  await expect(page.getByRole('tablist', { name: /Game categories/i })).toBeVisible({
    timeout: 10000,
  });
}

function assertVoiceUrlInManifest(url: string): void {
  const match = /\/assets\/audio\/voices\/([^/]+)\/([^/]+)\.ogg$/i.exec(url);
  expect(match, `unexpected voice URL format: ${url}`).not.toBeNull();
  const [, characterId, lineId] = match!;
  const entry = MANIFEST_BY_LINE_ID.get(lineId!);
  expect(entry, `lineId "${lineId}" missing from manifest.json`).toBeDefined();
  expect(entry!.characterId, `character mismatch for ${lineId}`).toBe(characterId);
}

for (const vp of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test.describe(`Phase 46 Wonder Trail Pawns & Manifest Banter (${vp.name})`, () => {
    test('Wonder Trail piece picker maps slots across themes, enforces unique pawns & Pass & Play swap', async ({
      page,
    }) => {
      const { pageErrors, consoleErrors } = await launchGuest(page, vp.width, vp.height);

      await selectGameCategory(page, 'Board Games');
      await cardByHeading(page, 'Board Games', 'Wonder Trail').getByRole('button').first().click();
      await discardResumeIfVisible(page);
      await expect(page.getByTestId('wondertrail-setup')).toBeVisible();

      if (vp.width >= 1024) {
        const setupScroll = await page.evaluate(() => ({
          scrollH: document.documentElement.scrollHeight,
          clientH: document.documentElement.clientHeight,
        }));
        expect(
          setupScroll.scrollH,
          `Wonder Trail desktop setup scrollHeight (${setupScroll.scrollH}) > clientHeight (${setupScroll.clientH})`,
        ).toBeLessThanOrEqual(setupScroll.clientH + 1);
      }

      const picker = page.getByTestId('wondertrail-pawn-picker');
      await expect(picker).toBeVisible();

      // Select slot 2 (Gummy Bear) in Candy Kingdom.
      await picker.getByRole('button', { name: 'Gummy Bear', exact: true }).click();
      await expect(picker.getByRole('button', { name: 'Gummy Bear', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      // Switch theme to Enchanted Woodland -> slot 2 maps to Bear.
      await page.getByRole('button', { name: 'Enchanted Woodland', exact: true }).click();
      await expect(picker.getByRole('button', { name: 'Bear', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      // Switch theme to Starlight Spaceway -> slot 2 maps to Little Alien.
      await page.getByRole('button', { name: 'Starlight Spaceway', exact: true }).click();
      await expect(
        picker.getByRole('button', { name: 'Little Alien', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');

      // Launch Solo match & assert Seat 0 renders little_alien with distinct CPU pawns & 0px overflow.
      await page.getByRole('button', { name: 'Start Trail', exact: true }).click();
      await expect(page.getByTestId('wondertrail-board')).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId('trail-pawn-0')).toHaveAttribute(
        'data-pawn-id',
        'little_alien',
      );

      const pawnIds = await page
        .locator('[data-testid^="trail-pawn-"]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-pawn-id') ?? ''));
      expect(pawnIds.length).toBeGreaterThanOrEqual(2);
      expect(new Set(pawnIds).size, `duplicate pawns on board: ${pawnIds.join(',')}`).toBe(
        pawnIds.length,
      );

      const liveOverflow = await page.evaluate(() => ({
        x: document.documentElement.scrollWidth - window.innerWidth,
        y: document.documentElement.scrollHeight - window.innerHeight,
      }));
      expect(liveOverflow.x, 'Wonder Trail live horizontal overflow').toBeLessThanOrEqual(1);
      expect(liveOverflow.y, 'Wonder Trail live vertical overflow').toBeLessThanOrEqual(1);

      // Return to Setup -> Pass & Play unique swap check.
      await returnToPlay(page);
      await selectGameCategory(page, 'Board Games');
      await cardByHeading(page, 'Board Games', 'Wonder Trail').getByRole('button').first().click();
      await discardResumeIfVisible(page);
      await page.getByRole('tab', { name: /Pass & Play/i }).click();

      const seat1Group = page.getByRole('group', { name: 'Seat 1 pawn' });
      const seat2Group = page.getByRole('group', { name: 'Seat 2 pawn' });
      const seat2Initial = await seat2Group
        .locator('button[aria-pressed="true"]')
        .getAttribute('aria-label');
      expect(seat2Initial).toBeTruthy();

      // Clicking Seat 2's active pawn inside Seat 1 swaps the two cleanly.
      const pawnLabel = seat2Initial!.replace(/\s+for Seat 2$/, '');
      const seat1Target = seat1Group.getByRole('button', { name: `${pawnLabel} for Seat 1` });
      await expect(seat1Target).toHaveAttribute('data-taken-by', '2');
      await seat1Target.click();
      await expect(seat1Target).toHaveAttribute('aria-pressed', 'true');
      await expect(
        seat2Group.getByRole('button', { name: `${pawnLabel} for Seat 2` }),
      ).toHaveAttribute('aria-pressed', 'false');

      expect(consoleErrors, `console errors: ${consoleErrors.join('; ')}`).toEqual([]);
      expect(pageErrors, `page errors: ${pageErrors.join('; ')}`).toEqual([]);
    });

    test('Wonder Trail, Yacht Dice, Farkle, and Dominoes request manifest-backed .ogg banter anchored to CPU', async ({
      page,
    }) => {
      const { pageErrors, consoleErrors, voiceRequests } = await launchGuest(
        page,
        vp.width,
        vp.height,
      );

      // 1. Wonder Trail
      await selectGameCategory(page, 'Board Games');
      await cardByHeading(page, 'Board Games', 'Wonder Trail').getByRole('button').first().click();
      await discardResumeIfVisible(page);
      await page.getByRole('button', { name: 'Start Trail', exact: true }).click();
      await expect(page.getByTestId('wondertrail-board')).toBeVisible({ timeout: 10000 });
      await expect(page.locator('[data-banter-id]').first()).toBeVisible({ timeout: 5000 });
      await expect(page.locator('[data-anchor-seat]').first()).toBeVisible();
      await expect.poll(() => voiceRequests.length, { timeout: 5000 }).toBeGreaterThanOrEqual(1);
      const trailReqs = voiceRequests.length;
      for (const req of voiceRequests) assertVoiceUrlInManifest(req);

      // 2. Yacht Dice
      await returnToPlay(page);
      await selectGameCategory(page, 'Dice Games');
      await cardByHeading(page, 'Dice Games', 'Yacht Dice').getByRole('button').first().click();
      await discardResumeIfVisible(page);
      await page.getByRole('button', { name: /Start Game/i }).click();
      await expect(page.getByTestId('yacht-scorecard')).toBeVisible({ timeout: 10000 });
      await expect(page.locator('[data-banter-id]').first()).toBeVisible({ timeout: 5000 });
      await expect(page.locator('[data-anchor-seat]').first()).toBeVisible();
      await expect.poll(() => voiceRequests.length, { timeout: 5000 }).toBeGreaterThan(trailReqs);
      const yachtReqs = voiceRequests.length;

      // 3. Farkle
      await returnToPlay(page);
      await selectGameCategory(page, 'Dice Games');
      await cardByHeading(page, 'Dice Games', 'Farkle').getByRole('button').first().click();
      await discardResumeIfVisible(page);
      await page.getByRole('button', { name: /Start Game/i }).click();
      await expect(page.getByTestId('farkle-turn-pill')).toBeVisible({ timeout: 10000 });
      await expect(page.locator('[data-banter-id]').first()).toBeVisible({ timeout: 5000 });
      await expect(page.locator('[data-anchor-seat]').first()).toBeVisible();
      await expect.poll(() => voiceRequests.length, { timeout: 5000 }).toBeGreaterThan(yachtReqs);
      const farkleReqs = voiceRequests.length;

      // 4. Dominoes (human may open when holding the highest double; trigger one play if needed).
      await returnToPlay(page);
      await selectGameCategory(page, 'Board Games');
      await cardByHeading(page, 'Board Games', 'Dominoes').getByRole('button').first().click();
      await discardResumeIfVisible(page);
      await page.getByRole('button', { name: /Start Game/i }).click();
      await expect(page.locator('[data-testid^="domino-tile-"]').first()).toBeVisible({
        timeout: 10000,
      });
      await page.waitForTimeout(250);
      if (
        !(await page
          .locator('[data-banter-id]')
          .first()
          .isVisible()
          .catch(() => false))
      ) {
        const playable = page.locator('[data-testid^="domino-tile-"]:not([disabled])').first();
        if (await playable.isVisible().catch(() => false)) {
          await playable.click();
          const leftEnd = page.getByRole('button', { name: /Play.*left/i }).first();
          if (await leftEnd.isVisible({ timeout: 400 }).catch(() => false)) {
            await leftEnd.click();
          }
        }
      }
      await expect(page.locator('[data-banter-id]').first()).toBeVisible({ timeout: 8000 });
      await expect(page.locator('[data-anchor-seat]').first()).toBeVisible();
      await expect.poll(() => voiceRequests.length, { timeout: 5000 }).toBeGreaterThan(farkleReqs);

      for (const req of voiceRequests) {
        assertVoiceUrlInManifest(req);
      }

      expect(consoleErrors, `console errors: ${consoleErrors.join('; ')}`).toEqual([]);
      expect(pageErrors, `page errors: ${pageErrors.join('; ')}`).toEqual([]);
    });
  });
}
