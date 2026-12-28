import { describe, expect, it, vi } from 'vitest';
import { createOfflineBanter } from '../offlineBanter';
import { CharacterVoicePlayer, type VoiceAudioElementLike } from './voicePlayer';

describe('createOfflineBanter', () => {
  it('returns canonical lineId and durationMs matching the voice manifest', () => {
    const msg = createOfflineBanter(1, 'zorp', 'game_start', 1, false);
    expect(msg.characterId).toBe('zorp');
    expect(msg.lineId).toMatch(/^zorp_game_start_0[1-3]$/);
    expect(msg.tier).toBe('family');
    expect(msg.durationMs).toBeGreaterThan(0);
    expect(msg.line.length).toBeGreaterThan(0);
  });

  it('keeps family tier when allowAdult is false', () => {
    for (let seq = 0; seq < 12; seq += 1) {
      const msg = createOfflineBanter(1, 'maya', 'big_play', seq, false);
      expect(msg.tier).toBe('family');
      expect(msg.lineId).toMatch(/^maya_big_play_0[1-3]$/);
    }
  });
});

describe('CharacterVoicePlayer', () => {
  it('requests /assets/audio/voices/{characterId}/{lineId}.ogg when voiceEnabled is true', async () => {
    const requested: string[] = [];
    const player = new CharacterVoicePlayer({
      voiceEnabled: true,
      voiceVolume: 0.9,
      createAudioElement: (src) => {
        requested.push(src);
        const el: VoiceAudioElementLike = {
          src,
          volume: 0,
          onended: null,
          onerror: null,
          play: () => {
            queueMicrotask(() => el.onended?.());
            return Promise.resolve();
          },
          pause: vi.fn(),
        };
        return el;
      },
    });

    const msg = createOfflineBanter(1, 'zorp', 'game_start', 0, false);
    await player.playLine({
      characterId: msg.characterId,
      lineId: msg.lineId,
      durationMs: msg.durationMs,
    });

    expect(requested).toEqual([`/assets/audio/voices/zorp/${msg.lineId}.ogg`]);
  });

  it('handles simultaneous onerror and rejected play gracefully without double fallback', async () => {
    vi.useFakeTimers();
    const onFallbackBlip = vi.fn();
    const player = new CharacterVoicePlayer({
      voiceEnabled: true,
      voiceVolume: 0.9,
      onFallbackBlip,
      createAudioElement: (src) => {
        const el: VoiceAudioElementLike = {
          src,
          volume: 0,
          onended: null,
          onerror: null,
          play: () => {
            el.onerror?.();
            return Promise.reject(new Error('offline uncached clip'));
          },
          pause: vi.fn(),
        };
        return el;
      },
    });

    const p = player.playLine({
      characterId: 'zorp',
      lineId: 'zorp_game_start_01',
      durationMs: 500,
    });
    await vi.advanceTimersByTimeAsync(500);
    await p;
    expect(onFallbackBlip).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
