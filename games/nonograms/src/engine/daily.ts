import type { NonogramsDifficulty, NonogramsLaunchInfo } from './types';

function formatLocalDateYYYYMMDD(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isNonogramsDifficulty(value: string): value is NonogramsDifficulty {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

export function nonogramsSizeForDifficulty(difficulty: NonogramsDifficulty): number {
  switch (difficulty) {
    case 'easy':
      return 5;
    case 'medium':
      return 10;
    case 'hard':
      return 15;
  }
}

export function formatNonogramsDifficultyLabel(difficulty: NonogramsDifficulty): string {
  switch (difficulty) {
    case 'easy':
      return 'Easy (5×5)';
    case 'medium':
      return 'Medium (10×10)';
    case 'hard':
      return 'Hard (15×15)';
  }
}

export function formatNonogramsShortDifficultyLabel(difficulty: NonogramsDifficulty): string {
  switch (difficulty) {
    case 'easy':
      return '5×5';
    case 'medium':
      return '10×10';
    case 'hard':
      return '15×15';
  }
}

export function parseNonogramsLaunchMode(initialMode?: string): NonogramsLaunchInfo {
  const trimmed = (initialMode ?? '').trim().toLowerCase();
  if (trimmed.startsWith('daily:')) {
    const parts = trimmed.split(':');
    const datePart = parts[1];
    const diffPart = parts[2] ?? 'easy';
    const difficulty: NonogramsDifficulty = isNonogramsDifficulty(diffPart) ? diffPart : 'easy';
    const dailyDate =
      datePart && /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : formatLocalDateYYYYMMDD();
    return {
      playType: 'daily',
      difficulty,
      dailyDate,
      slot: `daily:${dailyDate}:${difficulty}`,
    };
  }
  if (trimmed === 'daily') {
    const dailyDate = formatLocalDateYYYYMMDD();
    return {
      playType: 'daily',
      difficulty: 'easy',
      dailyDate,
      slot: `daily:${dailyDate}:easy`,
    };
  }
  const difficulty: NonogramsDifficulty = isNonogramsDifficulty(trimmed) ? trimmed : 'easy';
  return {
    playType: 'practice',
    difficulty,
    slot: difficulty,
  };
}

export function formatNonogramsSlotLabel(slot: string): string {
  const trimmed = slot.trim().toLowerCase();
  if (trimmed.startsWith('daily:')) {
    const parts = trimmed.split(':');
    const date = parts[1] ?? '';
    const diff = parts[2] ?? 'easy';
    const label = isNonogramsDifficulty(diff) ? formatNonogramsShortDifficultyLabel(diff) : '5×5';
    return date ? `Daily ${label} (${date})` : `Daily ${label}`;
  }
  if (isNonogramsDifficulty(trimmed)) {
    return formatNonogramsDifficultyLabel(trimmed);
  }
  return 'Nonograms';
}

export function nonogramsDailyCacheKey(date: string, difficulty: NonogramsDifficulty): string {
  return `nonograms:daily:${date}:${difficulty}:v1`;
}

export function generatePracticeSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return (buf[0] ?? 1) || 1;
  }
  return Math.max(1, Math.floor(Date.now() % 0xffffffff));
}
