import { afterEach, describe, expect, it, vi } from 'vitest';
import { TableAudioEngine } from './TableAudioEngine';

function makeFakeAudioContext() {
  const gainParam = {
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  };
  const makeGain = () => ({ gain: { ...gainParam }, connect: vi.fn() });
  const makeOsc = () => ({
    type: 'sine',
    frequency: { setValueAtTime: vi.fn() },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  });
  const makeFilter = () => ({
    type: 'lowpass',
    frequency: { setValueAtTime: vi.fn() },
    Q: { setValueAtTime: vi.fn() },
    connect: vi.fn(),
  });
  const makeBuffer = () => ({ getChannelData: () => new Float32Array(128) });
  const makeBufferSource = () => ({
    buffer: null,
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  });

  const ctx = {
    state: 'suspended' as AudioContextState,
    currentTime: 0,
    sampleRate: 44100,
    destination: {},
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    close: vi.fn(async () => {
      ctx.state = 'closed';
    }),
    createGain: vi.fn(makeGain),
    createOscillator: vi.fn(makeOsc),
    createBiquadFilter: vi.fn(makeFilter),
    createBuffer: vi.fn(makeBuffer),
    createBufferSource: vi.fn(makeBufferSource),
  };
  return ctx;
}

describe('TableAudioEngine', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('unlocks on gesture, suppresses SFX before unlock or when muted, and fires all 8 cues', async () => {
    const fakeCtx = makeFakeAudioContext();
    const engine = new TableAudioEngine({
      createAudioContext: () => fakeCtx as unknown as AudioContext,
      initialConfig: { sfxEnabled: true, sfxVolume: 0.75, musicEnabled: false },
    });

    // Before unlock: no-op
    engine.playCardSnap();
    expect(fakeCtx.createOscillator).not.toHaveBeenCalled();

    await engine.unlock();
    expect(engine.isUnlocked()).toBe(true);
    expect(fakeCtx.resume).toHaveBeenCalledTimes(1);

    engine.playShuffle();
    engine.playDeal();
    engine.playCardSnap();
    engine.playCardDraw();
    engine.playCardPass();
    engine.playTrickSweep();
    engine.playChime();
    engine.playTurnPing();

    expect(fakeCtx.createOscillator.mock.calls.length).toBeGreaterThanOrEqual(7);
    expect(fakeCtx.createBufferSource.mock.calls.length).toBeGreaterThanOrEqual(10);

    // Muted: no new nodes
    const oscBefore = fakeCtx.createOscillator.mock.calls.length;
    engine.updateConfig({ sfxEnabled: false });
    engine.playTurnPing();
    expect(fakeCtx.createOscillator.mock.calls.length).toBe(oscBefore);

    engine.dispose();
  });

  it('selects seasonal holiday motifs when holidayMusicMode is auto and falls back to ambientTrack when off', () => {
    const fakeCtx = makeFakeAudioContext();
    const dec = new TableAudioEngine({
      createAudioContext: () => fakeCtx as unknown as AudioContext,
      now: () => new Date(2026, 11, 23),
      initialConfig: { holidayMusicMode: 'auto', ambientTrack: 'evening_lounge' },
    });
    expect(dec.getActiveMotif()).toBe('winter_holidays');

    dec.updateConfig({ holidayMusicMode: 'off' });
    expect(dec.getActiveMotif()).toBe('evening_lounge');
    dec.dispose();

    const may = new TableAudioEngine({
      createAudioContext: () => fakeCtx as unknown as AudioContext,
      now: () => new Date(2026, 4, 15),
      initialConfig: { holidayMusicMode: 'auto', ambientTrack: 'fireside_acoustic' },
    });
    expect(may.getActiveMotif()).toBe('fireside_acoustic');
    may.dispose();
  });

  it('starts music loop when unlocked and enabled, pauses on hidden visibilitychange', async () => {
    vi.useFakeTimers();
    const fakeCtx = makeFakeAudioContext();
    const engine = new TableAudioEngine({
      createAudioContext: () => fakeCtx as unknown as AudioContext,
      initialConfig: { musicEnabled: true, musicVolume: 0.4 },
    });

    await engine.unlock();
    const initialCalls = fakeCtx.createOscillator.mock.calls.length;
    expect(initialCalls).toBeGreaterThan(0);

    // Simulate tab hidden -> interval stops
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(10_000);
    expect(fakeCtx.createOscillator.mock.calls.length).toBe(initialCalls);

    // Restore visible -> resumes
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(fakeCtx.createOscillator.mock.calls.length).toBeGreaterThan(initialCalls);

    engine.dispose();
  });
});
