import { describe, expect, it } from 'vitest';
import { REVERSI_METADATA, parseReversiLaunchMode, reversiPlugin } from './metadata';

describe('reversi metadata', () => {
  it('registers offline-ready board metadata and parses modes', () => {
    expect(REVERSI_METADATA.id).toBe('reversi');
    expect(REVERSI_METADATA.category).toBe('board');
    expect(REVERSI_METADATA.supportsOffline).toBe(true);
    expect(reversiPlugin.extractSaveSummary(null).completed).toBe(false);
    expect(parseReversiLaunchMode('online:rv1234')).toEqual({
      mode: 'online',
      slot: 'online',
      roomCode: 'RV1234',
    });
  });
});
