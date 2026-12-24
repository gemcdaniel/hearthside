import { afterEach, describe, expect, it, vi } from 'vitest';
import { CharacterVoicePlayer, type VoiceAudioElementLike } from './voicePlayer';

describe('CharacterVoicePlayer', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('plays .ogg voice clip and resolves on ended', async () => {
    const created: VoiceAudioElementLike[] = [];
    const player = new CharacterVoicePlayer({
      voiceEnabled: true,
      voiceVolume: 0.9,
      createAudioElement: (src) => {
        const el: VoiceAudioElementLike = {
          src,
          volume: 0,
          onended: null,
          onerror: null,
          play: vi.fn(async () => {}),
          pause: vi.fn(),
        };
        created.push(el);
        return el;
      },
    });

    const p = player.playLine({
      characterId: 'zorp',
      lineId: 'zorp_big_play_01',
      durationMs: 2000,
    });
    expect(created[0]?.src).toBe('/assets/audio/voices/zorp/zorp_big_play_01.ogg');
    expect(created[0]?.volume).toBe(0.9);
    created[0]?.onended?.();
    await p;
  });

  it('falls back from .ogg to .mp3 then to blip + durationMs timer', async () => {
    vi.useFakeTimers();
    const sources: string[] = [];
    const onFallbackBlip = vi.fn();
    const player = new CharacterVoicePlayer({
      voiceEnabled: true,
      voiceVolume: 0.8,
      onFallbackBlip,
      createAudioElement: (src) => {
        sources.push(src);
        return {
          src,
          volume: 0,
          onended: null,
          onerror: null,
          play: vi.fn(async () => {
            throw new Error('404');
          }),
          pause: vi.fn(),
        };
      },
    });

    let done = false;
    const p = player
      .playLine({ characterId: 'pip', lineId: 'pip_win_round_01', durationMs: 1500 })
      .then(() => {
        done = true;
      });
    await Promise.resolve();
    await Promise.resolve();
    expect(sources).toEqual([
      '/assets/audio/voices/pip/pip_win_round_01.ogg',
      '/assets/audio/voices/pip/pip_win_round_01.mp3',
    ]);
    expect(onFallbackBlip).toHaveBeenCalledWith('pip');
    expect(done).toBe(false);

    vi.advanceTimersByTime(1500);
    await p;
    expect(done).toBe(true);
  });

  it('cancels cleanly on stopAll()', async () => {
    vi.useFakeTimers();
    let paused = false;
    const player = new CharacterVoicePlayer({
      voiceEnabled: true,
      createAudioElement: (src) => ({
        src,
        volume: 0,
        onended: null,
        onerror: null,
        play: vi.fn(async () => {}),
        pause: () => {
          paused = true;
        },
      }),
    });

    const p = player.playLine({
      characterId: 'leo',
      lineId: 'leo_game_start_01',
      durationMs: 3000,
    });
    player.stopAll();
    expect(paused).toBe(true);
    await p;
  });
});
