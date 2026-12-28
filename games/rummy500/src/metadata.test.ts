import { describe, expect, it } from 'vitest';
import {
  RUMMY500_METADATA,
  formatRummy500SlotLabel,
  parseRummy500LaunchMode,
  rummy500Plugin,
} from './metadata';

describe('rummy500 metadata & launch parsing', () => {
  it('registers offline-ready Rummy 500 card metadata', () => {
    expect(RUMMY500_METADATA.id).toBe('rummy500');
    expect(RUMMY500_METADATA.category).toBe('card');
    expect(RUMMY500_METADATA.supportsOffline).toBe(true);
    expect(rummy500Plugin.extractSaveSummary(null).completed).toBe(false);
  });

  it('parses solo and online room-code launch modes', () => {
    expect(parseRummy500LaunchMode('solo')).toEqual({ mode: 'solo', slot: 'solo' });
    expect(parseRummy500LaunchMode('online:xyz789')).toEqual({
      mode: 'online',
      slot: 'online',
      roomCode: 'XYZ789',
    });
    expect(formatRummy500SlotLabel('online')).toBe('Online Table');
    expect(formatRummy500SlotLabel('solo')).toBe('Solo vs. CPU');
  });
});
