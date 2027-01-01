import {
  getGameSettingsSection,
  type AvatarId,
  type ProfileAccentId,
  type ProfileSettings,
} from '@hearthside/game-core';
import {
  DEFAULT_TABLETOP_THEME_PREFERENCE,
  isBoardThemeId,
  isCardBackId,
  isCardFaceStyleId,
  isHolidayThemeMode,
  isTableThemeId,
  type BoardThemeId,
  type CardBackId,
  type CardFaceStyleId,
  type HolidayThemeMode,
  type TableThemeId,
} from '@hearthside/ui';

export type Suit = 'C' | 'D' | 'H' | 'S';
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
  readonly rank: Rank;
  readonly suit: Suit;
  readonly joker?: 'red' | 'black';
}

export type CardSize = 'sm' | 'md' | 'lg';

export type CharacterId =
  'zorp' | 'pip' | 'aurelia' | 'barnaby' | 'nana_ruth' | 'leo' | 'captain_sal' | 'maya';

export type Expression = 'idle' | 'thinking' | 'happy' | 'shocked' | 'celebrating';

export type CpuDifficulty = 'easy' | 'medium' | 'hard';

export interface CpuCharacterMeta {
  readonly id: CharacterId;
  readonly name: string;
  readonly species: string;
  readonly playstyleLabel: string;
  readonly tagline: string;
  readonly spriteUrl: string;
}

export interface SeatDisplayInfo {
  readonly seatIndex: number;
  readonly kind: 'cpu' | 'human';
  readonly displayName: string;
  readonly cardCount: number;
  readonly isActiveTurn?: boolean;
  readonly expression?: Expression;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
  readonly avatarId?: AvatarId;
  readonly avatarUrl?: string | null;
  readonly accentColor?: ProfileAccentId;
  readonly statusLabel?: string;
  readonly connected?: boolean;
  readonly disconnectedAt?: string;
  readonly canHostTakeover?: boolean;
}

export type BanterTier = 'family' | 'adult';
export type CpuSpeed = 'slow' | 'normal' | 'fast';

export interface BanterMessage {
  readonly id: string;
  readonly seatIndex: number;
  readonly characterId: CharacterId;
  readonly line: string;
  readonly expression: Expression;
  readonly lineId?: string;
  readonly tier?: BanterTier;
  readonly durationMs?: number;
  readonly speakerName?: string;
}

export type OpponentSlotSelection = CharacterId | 'random';

export interface TableSetupConfig {
  readonly opponentCount: number;
  readonly difficulty: CpuDifficulty;
  readonly opponents: readonly OpponentSlotSelection[];
}

export const CARD_GAMES_SETTINGS_KEY = 'cards';

export type HolidayMusicMode = 'auto' | 'off';
export type AmbientTrackId =
  'fireside_acoustic' | 'evening_lounge' | 'cabin_jazz' | 'rainy_parlor' | 'parlor_ragtime';
export type TapToConfirmMode = 'auto' | 'on' | 'off';

export interface AmbientTrackOption {
  readonly id: AmbientTrackId;
  readonly label: string;
  readonly description: string;
}

export const AMBIENT_TRACK_OPTIONS: readonly AmbientTrackOption[] = [
  {
    id: 'fireside_acoustic',
    label: 'Fireside Acoustic',
    description: 'Warm plucked acoustic arpeggios (3/4 feel)',
  },
  {
    id: 'evening_lounge',
    label: 'Evening Lounge',
    description: 'Smooth electric-piano jazz chords & soft brush',
  },
  {
    id: 'cabin_jazz',
    label: 'Cabin Jazz',
    description: 'Upbeat walking upright bass & Rhodes comping',
  },
  {
    id: 'rainy_parlor',
    label: 'Rainy Parlor',
    description: 'Mellow felt-piano nocturne',
  },
  {
    id: 'parlor_ragtime',
    label: 'Parlor Ragtime',
    description: 'Playful, bouncy vintage card-parlor motif',
  },
];

export function isAmbientTrackId(value: unknown): value is AmbientTrackId {
  return (
    value === 'fireside_acoustic' ||
    value === 'evening_lounge' ||
    value === 'cabin_jazz' ||
    value === 'rainy_parlor' ||
    value === 'parlor_ragtime'
  );
}

export type MusicTrackSelection = 'auto' | AmbientTrackId;
export type BanterFrequency = 'off' | 'rare' | 'normal' | 'chatty';

export interface BanterFrequencyOption {
  readonly id: BanterFrequency;
  readonly label: string;
}

export const BANTER_FREQUENCY_OPTIONS: readonly BanterFrequencyOption[] = [
  { id: 'off', label: 'Off' },
  { id: 'rare', label: 'Rare (every ~7–10 turns)' },
  { id: 'normal', label: 'Normal (every ~4–6 turns)' },
  { id: 'chatty', label: 'Chatty (every ~1–2 turns)' },
];

