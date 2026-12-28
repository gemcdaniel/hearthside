import { describe, expect, it } from 'vitest';
import { BACKGAMMON_METADATA, parseBackgammonLaunchMode } from './metadata';

describe('backgammon metadata', () => {
  it('parses solo and online launch modes', () => {
    expect(BACKGAMMON_METADATA.category).toBe('board');
    expect(parseBackgammonLaunchMode('solo')).toEqual({ mode: 'solo', slot: 'solo' });
    expect(parseBackgammonLaunchMode('online:BG99XY')).toEqual({
      mode: 'online',
      slot: 'online',
      roomCode: 'BG99XY',
    });
  });
});
