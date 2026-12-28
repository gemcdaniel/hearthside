import { describe, expect, it } from 'vitest';
import { CONNECTFOUR_METADATA, connectFourPlugin, parseConnectFourLaunchMode } from './metadata';

describe('connectfour metadata', () => {
  it('registers offline-ready board metadata and parses modes', () => {
    expect(CONNECTFOUR_METADATA.id).toBe('connectfour');
    expect(CONNECTFOUR_METADATA.category).toBe('board');
    expect(CONNECTFOUR_METADATA.supportsOffline).toBe(true);
    expect(connectFourPlugin.extractSaveSummary(null).completed).toBe(false);
    expect(parseConnectFourLaunchMode('online:ab12cd')).toEqual({
      mode: 'online',
      slot: 'online',
      roomCode: 'AB12CD',
    });
  });
});
