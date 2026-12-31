import { describe, expect, it, vi } from 'vitest';
import { CPU_CHARACTERS } from '../characters';
import { createOfflineBanter, type BanterDomain } from '../offlineBanter';
import { TableAudioEngine } from './TableAudioEngine';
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

  it('resolves active playLine immediately when voiceEnabled is muted mid-clip', async () => {
    const pause = vi.fn();
    const player = new CharacterVoicePlayer({
      voiceEnabled: true,
      voiceVolume: 0.9,
      createAudioElement: (src) => ({
        src,
        volume: 0,
        onended: null,
        onerror: null,
        play: () => new Promise<void>(() => {}),
        pause,
      }),
    });

    const p = player.playLine({
      characterId: 'zorp',
      lineId: 'zorp_game_start_01',
      durationMs: 2000,
    });
    player.updateConfig({ voiceEnabled: false });
    await expect(p).resolves.toBeUndefined();
    expect(pause).toHaveBeenCalled();
  });

  it('rejects invalid lineId path segments and degrades to fallback timer', async () => {
    vi.useFakeTimers();
    const createAudioElement = vi.fn();
    const player = new CharacterVoicePlayer({
      voiceEnabled: true,
      voiceVolume: 0.9,
      createAudioElement,
    });
    const p = player.playLine({
      characterId: 'zorp',
      lineId: '../../secret',
      durationMs: 400,
    });
    await vi.advanceTimersByTimeAsync(400);
    await p;
    expect(createAudioElement).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('returns real manifest-backed lineId for extended dice events and still degrades gracefully when lineId is omitted', async () => {
    vi.useFakeTimers();
    const createAudioElement = vi.fn();
    const onFallbackVoiceCue = vi.fn();
    const activeStates: boolean[] = [];
    const player = new CharacterVoicePlayer({
      voiceEnabled: true,
      voiceVolume: 0.72,
      createAudioElement,
      onFallbackVoiceCue,
      onVoiceActiveChange: (playing) => activeStates.push(playing),
      voiceCueDurationMs: 550,
    });

    const msg = createOfflineBanter(1, 'pip', 'yacht_five_of_a_kind', 0, false, 'dice');
    expect(msg.lineId).toBe('pip_yacht_five_of_a_kind_01');

    // Graceful fallback cue when a caller has no lineId
    const p = player.playLine({
      characterId: msg.characterId,
      lineId: undefined,
      durationMs: 2400,
    });

    expect(createAudioElement).not.toHaveBeenCalled();
    expect(onFallbackVoiceCue).toHaveBeenCalledTimes(1);
    expect(onFallbackVoiceCue).toHaveBeenCalledWith('pip', 0.72);
    expect(activeStates[activeStates.length - 1]).toBe(true);

    await vi.advanceTimersByTimeAsync(550);
    expect(activeStates[activeStates.length - 1]).toBe(false);

    await vi.advanceTimersByTimeAsync(1850);
    await p;
    vi.useRealTimers();
  });

  it('stays completely silent across all 4 domains when voiceEnabled is false', async () => {
    vi.useFakeTimers();
    const createAudioElement = vi.fn();
    const onFallbackVoiceCue = vi.fn();
    const onFallbackBlip = vi.fn();
    const activeStates: boolean[] = [];
    const player = new CharacterVoicePlayer({
      voiceEnabled: false,
      voiceVolume: 0.9,
      createAudioElement,
      onFallbackVoiceCue,
      onFallbackBlip,
      onVoiceActiveChange: (playing) => activeStates.push(playing),
    });

    const domains: readonly BanterDomain[] = ['card', 'board', 'dice', 'trail'];
    for (const domain of domains) {
      const msg = createOfflineBanter(1, 'barnaby', 'big_play', 0, false, domain);
      const p = player.playLine({
        characterId: msg.characterId,
        lineId: msg.lineId,
        durationMs: 400,
      });
      await vi.advanceTimersByTimeAsync(400);
      await p;
    }

    expect(createAudioElement).not.toHaveBeenCalled();
    expect(onFallbackVoiceCue).not.toHaveBeenCalled();
    expect(onFallbackBlip).not.toHaveBeenCalled();
    expect(activeStates.every((s) => s === false)).toBe(true);
    vi.useRealTimers();
  });

  it('triggers voice playback across all 4 domains when voiceEnabled is true', async () => {
    vi.useFakeTimers();
    const requested: string[] = [];
    const cues: { characterId: string; volume: number }[] = [];
    const player = new CharacterVoicePlayer({
      voiceEnabled: true,
      voiceVolume: 0.8,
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
      onFallbackVoiceCue: (characterId, volume) => {
        cues.push({ characterId, volume });
      },
    });

    const domains: readonly BanterDomain[] = ['card', 'board', 'dice', 'trail'];
    for (const domain of domains) {
      const beforeOgg = requested.length;
      const beforeCue = cues.length;
      const msg = createOfflineBanter(1, 'leo', 'big_play', 0, false, domain);
      const p = player.playLine({
        characterId: msg.characterId,
        lineId: msg.lineId,
        durationMs: 400,
      });
      await vi.advanceTimersByTimeAsync(400);
      await p;
      expect(requested.length - beforeOgg + (cues.length - beforeCue)).toBeGreaterThanOrEqual(1);
    }
    vi.useRealTimers();
  });

  it('prefers onFallbackVoiceCue over legacy onFallbackBlip on .ogg failure', async () => {
    vi.useFakeTimers();
    const onFallbackVoiceCue = vi.fn();
    const onFallbackBlip = vi.fn();
    const player = new CharacterVoicePlayer({
      voiceEnabled: true,
      voiceVolume: 0.65,
      onFallbackVoiceCue,
      onFallbackBlip,
      createAudioElement: (src) => ({
        src,
        volume: 0,
        onended: null,
        onerror: null,
        play: () => Promise.reject(new Error('offline')),
        pause: vi.fn(),
      }),
    });

    const p = player.playLine({
      characterId: 'aurelia',
      lineId: 'aurelia_game_start_01',
      durationMs: 600,
    });
    await vi.advanceTimersByTimeAsync(600);
    await p;
    expect(onFallbackVoiceCue).toHaveBeenCalledTimes(1);
    expect(onFallbackVoiceCue).toHaveBeenCalledWith('aurelia', 0.65);
    expect(onFallbackBlip).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('never cuts off a long .ogg clip before onended fires and tracks isAudioElementActive', async () => {
    vi.useFakeTimers();
    let activeEl: VoiceAudioElementLike | null = null;
    const pauseSpy = vi.fn();
    const player = new CharacterVoicePlayer({
      voiceEnabled: true,
      voiceVolume: 0.9,
      createAudioElement: (src) => {
        activeEl = {
          src,
          volume: 0,
          onended: null,
          onerror: null,
          play: () => Promise.resolve(),
          pause: pauseSpy,
        };
        return activeEl;
      },
    });

    let resolved = false;
    const p = player
      .playLine({
        characterId: 'barnaby',
        lineId: 'barnaby_farkle_bust_01',
        durationMs: 2000,
      })
      .then(() => {
        resolved = true;
      });

    expect(player.isAudioElementActive()).toBe(true);
    // Advance well past estimated durationMs (2000ms) to 6000ms (actual long clip length).
    await vi.advanceTimersByTimeAsync(6000);
    expect(resolved).toBe(false);
    expect(pauseSpy).not.toHaveBeenCalled();
    expect(player.isAudioElementActive()).toBe(true);

    activeEl!.onended?.();
    await p;
    expect(resolved).toBe(true);
    expect(player.isAudioElementActive()).toBe(false);
    vi.useRealTimers();
  });
});

describe('TableAudioEngine.playCharacterVoiceCue', () => {
  function makeFakeCtx(initialState: AudioContextState = 'running') {
    const oscStarts: number[] = [];
    const ctx = {
      state: initialState,
      currentTime: 0,
      sampleRate: 44100,
      destination: {},
      resume: vi.fn(async () => {
        ctx.state = 'running';
      }),
      close: vi.fn(async () => {
        ctx.state = 'closed';
      }),
      createGain: vi.fn(() => ({
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          setTargetAtTime: vi.fn(),
        },
        connect: vi.fn(),
      })),
      createOscillator: vi.fn(() => {
        const osc = {
          type: 'sine',
          frequency: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          start: vi.fn((t: number) => oscStarts.push(t)),
          stop: vi.fn(),
        };
        return osc;
      }),
      createBiquadFilter: vi.fn(() => ({
        type: 'lowpass',
        frequency: { setValueAtTime: vi.fn() },
        Q: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
      })),
    };
    return { ctx, oscStarts };
  }

  it('plays distinct 3-syllable cue for all 8 characters even when sfxEnabled is false', () => {
    const { ctx } = makeFakeCtx('running');
    const engine = new TableAudioEngine({
      createAudioContext: () => ctx as unknown as AudioContext,
      initialConfig: { sfxEnabled: false, voiceEnabled: true, voiceVolume: 0.85 },
    });

    for (const char of CPU_CHARACTERS) {
      const before = ctx.createOscillator.mock.calls.length;
      engine.playCharacterVoiceCue(char.id, 0.85);
      // 3 syllables * (fundamental + harmonic overtone) = 6 oscillators
      expect(ctx.createOscillator.mock.calls.length - before).toBe(6);
    }

    const beforeMuted = ctx.createOscillator.mock.calls.length;
    engine.updateConfig({ voiceEnabled: false });
    engine.playCharacterVoiceCue('zorp');
    expect(ctx.createOscillator.mock.calls.length).toBe(beforeMuted);

    engine.dispose();
  });

  it('resumes a suspended AudioContext before scheduling voice cue and never throws without ctx', async () => {
    const { ctx } = makeFakeCtx('suspended');
    const engine = new TableAudioEngine({
      createAudioContext: () => ctx as unknown as AudioContext,
      initialConfig: { sfxEnabled: false, voiceEnabled: true, voiceVolume: 0.9 },
    });

    engine.playCharacterVoiceCue('maya', 0.9);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.createOscillator.mock.calls.length).toBe(6);
    engine.dispose();

    const headless = new TableAudioEngine({
      createAudioContext: () => null,
      initialConfig: { voiceEnabled: true, voiceVolume: 0.9 },
    });
    expect(() => headless.playCharacterVoiceCue('captain_sal', 0.9)).not.toThrow();
    headless.dispose();
  });
});
