export type TableThemeId = 'classic_felt' | 'navy_linen' | 'warm_terracotta' | 'cabin_wood';
export type BoardThemeId = 'classic_walnut' | 'warm_birch' | 'green_parlor_felt';
export type CardBackId =
  | 'botanical'
  | 'geometric_quilt'
  | 'midnight_star'
  | 'holiday_seasonal'
  | 'woodland_quilt'
  | 'arcade_cabinet';
export type CardFaceStyleId =
  | 'classic'
  | 'crisp'
  | 'classic_ivory'
  | 'crisp_contrast'
  | 'royal_hearth'
  | 'midnight_gilded'
  | 'woodland_cozy'
  | 'retro_arcade';
export type HolidayId =
  | 'winter_holidays'
  | 'new_year'
  | 'valentines'
  | 'spring'
  | 'summer_fourth'
  | 'halloween'
  | 'autumn';
export type HolidayThemeMode = 'auto' | 'off' | HolidayId;

export interface TabletopThemePreference {
  readonly tableTheme: TableThemeId;
  readonly boardTheme?: BoardThemeId;
  readonly cardBack: CardBackId;
  readonly cardFaceStyle: CardFaceStyleId;
  readonly fourColorDeck?: boolean;
  readonly holidayThemeMode: HolidayThemeMode;
}

export interface TabletopOption<T extends string> {
  readonly id: T;
  readonly label: string;
}

export const TABLE_THEME_OPTIONS: readonly TabletopOption<TableThemeId>[] = [
  { id: 'classic_felt', label: 'Classic Felt' },
  { id: 'navy_linen', label: 'Navy Linen' },
  { id: 'warm_terracotta', label: 'Warm Terracotta' },
  { id: 'cabin_wood', label: 'Cabin Wood' },
];

export const BOARD_THEME_OPTIONS: readonly TabletopOption<BoardThemeId>[] = [
  { id: 'classic_walnut', label: 'Classic Walnut' },
  { id: 'warm_birch', label: 'Warm Birch' },
  { id: 'green_parlor_felt', label: 'Green Parlor Felt' },
];

export const CARD_BACK_OPTIONS: readonly TabletopOption<CardBackId>[] = [
  { id: 'botanical', label: 'Botanical' },
  { id: 'geometric_quilt', label: 'Geometric Quilt' },
  { id: 'midnight_star', label: 'Midnight Star' },
  { id: 'holiday_seasonal', label: 'Holiday Seasonal' },
  { id: 'woodland_quilt', label: 'Woodland Quilt' },
  { id: 'arcade_cabinet', label: 'Arcade Cabinet' },
];

export const CARD_FACE_OPTIONS: readonly TabletopOption<CardFaceStyleId>[] = [
  { id: 'classic_ivory', label: 'Classic Ivory' },
  { id: 'crisp_contrast', label: 'Crisp High-Contrast' },
  { id: 'royal_hearth', label: 'Royal Hearth' },
  { id: 'midnight_gilded', label: 'Midnight Gilded' },
  { id: 'woodland_cozy', label: 'Woodland Cozy' },
  { id: 'retro_arcade', label: 'Retro Arcade' },
];

export const HOLIDAY_OPTIONS: readonly TabletopOption<HolidayId>[] = [
  { id: 'winter_holidays', label: 'Winter Holidays' },
  { id: 'new_year', label: 'New Year' },
  { id: 'valentines', label: "Valentine's" },
  { id: 'spring', label: 'Spring' },
  { id: 'summer_fourth', label: 'Summer / 4th' },
  { id: 'halloween', label: 'Halloween' },
  { id: 'autumn', label: 'Autumn' },
];

export const HOLIDAY_LABELS: Readonly<Record<HolidayId, string>> = {
  winter_holidays: 'Winter Holidays',
  new_year: 'New Year',
  valentines: "Valentine's",
  spring: 'Spring',
  summer_fourth: 'Summer / 4th',
  halloween: 'Halloween',
  autumn: 'Autumn',
};

