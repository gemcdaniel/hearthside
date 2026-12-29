import { describe, expect, it } from 'vitest';
import { YACHT_METADATA, parseYachtLaunchMode } from './metadata';

describe('Yacht metadata', () => {
  it('registers as dice category with 1–4 players badge', () => {
    expect(YACHT_METADATA.category).toBe('dice');
    expect(YACHT_METADATA.playerBadge).toBe('1–4 Players · Dice');
  });
  it('parses modes cleanly', () => {
    expect(parseYachtLaunchMode('pass_and_play').mode).toBe('pass_and_play');
    expect(parseYachtLaunchMode('online:xyz789').roomCode).toBe('XYZ789');
  });
});
