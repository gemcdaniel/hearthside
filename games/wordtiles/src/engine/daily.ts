import type { WordtilesMode, WordtilesPlayType } from './types';

export const WORDTILES_ENGINE_VERSION = '1.0.0';
export const WORDTILES_MAX_GUESSES = 6;
export const WORDTILES_QUORDLE_MAX_GUESSES = 9;
export const WORDTILES_QUORDLE_BOARDS = 4;

export const WORDTILES_MODES: readonly WordtilesMode[] = [
  '4-letter',
  '5-letter',
  '6-letter',
  'quordle',
];

export function isWordtilesMode(value: unknown): value is WordtilesMode {
  return (
    value === '4-letter' || value === '5-letter' || value === '6-letter' || value === 'quordle'
  );
}

export function wordLengthForMode(mode: WordtilesMode): number {
  switch (mode) {
    case '4-letter':
      return 4;
    case '5-letter':
    case 'quordle':
      return 5;
    case '6-letter':
      return 6;
  }
}

export function maxGuessesForMode(mode: WordtilesMode): number {
  return mode === 'quordle' ? WORDTILES_QUORDLE_MAX_GUESSES : WORDTILES_MAX_GUESSES;
}

export function boardCountForMode(mode: WordtilesMode): number {
  return mode === 'quordle' ? WORDTILES_QUORDLE_BOARDS : 1;
}

export function formatWordtilesModeLabel(mode: WordtilesMode): string {
  switch (mode) {
    case '4-letter':
      return '4-Letter';
    case '5-letter':
      return '5-Letter';
    case '6-letter':
      return '6-Letter';
    case 'quordle':
      return 'Quordle';
  }
}

export function isValidDateKey(dateKey: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return false;
  }
  const parsed = new Date(`${dateKey}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateKey;
}

export function getLocalDateString(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function wordtilesDailySlotKey(dateKey: string, mode: WordtilesMode): string {
  return `daily:${dateKey}:${mode}`;
}

export function wordtilesDailyCacheKey(dateKey: string, mode: WordtilesMode): string {
  return `daily:${dateKey}:${mode}:${WORDTILES_ENGINE_VERSION}`;
}

export interface ParsedWordtilesLaunch {
  readonly playType: WordtilesPlayType;
  readonly mode: WordtilesMode;
  readonly dailyDate?: string;
  readonly challengeId?: string;
  readonly slot: string;
}

export function parseWordtilesLaunchMode(initialMode?: string): ParsedWordtilesLaunch {
  if (initialMode && initialMode.startsWith('challenge:')) {
    const challengeId = initialMode.slice('challenge:'.length).trim();
    return {
      playType: 'challenge',
      mode: '5-letter',
      challengeId,
      slot: initialMode,
    };
  }

  if (initialMode && initialMode.startsWith('daily:')) {
    const [, dateKey = '', rawMode = ''] = initialMode.split(':');
    const mode: WordtilesMode = isWordtilesMode(rawMode) ? rawMode : '5-letter';
    const validDate = isValidDateKey(dateKey) ? dateKey : getLocalDateString();
    return {
      playType: 'daily',
      mode,
      dailyDate: validDate,
      slot: wordtilesDailySlotKey(validDate, mode),
    };
  }

  const mode: WordtilesMode = isWordtilesMode(initialMode) ? initialMode : '5-letter';
  return {
    playType: 'standard',
    mode,
    slot: mode,
  };
}

export function formatWordtilesSlotLabel(slot: string): string {
  if (slot.startsWith('daily:')) {
    const [, dateKey = '', rawMode = ''] = slot.split(':');
    const modeLabel = isWordtilesMode(rawMode) ? formatWordtilesModeLabel(rawMode) : rawMode;
    return `Daily ${modeLabel}${dateKey ? ` (${dateKey})` : ''}`;
  }
  if (isWordtilesMode(slot)) {
    return formatWordtilesModeLabel(slot);
  }
  return slot;
}

export function generatePracticeSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(2);
    crypto.getRandomValues(buf);
    const hi = buf[0] ?? 1;
    const lo = buf[1] ?? 1;
    // Keep within JS safe integer range while preserving high entropy.
    return (hi & 0x001f_ffff) * 0x1_0000_0000 + lo;
  }
  return Math.floor(Date.now() * 1000 + Math.random() * 1000);
}
