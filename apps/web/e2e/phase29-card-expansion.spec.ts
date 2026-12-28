import { expect, test, type Page } from '@playwright/test';
import {
  auditAllFourThemeModes,
  completeOfflineOnboarding,
  expectNoSevereAxeViolations,
} from './helpers/shell';

const VIEWPORTS = [
  { name: 'mobile 390x844', width: 390, height: 844 },
  { name: 'desktop 1280x800', width: 1280, height: 800 },
] as const;

async function expectZeroOverflow(page: Page, label: string): Promise<void> {
  const layout = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    layout.scrollHeight,
    `${label}: vertical overflow (${layout.scrollHeight} > ${layout.innerHeight})`,
  ).toBeLessThanOrEqual(layout.innerHeight);
  expect(
    layout.scrollWidth,
    `${label}: horizontal overflow (${layout.scrollWidth} > ${layout.innerWidth})`,
  ).toBeLessThanOrEqual(layout.innerWidth);
}

test.describe('Phase 29 Card Room Expansion (Cribbage & Rummy 500)', () => {
  test('Cribbage Solo vs. CPU fits 0px overflow on mobile & desktop and passes WCAG AA', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Cribbage' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();

    await expect(page.getByTestId('cribbage-setup')).toBeVisible();
    const dealBtn = page.getByRole('button', { name: 'Deal Cards' });
    await dealBtn.scrollIntoViewIfNeeded();
    await dealBtn.click();

    await expect(page.getByRole('region', { name: 'Cribbage table' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId('cribbage-pegboard')).toBeVisible();
    await expect(page.getByTestId('cribbage-peg-count')).toContainText('Count: 0 / 31');

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expectZeroOverflow(page, `Cribbage ${vp.name}`);
    }
    await expectNoSevereAxeViolations(page, 'Cribbage table');
    await auditAllFourThemeModes(page, 'Cribbage table');
  });

  test('Rummy 500 Solo vs. CPU fits 0px overflow on mobile & desktop and passes WCAG AA', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__ = true;
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await completeOfflineOnboarding(page);

    await page
      .getByRole('region', { name: 'Card Games' })
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: 'Rummy 500' }) })
      .getByRole('button', { name: /Solo vs\. CPU/i })
      .click();

    await expect(page.getByTestId('rummy500-setup')).toBeVisible();
    await page.getByRole('button', { name: 'Off', exact: true }).click();
    await expect(page.getByRole('button', { name: /On \(25 pts\)/ })).toBeVisible();
    const dealBtn = page.getByRole('button', { name: 'Deal Cards' });
    await dealBtn.scrollIntoViewIfNeeded();
    await dealBtn.click();

    await expect(page.getByRole('region', { name: 'Rummy 500 table' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId('fanned-discard-pile')).toBeVisible();

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expectZeroOverflow(page, `Rummy 500 ${vp.name}`);
    }
    await expectNoSevereAxeViolations(page, 'Rummy 500 table');
    await auditAllFourThemeModes(page, 'Rummy 500 table');
  });
});
