import { describe, expect, it } from 'vitest';
import { CHECKERS_METADATA, checkersPlugin, parseCheckersLaunchMode } from './metadata';

describe('checkers metadata', () => {
  it('registers offline-ready board metadata and parses modes', () => {
    expect(CHECKERS_METADATA.id).toBe('checkers');
    expect(CHECKERS_METADATA.category).toBe('board');
    expect(CHECKERS_METADATA.supportsOffline).toBe(true);
    expect(checkersPlugin.extractSaveSummary(null).completed).toBe(false);
    expect(parseCheckersLaunchMode('online:xy78zw')).toEqual({
      mode: 'online',
      slot: 'online',
      roomCode: 'XY78ZW',
    });
  });
});
