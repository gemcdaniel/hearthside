export type ThemeId = 'warm-hearthside';
export type ColorMode = 'light' | 'dark';

export const CHARACTER_AVATAR_IDS = [
  'bear',
  'bunny',
  'cat',
  'fox',
  'hedgehog',
  'otter',
  'owl',
  'panda',
  'pup',
  'squirrel',
] as const;

export type CharacterAvatarId = (typeof CHARACTER_AVATAR_IDS)[number];

export const LEGACY_AVATAR_IDS = ['hearth', 'star', 'leaf', 'compass', 'gem', 'sun'] as const;

export type LegacyAvatarId = (typeof LEGACY_AVATAR_IDS)[number];

export type AvatarId = CharacterAvatarId | LegacyAvatarId;

export const AVATAR_IDS: readonly AvatarId[] = [...CHARACTER_AVATAR_IDS, ...LEGACY_AVATAR_IDS];

export const AVATAR_LABELS: Readonly<Record<AvatarId, string>> = {
  bear: 'Bear',
  bunny: 'Bunny',
  cat: 'Cat',
  fox: 'Fox',
  hedgehog: 'Hedgehog',
  otter: 'Otter',
  owl: 'Owl',
  panda: 'Panda',
  pup: 'Pup',
  squirrel: 'Squirrel',
  hearth: 'Hearth',
  star: 'Star',
  leaf: 'Leaf',
  compass: 'Compass',
  gem: 'Gem',
  sun: 'Sun',
};

export type ProfileAccentId = 'cobalt' | 'terracotta' | 'forest' | 'plum' | 'amber' | 'teal';

export const PROFILE_ACCENT_IDS: readonly ProfileAccentId[] = [
  'cobalt',
  'terracotta',
  'forest',
  'plum',
  'amber',
  'teal',
];

export type AvatarSource = 'google' | 'preset';
export type UserRole = 'admin' | 'member';
export type UserStatus = 'approved' | 'pending' | 'denied';

export interface Profile {
  readonly id: string;
  readonly name: string;
  readonly avatarId: AvatarId;
  readonly accentColor: ProfileAccentId;
  readonly createdAt: string;
  /** v3.0.0 account fields (D64). */
  readonly email?: string;
  readonly role?: UserRole;
  readonly status?: UserStatus;
  readonly avatarSource?: AvatarSource;
  readonly avatarUrl?: string;
  readonly isGuest?: boolean;
  /** Optional Phase 4+ linked server household profile ID (omitted for local-only profiles). */
  readonly remoteProfileId?: string;
  /** Optional Phase 4+ linked server household ID. */
  readonly householdId?: string;
  /** True when marked as a child account (D9/D64). */
  readonly isChild?: boolean;
  /** @deprecated Legacy v2 friends visibility flag kept optional during migration. */
  readonly friendsVisible?: boolean;
}

export interface SudokuProfileSettings {
  /** Highlight cells sharing the same digit in a row, column, or 3x3 box (D21, default ON). */
  readonly flagDuplicateConflicts: boolean;
  /** Highlight entries that disagree with the unique solution even without a peer duplicate (D21, default OFF). */
  readonly flagWrongValues: boolean;
  /** Subtly emphasize candidate notes matching the selected cell's digit (default ON). */
  readonly highlightMatchingNotes: boolean;
}

export interface ProfileSettings {
  readonly theme: ThemeId;
  readonly mode: ColorMode;
  readonly reducedMotion?: boolean;
  readonly sfxEnabled: boolean;
  readonly sfxVolume: number;
  readonly musicEnabled: boolean;
  readonly musicVolume: number;
  readonly sudoku: SudokuProfileSettings;
  /** Optional per-game non-audio settings keyed by gameId (D55). */
  readonly gameSettings?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

export function getGameSettingsSection(
  settings: ProfileSettings,
  gameId: string,
): Readonly<Record<string, unknown>> {
  const section = settings.gameSettings?.[gameId];
  return section ?? {};
}

export function updateGameSettings(
  settings: ProfileSettings,
  gameId: string,
  patch: Readonly<Record<string, unknown>>,
): ProfileSettings {
  const prevSection = settings.gameSettings?.[gameId] ?? {};
  const nextSection: Record<string, unknown> = { ...prevSection, ...patch };
  return {
    ...settings,
    gameSettings: {
      ...(settings.gameSettings ?? {}),
      [gameId]: nextSection,
    },
  };
}

export const DEFAULT_SUDOKU_SETTINGS: SudokuProfileSettings = {
  flagDuplicateConflicts: true,
  flagWrongValues: false,
  highlightMatchingNotes: true,
};

export function createDefaultProfileSettings(mode: ColorMode = 'light'): ProfileSettings {
  return {
    theme: 'warm-hearthside',
    mode,
    reducedMotion: false,
    sfxEnabled: true,
    sfxVolume: 0.7,
    musicEnabled: false,
    musicVolume: 0.4,
    sudoku: { ...DEFAULT_SUDOKU_SETTINGS },
  };
}

export function normalizeThemeId(value: unknown): ThemeId {
  void value;
  return 'warm-hearthside';
}

export function isThemeId(value: unknown): value is ThemeId {
  return value === 'warm-hearthside';
}

export function isColorMode(value: unknown): value is ColorMode {
  return value === 'light' || value === 'dark';
}

export function isCharacterAvatarId(value: unknown): value is CharacterAvatarId {
  return typeof value === 'string' && (CHARACTER_AVATAR_IDS as readonly string[]).includes(value);
}

export function isAvatarId(value: unknown): value is AvatarId {
  return typeof value === 'string' && (AVATAR_IDS as readonly string[]).includes(value);
}

export function isProfileAccentId(value: unknown): value is ProfileAccentId {
  return typeof value === 'string' && (PROFILE_ACCENT_IDS as readonly string[]).includes(value);
}
