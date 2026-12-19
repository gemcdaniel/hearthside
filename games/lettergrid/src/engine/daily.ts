import type { LettergridDifficulty, LettergridPlayType } from './types';

export const LETTERGRID_ENGINE_VERSION = '1.0.0';

export const LETTERGRID_DIFFICULTIES: readonly LettergridDifficulty[] = ['easy', 'hard'];

export interface ParsedLettergridLaunch {
  readonly playType: LettergridPlayType;
  readonly difficulty: LettergridDifficulty;
  readonly dailyDate?: string;
  readonly slot: string;
}

export function isLettergridDifficulty(raw: string): raw is LettergridDifficulty {
  return raw === 'easy' || raw === 'hard';
}

export function isValidDateKey(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }
  const parsed = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed)) {
    return false;
  }
  return new Date(parsed).toISOString().slice(0, 10) === date;
}

export function getLocalDateString(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function lettergridDailySlotKey(date: string, difficulty: LettergridDifficulty): string {
  return `daily:${date}:${difficulty}`;
}

export function lettergridDailyCacheKey(date: string, difficulty: LettergridDifficulty): string {
  return `lettergrid:daily:${date}:${difficulty}:${LETTERGRID_ENGINE_VERSION}`;
}

export function formatLettergridShortDifficultyLabel(difficulty: LettergridDifficulty): string {
  return difficulty === 'hard' ? 'Hard 5×5' : 'Easy 4×4';
}

export function formatLettergridDifficultyLabel(difficulty: LettergridDifficulty): string {
  return difficulty === 'hard' ? 'Hard (5×5 · 3m)' : 'Easy (4×4 · 2m)';
}

export function parseLettergridLaunchMode(initialMode?: string): ParsedLettergridLaunch {
  const trimmed = (initialMode ?? '').trim().toLowerCase();

  if (trimmed.startsWith('daily:')) {
    const parts = trimmed.split(':');
    const maybeDate = parts[1] ?? '';
    const maybeDiff = parts[2] ?? '';
    const difficulty: LettergridDifficulty = isLettergridDifficulty(maybeDiff) ? maybeDiff : 'easy';
    const dailyDate = isValidDateKey(maybeDate) ? maybeDate : getLocalDateString();
    return {
      playType: 'daily',
      difficulty,
      dailyDate,
      slot: lettergridDailySlotKey(dailyDate, difficulty),
    };
  }

  if (trimmed === 'daily') {
    const dailyDate = getLocalDateString();
    return {
      playType: 'daily',
      difficulty: 'easy',
      dailyDate,
      slot: lettergridDailySlotKey(dailyDate, 'easy'),
    };
  }

  const difficulty: LettergridDifficulty = isLettergridDifficulty(trimmed) ? trimmed : 'easy';
  return {
    playType: 'unlimited',
    difficulty,
    slot: difficulty,
  };
}

export function formatLettergridSlotLabel(slot: string): string {
  if (slot.startsWith('h2h:')) {
    return `Race ${slot.slice(4)}`;
  }
  if (slot.startsWith('daily:')) {
    const parts = slot.split(':');
    const date = parts[1] ?? '';
    const diffRaw = parts[2] ?? 'easy';
    const diff: LettergridDifficulty = isLettergridDifficulty(diffRaw) ? diffRaw : 'easy';
    return `Daily ${formatLettergridShortDifficultyLabel(diff)} (${date})`;
  }
  if (isLettergridDifficulty(slot)) {
    return formatLettergridDifficultyLabel(slot);
  }
  return slot;
}

export function generatePracticeSeed(): number {
  const cryptoApi = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoApi?.getRandomValues) {
    const buf = new Uint32Array(1);
    cryptoApi.getRandomValues(buf);
    return (buf[0] ?? 1) >>> 0;
  }
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}
