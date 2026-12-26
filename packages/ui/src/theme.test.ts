import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME_MODE,
  DEFAULT_THEME_NAME,
  DEFAULT_THEME_PREFERENCE,
  THEME_META_COLORS,
  applyThemeToDocument,
  getThemeMetaColor,
  isThemeMode,
  isThemeName,
  normalizeThemeName,
} from './index';

describe('ui theme helpers', () => {
  it('defines unified Warm Hearthside theme and mode defaults', () => {
    expect(DEFAULT_THEME_NAME).toBe('warm-hearthside');
    expect(DEFAULT_THEME_MODE).toBe('light');
    expect(DEFAULT_THEME_PREFERENCE).toEqual({
      theme: 'warm-hearthside',
      mode: 'light',
    });
  });

  it('validates theme names and migrates clean-minimal to warm-hearthside', () => {
    expect(isThemeName('warm-hearthside')).toBe(true);
    expect(isThemeName('clean-minimal')).toBe(false);
    expect(isThemeName('other')).toBe(false);
    expect(normalizeThemeName('clean-minimal')).toBe('warm-hearthside');
    expect(normalizeThemeName('warm-hearthside')).toBe('warm-hearthside');

    expect(isThemeMode('light')).toBe(true);
    expect(isThemeMode('dark')).toBe(true);
    expect(isThemeMode('auto')).toBe(false);
  });

  it('applies data-theme, data-mode, and dynamic theme-color meta tags across Light and Dark', () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);

    for (const mode of ['light', 'dark'] as const) {
      applyThemeToDocument({ theme: 'warm-hearthside', mode }, document.documentElement);
      expect(document.documentElement.dataset.theme).toBe('warm-hearthside');
      expect(document.documentElement.dataset.mode).toBe(mode);
      expect(meta.getAttribute('content')).toBe(THEME_META_COLORS['warm-hearthside'][mode]);
      expect(getThemeMetaColor({ theme: 'warm-hearthside', mode })).toBe(
        THEME_META_COLORS['warm-hearthside'][mode],
      );
    }

    meta.remove();
  });
});
