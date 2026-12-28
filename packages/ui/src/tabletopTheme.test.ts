import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TABLETOP_THEME_PREFERENCE,
  applyTabletopThemeToDocument,
  isBoardThemeId,
  isCardBackId,
  isCardFaceStyleId,
  resolveActiveHoliday,
  resolveEffectiveCardBack,
} from './tabletopTheme';

describe('tabletopTheme', () => {
  it('resolves all 7 seasonal/holiday calendar windows in auto mode', () => {
    expect(resolveActiveHoliday(new Date(2026, 11, 23), 'auto')).toBe('winter_holidays');
    expect(resolveActiveHoliday(new Date(2026, 0, 3), 'auto')).toBe('new_year');
    expect(resolveActiveHoliday(new Date(2026, 1, 14), 'auto')).toBe('valentines');
    expect(resolveActiveHoliday(new Date(2026, 2, 25), 'auto')).toBe('spring');
    expect(resolveActiveHoliday(new Date(2026, 3, 10), 'auto')).toBe('spring');
    expect(resolveActiveHoliday(new Date(2026, 5, 30), 'auto')).toBe('summer_fourth');
    expect(resolveActiveHoliday(new Date(2026, 6, 4), 'auto')).toBe('summer_fourth');
    expect(resolveActiveHoliday(new Date(2026, 9, 31), 'auto')).toBe('halloween');
    expect(resolveActiveHoliday(new Date(2026, 10, 15), 'auto')).toBe('autumn');
  });

  it('returns null on non-holiday dates in auto mode', () => {
    expect(resolveActiveHoliday(new Date(2026, 4, 15), 'auto')).toBeNull();
    expect(resolveActiveHoliday(new Date(2026, 7, 20), 'auto')).toBeNull();
    expect(resolveActiveHoliday(new Date(2026, 8, 10), 'auto')).toBeNull();
  });

  it('respects off and explicit holiday override modes', () => {
    expect(resolveActiveHoliday(new Date(2026, 11, 25), 'off')).toBeNull();
    expect(resolveActiveHoliday(new Date(2026, 4, 15), 'halloween')).toBe('halloween');
    expect(resolveActiveHoliday(new Date(2026, 4, 15), 'winter_holidays')).toBe('winter_holidays');
  });

  it('preserves explicit card back choices and validates Woodland Cozy & Retro Arcade IDs', () => {
    expect(resolveEffectiveCardBack('midnight_star')).toBe('midnight_star');
    expect(resolveEffectiveCardBack('holiday_seasonal')).toBe('holiday_seasonal');
    expect(resolveEffectiveCardBack('woodland_quilt')).toBe('woodland_quilt');
    expect(resolveEffectiveCardBack('arcade_cabinet')).toBe('arcade_cabinet');
    expect(isCardBackId('woodland_quilt')).toBe(true);
    expect(isCardBackId('arcade_cabinet')).toBe(true);
    expect(isCardFaceStyleId('woodland_cozy')).toBe(true);
    expect(isCardFaceStyleId('retro_arcade')).toBe(true);
  });

  it('applies Woodland Cozy and Retro Arcade dataset attributes to root element', () => {
    const root = document.createElement('div');
    applyTabletopThemeToDocument(
      {
        ...DEFAULT_TABLETOP_THEME_PREFERENCE,
        cardBack: 'woodland_quilt',
        cardFaceStyle: 'woodland_cozy',
      },
      root,
      new Date(2026, 4, 15),
    );
    expect(root.dataset.cardBack).toBe('woodland_quilt');
    expect(root.dataset.cardFace).toBe('woodland_cozy');

    applyTabletopThemeToDocument(
      {
        ...DEFAULT_TABLETOP_THEME_PREFERENCE,
        cardBack: 'arcade_cabinet',
        cardFaceStyle: 'retro_arcade',
      },
      root,
      new Date(2026, 4, 15),
    );
    expect(root.dataset.cardBack).toBe('arcade_cabinet');
    expect(root.dataset.cardFace).toBe('retro_arcade');
  });

  it('applies dataset attributes to root element and clears holidayTheme when inactive', () => {
    const root = document.createElement('div');
    const holiday = applyTabletopThemeToDocument(
      {
        ...DEFAULT_TABLETOP_THEME_PREFERENCE,
        tableTheme: 'navy_linen',
        cardBack: 'midnight_star',
        cardFaceStyle: 'crisp',
        holidayThemeMode: 'auto',
      },
      root,
      new Date(2026, 9, 28),
    );
    expect(holiday).toBe('halloween');
    expect(root.dataset.tableTheme).toBe('navy_linen');
    expect(root.dataset.cardBack).toBe('midnight_star');
    expect(root.dataset.cardFace).toBe('crisp');
    expect(root.dataset.holidayTheme).toBe('halloween');

    const cleared = applyTabletopThemeToDocument(
      { ...DEFAULT_TABLETOP_THEME_PREFERENCE, holidayThemeMode: 'off' },
      root,
      new Date(2026, 9, 28),
    );
    expect(cleared).toBeNull();
    expect(root.dataset.holidayTheme).toBeUndefined();
  });

  it('validates and applies board surface theme dataset attributes', () => {
    expect(isBoardThemeId('classic_walnut')).toBe(true);
    expect(isBoardThemeId('warm_birch')).toBe(true);
    expect(isBoardThemeId('green_parlor_felt')).toBe(true);
    expect(isBoardThemeId('marble')).toBe(false);

    const root = document.createElement('div');
    applyTabletopThemeToDocument(
      { ...DEFAULT_TABLETOP_THEME_PREFERENCE, boardTheme: 'warm_birch' },
      root,
      new Date(2026, 4, 15),
    );
    expect(root.dataset.boardTheme).toBe('warm_birch');

    applyTabletopThemeToDocument(
      { ...DEFAULT_TABLETOP_THEME_PREFERENCE, boardTheme: 'green_parlor_felt' },
      root,
      new Date(2026, 4, 15),
    );
    expect(root.dataset.boardTheme).toBe('green_parlor_felt');
  });
});
