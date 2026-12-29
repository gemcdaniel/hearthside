import { afterEach, describe, expect, it, vi } from 'vitest';
import { AMBIENT_TRACK_OPTIONS } from '../types';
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
    engine.playDiscDrop();
    engine.playPieceSlide();
    engine.playKingCrown();
    engine.playTileFlip();

    expect(fakeCtx.createOscillator.mock.calls.length).toBeGreaterThanOrEqual(14);
    expect(fakeCtx.createBufferSource.mock.calls.length).toBeGreaterThanOrEqual(14);

    const oscBefore = fakeCtx.createOscillator.mock.calls.length;
    engine.updateConfig({ sfxEnabled: false });
    engine.playTurnPing();
    expect(fakeCtx.createOscillator.mock.calls.length).toBe(oscBefore);

    engine.dispose();
  });

  it('switches immediately across all 5 ambient tracks via setAmbientTrack', async () => {
    vi.useFakeTimers();
    const fakeCtx = makeFakeAudioContext();
    const engine = new TableAudioEngine({
      createAudioContext: () => fakeCtx as unknown as AudioContext,
      now: () => new Date(2026, 4, 15),
      initialConfig: { musicEnabled: true, holidayMusicMode: 'off', musicVolume: 0.5 },
    });

    await engine.unlock();
    expect(AMBIENT_TRACK_OPTIONS).toHaveLength(5);

    for (const option of AMBIENT_TRACK_OPTIONS) {
      const before = fakeCtx.createOscillator.mock.calls.length;
      engine.setAmbientTrack(option.id);
      expect(engine.getActiveMotif()).toBe(option.id);
      if (option.id !== 'fireside_acoustic') {
        expect(fakeCtx.createOscillator.mock.calls.length).toBeGreaterThan(before);
      }
    }

    engine.dispose();
  });

  it('selects seasonal holiday motifs for auto dates and manual holidayThemeMode overrides', () => {
    const fakeCtx = makeFakeAudioContext();
    const dec = new TableAudioEngine({
      createAudioContext: () => fakeCtx as unknown as AudioContext,
      now: () => new Date(2026, 11, 23),
      initialConfig: { holidayMusicMode: 'auto', ambientTrack: 'evening_lounge' },
    });
    expect(dec.getActiveMotif()).toBe('winter_holidays');

    dec.setHolidayMusic('off');
    expect(dec.getActiveMotif()).toBe('evening_lounge');

    dec.setHolidayMusic('auto');
    dec.setHolidayTheme('halloween');
    expect(dec.getActiveMotif()).toBe('halloween');
    dec.dispose();

    const may = new TableAudioEngine({
      createAudioContext: () => fakeCtx as unknown as AudioContext,
      now: () => new Date(2026, 4, 15),
      initialConfig: { holidayMusicMode: 'auto', ambientTrack: 'cabin_jazz' },
    });
    expect(may.getActiveMotif()).toBe('cabin_jazz');
    may.setHolidayTheme('autumn');
    expect(may.getActiveMotif()).toBe('autumn');
    may.dispose();
  });

  it('supports live track preview and stops cleanly', async () => {
    vi.useFakeTimers();
    const fakeCtx = makeFakeAudioContext();
    const engine = new TableAudioEngine({
      createAudioContext: () => fakeCtx as unknown as AudioContext,
      now: () => new Date(2026, 4, 15),
      initialConfig: {
        musicEnabled: false,
        holidayMusicMode: 'off',
        ambientTrack: 'parlor_ragtime',
      },
    });

    await engine.startPreview();
    expect(engine.isPreviewing()).toBe(true);
    expect(engine.getActiveMotif()).toBe('parlor_ragtime');
    expect(fakeCtx.createOscillator.mock.calls.length).toBeGreaterThan(0);

    engine.stopPreview();
    expect(engine.isPreviewing()).toBe(false);
    const afterStop = fakeCtx.createOscillator.mock.calls.length;
    vi.advanceTimersByTime(5_000);
    expect(fakeCtx.createOscillator.mock.calls.length).toBe(afterStop);

    engine.dispose();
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

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(10_000);
    expect(fakeCtx.createOscillator.mock.calls.length).toBe(initialCalls);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(fakeCtx.createOscillator.mock.calls.length).toBeGreaterThan(initialCalls);

    engine.dispose();
  });

  it('plays Wonder Trail foley SFX when unlocked and respects mute', async () => {
    const fakeCtx = makeFakeAudioContext();
    const engine = new TableAudioEngine({
      createAudioContext: () => fakeCtx as unknown as AudioContext,
      initialConfig: { sfxEnabled: true, sfxVolume: 0.7, musicEnabled: false },
    });

    await engine.unlock();
    const before = fakeCtx.createOscillator.mock.calls.length;
    engine.playTrailHop(0);
    engine.playTrailHop(3);
    engine.playTrailShortcut();
    engine.playTrailSticky();
    engine.playTrailFanfare();
    expect(fakeCtx.createOscillator.mock.calls.length).toBeGreaterThan(before + 10);

    engine.updateConfig({ sfxEnabled: false });
    const mutedCount = fakeCtx.createOscillator.mock.calls.length;
    engine.playTrailHop(1);
    engine.playTrailShortcut();
    engine.playTrailSticky();
    engine.playTrailFanfare();
    expect(fakeCtx.createOscillator.mock.calls.length).toBe(mutedCount);

    engine.dispose();
  });

  it('plays Yacht and Farkle dice foley SFX and respects mute', async () => {
    const fakeCtx = makeFakeAudioContext();
    const engine = new TableAudioEngine({
      createAudioContext: () => fakeCtx as unknown as AudioContext,
      initialConfig: { sfxEnabled: true, sfxVolume: 0.7, musicEnabled: false },
    });

    await engine.unlock();
    const before = fakeCtx.createOscillator.mock.calls.length;
    engine.playDiceHold();
    engine.playScoreBank();
    engine.playFarkleBust();
    engine.playYachtFanfare();
    expect(fakeCtx.createOscillator.mock.calls.length).toBeGreaterThan(before + 10);

    engine.updateConfig({ sfxEnabled: false });
    const muted = fakeCtx.createOscillator.mock.calls.length;
    engine.playDiceHold();
    engine.playScoreBank();
    engine.playFarkleBust();
    engine.playYachtFanfare();
    expect(fakeCtx.createOscillator.mock.calls.length).toBe(muted);

    engine.dispose();
  });

  it('plays Dominoes foley SFX and respects mute', async () => {
    const fakeCtx = makeFakeAudioContext();
    const engine = new TableAudioEngine({
      createAudioContext: () => fakeCtx as unknown as AudioContext,
      initialConfig: { sfxEnabled: true, sfxVolume: 0.7, musicEnabled: false },
    });

    await engine.unlock();
    const before = fakeCtx.createOscillator.mock.calls.length;
    engine.playDominoClack();
    engine.playDominoDraw();
    expect(fakeCtx.createOscillator.mock.calls.length).toBeGreaterThan(before);

    engine.updateConfig({ sfxEnabled: false });
    const muted = fakeCtx.createOscillator.mock.calls.length;
    engine.playDominoClack();
    engine.playDominoDraw();
    expect(fakeCtx.createOscillator.mock.calls.length).toBe(muted);

    engine.dispose();
  });
});
