import { describe, expect, it } from 'vitest';
import { FARKLE_METADATA, parseFarkleLaunchMode } from './metadata';

describe('Farkle metadata', () => {
  it('registers as dice category with 2–4 players badge', () => {
    expect(FARKLE_METADATA.category).toBe('dice');
    expect(FARKLE_METADATA.playerBadge).toBe('2–4 Players · Dice');
  });
  it('parses modes cleanly', () => {
    expect(parseFarkleLaunchMode('pass_and_play').mode).toBe('pass_and_play');
    expect(parseFarkleLaunchMode('online:abc456').roomCode).toBe('ABC456');
  });
});