export function isBanterFrequency(value: unknown): value is BanterFrequency {
  return value === 'off' || value === 'rare' || value === 'normal' || value === 'chatty';
}

export interface CardGamesSettings {
  readonly cpuBanterEnabled: boolean;
  readonly banterFrequency: BanterFrequency;
  readonly tableTheme: TableThemeId;
  readonly boardTheme: BoardThemeId;
  readonly cardBack: CardBackId;
  readonly cardFaceStyle: CardFaceStyleId;
  readonly fourColorDeck: boolean;
  readonly holidayThemeMode: HolidayThemeMode;
  readonly holidayMusicMode: HolidayMusicMode;
  readonly ambientTrack: AmbientTrackId;
  readonly cpuSpeed: CpuSpeed;
  readonly tieSpeedToBanter: boolean;
  readonly voiceEnabled: boolean;
  readonly voiceVolume: number; // 0..1
  readonly captionsEnabled: boolean;
  readonly adultBanter: boolean;
  readonly tapToConfirm: TapToConfirmMode;
}

export const DEFAULT_CARD_GAMES_SETTINGS: CardGamesSettings = {
  cpuBanterEnabled: true,
  banterFrequency: 'normal',
  tableTheme: DEFAULT_TABLETOP_THEME_PREFERENCE.tableTheme,
  boardTheme: DEFAULT_TABLETOP_THEME_PREFERENCE.boardTheme ?? 'classic_walnut',
  cardBack: DEFAULT_TABLETOP_THEME_PREFERENCE.cardBack,
  cardFaceStyle: DEFAULT_TABLETOP_THEME_PREFERENCE.cardFaceStyle,
  fourColorDeck: false,
  holidayThemeMode: DEFAULT_TABLETOP_THEME_PREFERENCE.holidayThemeMode,
  holidayMusicMode: 'auto',
  ambientTrack: 'fireside_acoustic',
  cpuSpeed: 'normal',
  tieSpeedToBanter: true,
  voiceEnabled: true,
  voiceVolume: 0.85,
  captionsEnabled: true,
  adultBanter: false,
  tapToConfirm: 'auto',
};

export function getCardGamesSettings(settings: ProfileSettings): CardGamesSettings {
  const section = getGameSettingsSection(settings, CARD_GAMES_SETTINGS_KEY);
  const rawBanter = section['cpuBanterEnabled'];
  const rawBanterFreq = section['banterFrequency'];
  const rawTable = section['tableTheme'];
  const rawBoard = section['boardTheme'];
  const rawBack = section['cardBack'];
  const rawFace = section['cardFaceStyle'];
  const rawFourColor = section['fourColorDeck'];
  const rawHoliday = section['holidayThemeMode'];
  const rawHolidayMusic = section['holidayMusicMode'];
  const rawAmbient = section['ambientTrack'];
  const rawCpuSpeed = section['cpuSpeed'];
  const rawTieSpeed = section['tieSpeedToBanter'];
  const rawVoiceEnabled = section['voiceEnabled'];
  const rawVoiceVol = section['voiceVolume'];
  const rawCaptions = section['captionsEnabled'];
  const rawAdult = section['adultBanter'];
  const rawTapToConfirm = section['tapToConfirm'];
  const legacyBanterEnabled =
    typeof rawBanter === 'boolean' ? rawBanter : DEFAULT_CARD_GAMES_SETTINGS.cpuBanterEnabled;
  const banterFrequency: BanterFrequency = isBanterFrequency(rawBanterFreq)
    ? rawBanterFreq
    : legacyBanterEnabled
      ? DEFAULT_CARD_GAMES_SETTINGS.banterFrequency
      : 'off';

  return {
    cpuBanterEnabled: banterFrequency !== 'off',
    banterFrequency,
    tableTheme: isTableThemeId(rawTable) ? rawTable : DEFAULT_CARD_GAMES_SETTINGS.tableTheme,
    boardTheme: isBoardThemeId(rawBoard) ? rawBoard : DEFAULT_CARD_GAMES_SETTINGS.boardTheme,
    cardBack: isCardBackId(rawBack) ? rawBack : DEFAULT_CARD_GAMES_SETTINGS.cardBack,
    cardFaceStyle: isCardFaceStyleId(rawFace) ? rawFace : DEFAULT_CARD_GAMES_SETTINGS.cardFaceStyle,
    fourColorDeck:
      typeof rawFourColor === 'boolean' ? rawFourColor : DEFAULT_CARD_GAMES_SETTINGS.fourColorDeck,
    holidayThemeMode: isHolidayThemeMode(rawHoliday)
      ? rawHoliday
      : DEFAULT_CARD_GAMES_SETTINGS.holidayThemeMode,
    holidayMusicMode:
      rawHolidayMusic === 'auto' || rawHolidayMusic === 'off'
        ? rawHolidayMusic
        : DEFAULT_CARD_GAMES_SETTINGS.holidayMusicMode,
    ambientTrack: isAmbientTrackId(rawAmbient)
      ? rawAmbient
      : DEFAULT_CARD_GAMES_SETTINGS.ambientTrack,
    cpuSpeed:
      rawCpuSpeed === 'slow' || rawCpuSpeed === 'normal' || rawCpuSpeed === 'fast'
        ? rawCpuSpeed
        : DEFAULT_CARD_GAMES_SETTINGS.cpuSpeed,
    tieSpeedToBanter:
      typeof rawTieSpeed === 'boolean' ? rawTieSpeed : DEFAULT_CARD_GAMES_SETTINGS.tieSpeedToBanter,
    voiceEnabled:
      typeof rawVoiceEnabled === 'boolean'
        ? rawVoiceEnabled
        : DEFAULT_CARD_GAMES_SETTINGS.voiceEnabled,
    voiceVolume:
      typeof rawVoiceVol === 'number' && Number.isFinite(rawVoiceVol)
        ? Math.max(0, Math.min(1, rawVoiceVol))
        : DEFAULT_CARD_GAMES_SETTINGS.voiceVolume,
    captionsEnabled:
      typeof rawCaptions === 'boolean' ? rawCaptions : DEFAULT_CARD_GAMES_SETTINGS.captionsEnabled,
    adultBanter: typeof rawAdult === 'boolean' ? rawAdult : DEFAULT_CARD_GAMES_SETTINGS.adultBanter,
    tapToConfirm:
      rawTapToConfirm === 'auto' || rawTapToConfirm === 'on' || rawTapToConfirm === 'off'
        ? rawTapToConfirm
        : DEFAULT_CARD_GAMES_SETTINGS.tapToConfirm,
  };
}

