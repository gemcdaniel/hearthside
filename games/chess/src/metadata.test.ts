import { describe, expect, it } from 'vitest';
import { CHESS_METADATA, parseChessLaunchMode } from './metadata';

describe('chess metadata', () => {
  it('parses solo and online launch modes', () => {
    expect(CHESS_METADATA.category).toBe('board');
    expect(parseChessLaunchMode('solo')).toEqual({ mode: 'solo', slot: 'solo' });
    expect(parseChessLaunchMode('online:CH88XX')).toEqual({
      mode: 'online',
      slot: 'online',
      roomCode: 'CH88XX',
    });
  });
});
