import type { WordsearchDifficulty, WordsearchPlayType, WordsearchThemeInfo } from './types';

export const WORDSEARCH_ENGINE_VERSION = '1.0.0';

export const WORDSEARCH_DIFFICULTIES: readonly WordsearchDifficulty[] = ['easy', 'medium', 'hard'];

export const WORDSEARCH_THEMES: readonly WordsearchThemeInfo[] = [
  { id: 'animals', name: 'Animals', wordCount: 40 },
  { id: 'kitchen', name: 'Kitchen', wordCount: 40 },
  { id: 'space', name: 'Space', wordCount: 40 },
  { id: 'nature', name: 'Nature', wordCount: 40 },
  { id: 'sports', name: 'Sports', wordCount: 40 },
  { id: 'ocean', name: 'Ocean', wordCount: 40 },
  { id: 'music', name: 'Music', wordCount: 40 },
  { id: 'seasons', name: 'Seasons', wordCount: 40 },
  { id: 'home', name: 'Home', wordCount: 40 },
  { id: 'travel', name: 'Travel', wordCount: 40 },
  { id: 'general', name: 'General Mix', wordCount: 50 },
];

const THEME_IDS = new Set<string>(WORDSEARCH_THEMES.map((t) => t.id));

export function isWordsearchDifficulty(value: unknown): value is WordsearchDifficulty {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

export function isValidDateKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function getLocalDateString(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function wordsearchDailySlotKey(date: string, difficulty: WordsearchDifficulty): string {
  return `daily:${date}:${difficulty}`;
}

export function wordsearchDailyCacheKey(date: string, difficulty: WordsearchDifficulty): string {
  return `daily:${date}:${difficulty}:v${WORDSEARCH_ENGINE_VERSION}`;
}

export function formatWordsearchDifficultyLabel(difficulty: WordsearchDifficulty): string {
  switch (difficulty) {
    case 'easy':
      return 'Easy (8×8)';
    case 'medium':
      return 'Medium (10×10)';
    case 'hard':
      return 'Hard (12×12)';
  }
}

export function formatWordsearchShortDifficultyLabel(difficulty: WordsearchDifficulty): string {
  switch (difficulty) {
    case 'easy':
      return 'Easy';
    case 'medium':
      return 'Medium';
    case 'hard':
      return 'Hard';
  }
}

export function formatWordsearchSlotLabel(slot: string): string {
  if (isWordsearchDifficulty(slot)) {
    return formatWordsearchDifficultyLabel(slot);
  }
  const parts = slot.split(':');
  if (parts[0] === 'daily' && parts.length === 3 && isWordsearchDifficulty(parts[2])) {
    return `Daily ${formatWordsearchShortDifficultyLabel(parts[2])} (${parts[1]})`;
  }
  return slot;
}

export interface ParsedWordsearchLaunch {
  readonly playType: WordsearchPlayType;
  readonly difficulty: WordsearchDifficulty;
  readonly slot: string;
  readonly dailyDate?: string;
  readonly requestedTheme?: string;
}

export function parseWordsearchLaunchMode(modeId?: string): ParsedWordsearchLaunch {
  if (!modeId) {
    return {
      playType: 'unlimited',
      difficulty: 'easy',
      slot: 'easy',
    };
  }

  if (isWordsearchDifficulty(modeId)) {
    return {
      playType: 'unlimited',
      difficulty: modeId,
      slot: modeId,
    };
  }

  const parts = modeId.split(':');
  if (
    parts[0] === 'daily' &&
    parts.length === 3 &&
    parts[1] &&
    isValidDateKey(parts[1]) &&
    isWordsearchDifficulty(parts[2])
  ) {
    return {
      playType: 'daily',
      difficulty: parts[2],
      dailyDate: parts[1],
      slot: wordsearchDailySlotKey(parts[1], parts[2]),
    };
  }

  // Optional themed Unlimited launch: e.g. "easy:animals" or "medium:space".
  if (parts.length === 2 && isWordsearchDifficulty(parts[0]) && parts[1]) {
    const normalizedTheme = parts[1].trim().toLowerCase();
    return {
      playType: 'unlimited',
      difficulty: parts[0],
      slot: parts[0],
      ...(THEME_IDS.has(normalizedTheme) ? { requestedTheme: normalizedTheme } : {}),
    };
  }

  return {
    playType: 'unlimited',
    difficulty: 'easy',
    slot: 'easy',
  };
}

export function generatePracticeSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(2);
    crypto.getRandomValues(arr);
    const high = arr[0] ?? 1;
    const low = arr[1] ?? 1;
    return (high * 0x100000 + (low & 0xfffff)) % 9007199254740000 || 1;
  }
  return Math.floor(Math.random() * 1_000_000_000) + 1;
}