export const DEFAULT_TABLETOP_THEME_PREFERENCE: TabletopThemePreference = {
  tableTheme: 'classic_felt',
  boardTheme: 'classic_walnut',
  cardBack: 'botanical',
  cardFaceStyle: 'classic',
  fourColorDeck: false,
  holidayThemeMode: 'auto',
};

export function isBoardThemeId(value: unknown): value is BoardThemeId {
  return value === 'classic_walnut' || value === 'warm_birch' || value === 'green_parlor_felt';
}

export function isTableThemeId(value: unknown): value is TableThemeId {
  return (
    value === 'classic_felt' ||
    value === 'navy_linen' ||
    value === 'warm_terracotta' ||
    value === 'cabin_wood'
  );
}

export function isCardBackId(value: unknown): value is CardBackId {
  return (
    value === 'botanical' ||
    value === 'geometric_quilt' ||
    value === 'midnight_star' ||
    value === 'holiday_seasonal' ||
    value === 'woodland_quilt' ||
    value === 'arcade_cabinet'
  );
}

export function isCardFaceStyleId(value: unknown): value is CardFaceStyleId {
  return (
    value === 'classic' ||
    value === 'crisp' ||
    value === 'classic_ivory' ||
    value === 'crisp_contrast' ||
    value === 'royal_hearth' ||
    value === 'midnight_gilded' ||
    value === 'woodland_cozy' ||
    value === 'retro_arcade'
  );
}

export function isHolidayId(value: unknown): value is HolidayId {
  return (
    value === 'winter_holidays' ||
    value === 'new_year' ||
    value === 'valentines' ||
    value === 'spring' ||
    value === 'summer_fourth' ||
    value === 'halloween' ||
    value === 'autumn'
  );
}

export function isHolidayThemeMode(value: unknown): value is HolidayThemeMode {
  return value === 'auto' || value === 'off' || isHolidayId(value);
}

/**
 * Pure seasonal/holiday detector using the caller's local calendar date.
 * Zero network calls, deterministic for testing.
 */
export function resolveActiveHoliday(
  date: Date = new Date(),
  mode: HolidayThemeMode = 'auto',
): HolidayId | null {
  if (mode === 'off') {
    return null;
  }
  if (mode !== 'auto') {
    return mode;
  }

  const month = date.getMonth() + 1; // 1..12
  const day = date.getDate(); // 1..31

  if (month === 12) {
    return 'winter_holidays';
  }
  if (month === 1 && day <= 7) {
    return 'new_year';
  }
  if (month === 2 && day >= 10 && day <= 16) {
    return 'valentines';
  }
  if ((month === 3 && day >= 20) || (month === 4 && day <= 20)) {
    return 'spring';
  }
  if ((month === 6 && day >= 28) || (month === 7 && day <= 7)) {
    return 'summer_fourth';
  }
  if (month === 10 && day >= 15) {
    return 'halloween';
  }
  if (month === 11 && day <= 28) {
    return 'autumn';
  }
  return null;
}

export function resolveEffectiveCardBack(cardBack: CardBackId): CardBackId {
  return cardBack;
}

export function applyTabletopThemeToDocument(
  preference: TabletopThemePreference,
  root: HTMLElement | undefined = typeof document !== 'undefined'
    ? document.documentElement
    : undefined,
  now: Date = new Date(),
): HolidayId | null {
  const activeHoliday = resolveActiveHoliday(now, preference.holidayThemeMode);
  if (!root) {
    return activeHoliday;
  }
  root.dataset.tableTheme = preference.tableTheme;
  root.dataset.boardTheme = preference.boardTheme ?? 'classic_walnut';
  root.dataset.cardBack = preference.cardBack;
  root.dataset.cardFace = preference.cardFaceStyle;
  root.dataset.fourColorDeck = preference.fourColorDeck ? 'true' : 'false';
  if (activeHoliday) {
    root.dataset.holidayTheme = activeHoliday;
  } else {
    delete root.dataset.holidayTheme;
  }
  return activeHoliday;
}
