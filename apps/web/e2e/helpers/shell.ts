import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export type ShellTab = 'Play' | 'Leaderboards' | 'Settings';

export const THEME_MODES = [
  {
    themeLabel: 'Warm Hearthside',
    modeLabel: 'Light',
    themeId: 'warm-hearthside',
    modeId: 'light',
    bodyBgRgb: 'rgb(250, 247, 242)',
  },
  {
    themeLabel: 'Warm Hearthside',
    modeLabel: 'Dark',
    themeId: 'warm-hearthside',
    modeId: 'dark',
    bodyBgRgb: 'rgb(28, 25, 23)',
  },
] as const;

export async function openSettingsTab(
  page: Page,
  tabName:
    | 'General & Appearance'
    | 'Card Decks & Tabletop'
    | 'Sound, Music & Voices'
    | 'Gameplay & Pacing'
    | 'Profile & Account',
): Promise<void> {
  const tab = page.getByRole('tab', { name: tabName });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

export async function selectGameCategory(
  page: Page,
  category: 'Card Games' | 'Word & Letter' | 'Logic & Grid' | 'All Games',
): Promise<void> {
  const tab = page.getByRole('tablist', { name: 'Game categories' }).getByRole('tab', {
    name: category,
    exact: true,
  });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

export async function completeOfflineOnboarding(page: Page, expectedName = 'Guest'): Promise<void> {
  const justPlay = page.getByRole('button', { name: 'Just Play (Offline)' });
  const welcomePlayer = page.getByText(`Welcome, ${expectedName}`);

  await expect(justPlay.or(welcomePlayer)).toBeVisible({ timeout: 15_000 });
  if (await justPlay.isVisible()) {
    await justPlay.click();
  }
  await expect(welcomePlayer).toBeVisible({ timeout: 15_000 });
}

export async function goToTab(page: Page, tab: ShellTab): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Primary' });
  const btn = nav.getByRole('button', { name: tab, exact: true });
  await btn.click();
  await expect(btn).toHaveAttribute('aria-current', 'page');
}

export async function expectNoSevereAxeViolations(page: Page, label: string): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations({ subtree: true })
        .filter((anim) => anim.effect?.getComputedTiming().iterations !== Infinity)
        .map((anim) => anim.finished),
    ),
  );
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const severe = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  const summary = severe
    .map(
      (v) =>
        `[${v.impact ?? 'unknown'}] ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`,
    )
    .join('\n');
  expect(severe, `${label} axe violations:\n${summary}`).toEqual([]);
}

export async function auditAllFourThemeModes(page: Page, labelPrefix: string): Promise<void> {
  const original = await page.evaluate(() => ({
    theme: document.documentElement.getAttribute('data-theme') ?? 'warm-hearthside',
    mode: document.documentElement.getAttribute('data-mode') ?? 'light',
  }));
  try {
    for (const variant of THEME_MODES) {
      await page.evaluate(
        ([theme, mode]) => {
          document.documentElement.setAttribute('data-theme', theme);
          document.documentElement.setAttribute('data-mode', mode);
        },
        [variant.themeId, variant.modeId],
      );
      await expect(page.locator('body')).toHaveCSS('background-color', variant.bodyBgRgb);
      await expectNoSevereAxeViolations(
        page,
        `${labelPrefix} (${variant.themeId}/${variant.modeId})`,
      );
    }
  } finally {
    await page.evaluate(
      ([theme, mode]) => {
        document.documentElement.setAttribute('data-theme', theme);
        document.documentElement.setAttribute('data-mode', mode);
      },
      [original.theme, original.mode],
    );
  }
}

export async function expectAllVisibleImagesLoaded(page: Page, label = 'page'): Promise<void> {
  await expect
    .poll(
      async () => {
        const images = await page.evaluate(() => {
          return Array.from(document.querySelectorAll('img')).map((img) => {
            const style = window.getComputedStyle(img);
            const rect = img.getBoundingClientRect();
            const visible =
              style.display !== 'none' &&
              style.visibility !== 'hidden' &&
              rect.width > 0 &&
              rect.height > 0;
            return {
              src: img.currentSrc || img.getAttribute('src') || '',
              visible,
              complete: img.complete,
              naturalWidth: img.naturalWidth,
            };
          });
        });

        const visibleImages = images.filter((img) => img.visible);
        return {
          hasVisibleImages: visibleImages.length > 0,
          broken: visibleImages.filter((img) => !img.complete || img.naturalWidth <= 0),
        };
      },
      {
        message: `Visible images on ${label} should load completely`,
        timeout: 5_000,
      },
    )
    .toEqual({ hasVisibleImages: true, broken: [] });
}

export async function launchStandardSudoku(
  page: Page,
  difficulty: 'Easy' | 'Medium' | 'Hard',
): Promise<void> {
  await selectGameCategory(page, 'Logic & Grid');
  const gamesRegion = page.getByRole('region', { name: 'Games' });
  const sudokuCard = gamesRegion
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Sudoku', exact: true }) });
  await sudokuCard.getByRole('button', { name: new RegExp(`^${difficulty}`) }).click();
}

export async function launchDailyEasy(page: Page): Promise<void> {
  const dailyRegion = page.getByRole('region', { name: 'Daily Puzzle' });
  const easyTierBtn = dailyRegion.getByRole('button', { name: /^Easy/ });
  if ((await easyTierBtn.getAttribute('aria-pressed')) !== 'true') {
    await easyTierBtn.click();
    await expect(easyTierBtn).toHaveAttribute('aria-pressed', 'true');
  }
  await dailyRegion.getByRole('button', { name: /^(Play|Resume|Replay) Daily \(Easy\)$/ }).click();
}

export async function ensureServiceWorkerReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    if ('serviceWorker' in navigator) {
      await navigator.serviceWorker.ready;
    }
  });
  const hasController = await page.evaluate(() => Boolean(navigator.serviceWorker?.controller));
  if (!hasController) {
    await page.reload();
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
  }
}
