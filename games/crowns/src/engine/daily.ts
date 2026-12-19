import type { CrownsDifficulty } from './types';

export interface CrownsLaunchTarget {
  readonly playType: 'daily' | 'practice';
  readonly difficulty: CrownsDifficulty;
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

export function isCrownsDifficulty(value: string): value is CrownsDifficulty {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

export function formatCrownsDifficultyLabel(difficulty: CrownsDifficulty): string {
  switch (difficulty) {
    case 'easy':
      return 'Easy (6×6)';
    case 'medium':
      return 'Medium (8×8)';
    case 'hard':
      return 'Hard (10×10)';
  }
}

export function formatCrownsShortDifficultyLabel(difficulty: CrownsDifficulty): string {
  switch (difficulty) {
    case 'easy':
      return '6×6';
    case 'medium':
      return '8×8';
    case 'hard':
      return '10×10';
  }
}

export function parseCrownsLaunchMode(mode?: string): CrownsLaunchTarget {
  const trimmed = (mode ?? '').trim().toLowerCase();
  if (trimmed.startsWith('daily:')) {
    const parts = trimmed.split(':');
    const datePart = parts[1];
    const diffPart = parts[2] ?? 'easy';
    const difficulty: CrownsDifficulty = isCrownsDifficulty(diffPart) ? diffPart : 'easy';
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
    const difficulty: CrownsDifficulty = isCrownsDifficulty(diffPart) ? diffPart : 'easy';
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
  const difficulty: CrownsDifficulty = isCrownsDifficulty(trimmed)
    ? trimmed
    : trimmed === '8x8'
      ? 'medium'
      : trimmed === '10x10'
        ? 'hard'
        : 'easy';
  return {
    playType: 'practice',
    difficulty,
    isDaily: false,
    slot: difficulty,
  };
}

export function formatCrownsSlotLabel(slot: string): string {
  const trimmed = slot.trim().toLowerCase();
  if (trimmed.startsWith('daily:')) {
    const parts = trimmed.split(':');
    const date = parts[1] ?? '';
    const diff = parts[2] ?? 'easy';
    const label = isCrownsDifficulty(diff) ? formatCrownsShortDifficultyLabel(diff) : '6×6';
    return date ? `Daily ${label} (${date})` : `Daily ${label}`;
  }
  if (isCrownsDifficulty(trimmed)) {
    return formatCrownsDifficultyLabel(trimmed);
  }
  return 'Crowns';
}

export function crownsDailyCacheKey(date: string, difficulty: CrownsDifficulty): string {
  return `crowns:daily:${date}:${difficulty}:v1`;
}

export function generatePracticeSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return (buf[0] ?? 1) || 1;
  }
  return Math.max(1, Math.floor(Date.now() % 0xffffffff));
}
