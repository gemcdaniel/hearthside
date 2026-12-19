import type { ClearingsDifficulty } from './types';

export interface ClearingsLaunchTarget {
  readonly playType: 'daily' | 'practice';
  readonly difficulty: ClearingsDifficulty;
  readonly isDaily: boolean;
  readonly dailyDate?: string;
  readonly slot: string;
}

export function formatLocalDateYYYYMMDD(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isClearingsDifficulty(value: string): value is ClearingsDifficulty {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

export function formatClearingsDifficultyLabel(difficulty: ClearingsDifficulty): string {
  switch (difficulty) {
    case 'easy':
      return 'Easy (8×8)';
    case 'medium':
      return 'Medium (12×12)';
    case 'hard':
      return 'Hard (16×16)';
  }
}

export function formatClearingsShortDifficultyLabel(difficulty: ClearingsDifficulty): string {
  switch (difficulty) {
    case 'easy':
      return '8×8';
    case 'medium':
      return '12×12';
    case 'hard':
      return '16×16';
  }
}

export function parseClearingsLaunchMode(mode?: string): ClearingsLaunchTarget {
  const trimmed = (mode ?? '').trim().toLowerCase();
  if (trimmed.startsWith('daily:')) {
    const parts = trimmed.split(':');
    const datePart = parts[1];
    const diffPart = parts[2] ?? 'easy';
    const difficulty: ClearingsDifficulty = isClearingsDifficulty(diffPart) ? diffPart : 'easy';
    const dailyDate =
      datePart && /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : formatLocalDateYYYYMMDD();
    return {
      playType: 'daily',
      difficulty,
      isDaily: true,
      dailyDate,
      slot: `daily:${dailyDate}:${difficulty}`,
    };
  }
  if (trimmed.startsWith('daily-')) {
    const diffPart = trimmed.slice(6);
    const difficulty: ClearingsDifficulty = isClearingsDifficulty(diffPart) ? diffPart : 'easy';
    const dailyDate = formatLocalDateYYYYMMDD();
    return {
      playType: 'daily',
      difficulty,
      isDaily: true,
      dailyDate,
      slot: `daily:${dailyDate}:${difficulty}`,
    };
  }
  if (trimmed === 'daily') {
    const dailyDate = formatLocalDateYYYYMMDD();
    return {
      playType: 'daily',
      difficulty: 'easy',
      isDaily: true,
      dailyDate,
      slot: `daily:${dailyDate}:easy`,
    };
  }
  const difficulty: ClearingsDifficulty = isClearingsDifficulty(trimmed)
    ? trimmed
    : trimmed === '12x12'
      ? 'medium'
      : trimmed === '16x16'
        ? 'hard'
        : 'easy';
  return {
    playType: 'practice',
    difficulty,
    isDaily: false,
    slot: difficulty,
  };
}

export function formatClearingsSlotLabel(slot: string): string {
  const trimmed = slot.trim().toLowerCase();
  if (trimmed.startsWith('daily:')) {
    const parts = trimmed.split(':');
    const date = parts[1] ?? '';
    const diff = parts[2] ?? 'easy';
    const label = isClearingsDifficulty(diff) ? formatClearingsShortDifficultyLabel(diff) : '8×8';
    return date ? `Daily ${label} (${date})` : `Daily ${label}`;
  }
  if (isClearingsDifficulty(trimmed)) {
    return formatClearingsDifficultyLabel(trimmed);
  }
  return 'Clearings';
}

export function clearingsDailyCacheKey(date: string, difficulty: ClearingsDifficulty): string {
  return `clearings:daily:${date}:${difficulty}:v1`;
}

export function generatePracticeSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return (buf[0] ?? 1) || 1;
  }
  return Math.max(1, Math.floor(Date.now() % 0xffffffff));
}
