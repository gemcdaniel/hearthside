import { describe, expect, it } from 'vitest';
import {
  WONDERTRAIL_METADATA,
  formatWonderTrailSlotLabel,
  parseWonderTrailLaunchMode,
} from './metadata';

describe('Wonder Trail metadata', () => {
  it('exposes player badge and all 3 play modes', () => {
    expect(WONDERTRAIL_METADATA.category).toBe('board');
    expect(WONDERTRAIL_METADATA.playerBadge).toBe('2–4 Players · Family');
    expect(WONDERTRAIL_METADATA.supportedModes.map((m) => m.id)).toEqual([
      'solo',
      'pass_and_play',
      'online',
    ]);
  });

  it('parses solo, pass_and_play, and online launch modes', () => {
    expect(parseWonderTrailLaunchMode('solo')).toEqual({ mode: 'solo', slot: 'solo' });
    expect(parseWonderTrailLaunchMode('pass_and_play')).toEqual({
      mode: 'pass_and_play',
      slot: 'pass_and_play',
    });
    expect(parseWonderTrailLaunchMode('online:abc123')).toEqual({
      mode: 'online',
      slot: 'online',
      roomCode: 'ABC123',
    });
    expect(formatWonderTrailSlotLabel('pass_and_play')).toBe('Pass & Play');
  });
});
