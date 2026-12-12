import { describe, expect, it } from 'vitest';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  formatRoomCodeDisplay,
  normalizeRoomCode,
} from './room';

describe('room helpers', () => {
  it('normalizes valid 6-char room codes with spaces, hyphens, and lowercase', () => {
    expect(normalizeRoomCode('k7m4p2')).toBe('K7M4P2');
    expect(normalizeRoomCode('  k7m-4p2 ')).toBe('K7M4P2');
    expect(normalizeRoomCode('A2 B3 C4')).toBe('A2B3C4');
  });

  it('rejects ambiguous characters and wrong lengths', () => {
    for (const bad of [
      '',
      'ABC',
      'ABCDEFG',
      'K7M4O2',
      'K7M402',
      'K7M4I2',
      'K7M4L2',
      'K7M412',
      'K7M$P2',
    ]) {
      expect(normalizeRoomCode(bad)).toBeNull();
    }
    expect(ROOM_CODE_LENGTH).toBe(6);
    for (const ch of ['0', 'O', '1', 'I', 'L']) {
      expect(ROOM_CODE_ALPHABET.includes(ch)).toBe(false);
    }
  });

  it('formats normalized 6-char codes with a hyphen separator', () => {
    expect(formatRoomCodeDisplay('k7m4p2')).toBe('K7M-4P2');
    expect(formatRoomCodeDisplay('K7M-4P2')).toBe('K7M-4P2');
  });
});
