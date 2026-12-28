import { describe, expect, it } from 'vitest';
import {
  CRIBBAGE_METADATA,
  cribbagePlugin,
  formatCribbageSlotLabel,
  parseCribbageLaunchMode,
} from './metadata';

describe('cribbage metadata & launch parsing', () => {
  it('registers offline-ready Cribbage card metadata', () => {
    expect(CRIBBAGE_METADATA.id).toBe('cribbage');
    expect(CRIBBAGE_METADATA.category).toBe('card');
    expect(CRIBBAGE_METADATA.supportsOffline).toBe(true);
    expect(cribbagePlugin.extractSaveSummary(null).completed).toBe(false);
  });

  it('parses solo and online room-code launch modes', () => {
    expect(parseCribbageLaunchMode('solo')).toEqual({ mode: 'solo', slot: 'solo' });
    expect(parseCribbageLaunchMode('online:abc123')).toEqual({
      mode: 'online',
      slot: 'online',
      roomCode: 'ABC123',
    });
    expect(formatCribbageSlotLabel('online')).toBe('Online Table');
    expect(formatCribbageSlotLabel('solo')).toBe('Solo vs. CPU');
  });
});