export const SUIT_NAMES: Readonly<Record<Suit, string>> = {
  C: 'Clubs',
  D: 'Diamonds',
  H: 'Hearts',
  S: 'Spades',
};

export const RANK_LABELS: Readonly<Record<Rank, string>> = {
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
};

export const RANK_NAMES: Readonly<Record<Rank, string>> = {
  2: 'Two',
  3: 'Three',
  4: 'Four',
  5: 'Five',
  6: 'Six',
  7: 'Seven',
  8: 'Eight',
  9: 'Nine',
  10: 'Ten',
  11: 'Jack',
  12: 'Queen',
  13: 'King',
  14: 'Ace',
};

export function isJokerCard(card: Card): boolean {
  return Boolean(card.joker);
}

export function isRedSuit(suit: Suit): boolean {
  return suit === 'H' || suit === 'D';
}

export function formatCardCode(card: Card): string {
  if (card.joker) {
    return card.joker === 'red' ? 'JKR' : 'JKB';
  }
  return `${RANK_LABELS[card.rank]}${card.suit}`;
}

export function formatCardLabel(card: Card): string {
  if (card.joker) {
    return card.joker === 'red' ? 'Red Joker' : 'Black Joker';
  }
  return `${RANK_NAMES[card.rank]} of ${SUIT_NAMES[card.suit]}`;
}

export function parseCardCode(code: string): Card | null {
  const trimmed = code.trim().toUpperCase();
  if (trimmed === 'JKR') {
    return { rank: 14, suit: 'H', joker: 'red' };
  }
  if (trimmed === 'JKB') {
    return { rank: 14, suit: 'S', joker: 'black' };
  }
  if (trimmed.length < 2 || trimmed.length > 3) {
    return null;
  }
  const suitChar = trimmed[trimmed.length - 1];
  if (suitChar !== 'C' && suitChar !== 'D' && suitChar !== 'H' && suitChar !== 'S') {
    return null;
  }
  const rankToken = trimmed.slice(0, -1);
  let rank: Rank;
  switch (rankToken) {
    case '2':
      rank = 2;
      break;
    case '3':
      rank = 3;
      break;
    case '4':
      rank = 4;
      break;
    case '5':
      rank = 5;
      break;
    case '6':
      rank = 6;
      break;
    case '7':
      rank = 7;
      break;
    case '8':
      rank = 8;
      break;
    case '9':
      rank = 9;
      break;
    case '10':
    case 'T':
      rank = 10;
      break;
    case 'J':
      rank = 11;
      break;
    case 'Q':
      rank = 12;
      break;
    case 'K':
      rank = 13;
      break;
    case 'A':
      rank = 14;
      break;
    default:
      return null;
  }
  return { rank, suit: suitChar };
}
