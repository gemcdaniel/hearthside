import { describe, expect, it } from 'vitest';
import { MANCALA_METADATA, parseMancalaLaunchMode } from './metadata';

describe('mancala metadata', () => {
  it('parses solo and online launch modes', () => {
    expect(MANCALA_METADATA.category).toBe('board');
    expect(parseMancalaLaunchMode('solo')).toEqual({ mode: 'solo', slot: 'solo' });
    expect(parseMancalaLaunchMode('online:AB12CD')).toEqual({
      mode: 'online',
      slot: 'online',
      roomCode: 'AB12CD',
    });
  });
});
