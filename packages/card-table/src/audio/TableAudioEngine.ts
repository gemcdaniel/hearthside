import { resolveActiveHoliday, type HolidayId } from '@hearthside/ui';
import type { AmbientTrackId, HolidayMusicMode } from '../types';

export type TableMusicMotifId = AmbientTrackId | HolidayId;

export interface TableAudioConfig {
  readonly sfxEnabled: boolean;
  readonly sfxVolume: number; // 0..1
  readonly musicEnabled: boolean;
  readonly musicVolume: number; // 0..1
  readonly holidayMusicMode: HolidayMusicMode;
  readonly ambientTrack: AmbientTrackId;
}

export interface TableAudioEngineOptions {
  readonly createAudioContext?: () => AudioContext | null;
  readonly now?: () => Date;
  readonly initialConfig?: Partial<TableAudioConfig>;
}

const DEFAULT_CONFIG: TableAudioConfig = {
  sfxEnabled: true,
  sfxVolume: 0.75,
  musicEnabled: false,
  musicVolume: 0.35,
  holidayMusicMode: 'auto',
  ambientTrack: 'fireside_acoustic',
};

interface MotifSpec {
  readonly filterHz: number;
  readonly chordIntervalMs: number;
  readonly chordsHz: readonly (readonly number[])[];
  readonly wave: OscillatorType;
}

const MOTIF_SPECS: Readonly<Record<TableMusicMotifId, MotifSpec>> = {
  fireside_acoustic: {
    filterHz: 900,
    chordIntervalMs: 4200,
    wave: 'triangle',
    chordsHz: [
      [174.61, 220.0, 261.63, 329.63],
      [146.83, 220.0, 261.63, 329.63],
      [233.08, 293.66, 349.23, 440.0],
      [196.0, 246.94, 293.66, 392.0],
    ],
  },
  evening_lounge: {
    filterHz: 1400,
    chordIntervalMs: 4600,
    wave: 'sine',
    chordsHz: [
      [261.63, 329.63, 392.0, 493.88],
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 293.66, 349.23, 440.0],
    ],
  },
  winter_holidays: {
    filterHz: 1650,
    chordIntervalMs: 3600,
    wave: 'sine',
    chordsHz: [
      [261.63, 329.63, 392.0, 523.25],
      [293.66, 349.23, 440.0, 587.33],
      [246.94, 293.66, 392.0, 493.88],
      [261.63, 329.63, 392.0, 523.25],
    ],
  },
  new_year: {
    filterHz: 1900,
    chordIntervalMs: 3400,
    wave: 'triangle',
    chordsHz: [
      [293.66, 369.99, 440.0, 587.33],
      [246.94, 293.66, 369.99, 493.88],
      [196.0, 246.94, 293.66, 392.0],
      [220.0, 277.18, 329.63, 440.0],
    ],
  },
  valentines: {
    filterHz: 1150,
    chordIntervalMs: 4400,
    wave: 'sine',
    chordsHz: [
      [220.0, 277.18, 329.63, 415.3],
      [174.61, 220.0, 277.18, 329.63],
      [146.83, 185.0, 220.0, 277.18],
      [164.81, 207.65, 246.94, 329.63],
    ],
  },
  spring: {
    filterHz: 1750,
    chordIntervalMs: 3800,
    wave: 'sine',
    chordsHz: [
      [196.0, 246.94, 293.66, 392.0],
      [220.0, 261.63, 329.63, 440.0],
      [261.63, 329.63, 392.0, 493.88],
      [293.66, 369.99, 440.0, 523.25],
    ],
  },
  summer_fourth: {
    filterHz: 1850,
    chordIntervalMs: 3500,
    wave: 'triangle',
    chordsHz: [
      [261.63, 329.63, 392.0, 440.0],
      [174.61, 220.0, 261.63, 349.23],
      [196.0, 246.94, 293.66, 392.0],
      [261.63, 329.63, 392.0, 523.25],
    ],
  },
  halloween: {
    filterHz: 820,
    chordIntervalMs: 4100,
    wave: 'triangle',
    chordsHz: [
      [146.83, 174.61, 220.0, 261.63],
      [130.81, 155.56, 196.0, 233.08],
      [116.54, 146.83, 174.61, 220.0],
      [110.0, 138.59, 164.81, 207.65],
    ],
  },
  autumn: {
    filterHz: 950,
    chordIntervalMs: 4300,
    wave: 'triangle',
    chordsHz: [
      [164.81, 196.0, 246.94, 293.66],
      [130.81, 164.81, 196.0, 246.94],
      [146.83, 174.61, 220.0, 261.63],
      [123.47, 164.81, 196.0, 246.94],
    ],
  },
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

function defaultCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as Window & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  if (typeof Ctor !== 'function') {
    return null;
  }
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

export class TableAudioEngine {
  private readonly createCtx: () => AudioContext | null;
  private readonly now: () => Date;
  private config: TableAudioConfig;
  private ctx: AudioContext | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private chordIndex = 0;
  private unlocked = false;
  private hidden = false;
  private disposed = false;
  private activeMotif: TableMusicMotifId;
  private readonly handleVisibility = () => {
    this.hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (this.hidden) {
      this.stopMusicLoop();
    } else if (this.config.musicEnabled && this.unlocked) {
      this.startMusicLoop();
    }
  };

  constructor(options: TableAudioEngineOptions = {}) {
    this.createCtx = options.createAudioContext ?? defaultCreateAudioContext;
    this.now = options.now ?? (() => new Date());
    this.config = { ...DEFAULT_CONFIG, ...options.initialConfig };
    this.activeMotif = this.resolveMusicMotif(this.now());

    if (typeof document !== 'undefined') {
      this.hidden = document.visibilityState === 'hidden';
      document.addEventListener('visibilitychange', this.handleVisibility);
    }
  }

  public getConfig(): TableAudioConfig {
    return this.config;
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public getActiveMotif(): TableMusicMotifId {
    return this.activeMotif;
  }

  public resolveMusicMotif(date: Date = this.now()): TableMusicMotifId {
    if (this.config.holidayMusicMode === 'auto') {
      const holiday = resolveActiveHoliday(date, 'auto');
      if (holiday) {
        return holiday;
      }
    }
    return this.config.ambientTrack;
  }

  public async unlock(): Promise<void> {
    if (this.disposed) {
      return;
    }
    if (!this.ctx) {
      this.ctx = this.createCtx();
    }
    if (!this.ctx) {
      return;
    }
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      try {
        await this.ctx.resume();
      } catch {
        // Autoplay policy rejected; leave locked until next gesture.
        return;
      }
    }
    this.unlocked = true;
    if (this.config.musicEnabled && !this.hidden) {
      this.startMusicLoop();
    }
  }

  public updateConfig(patch: Partial<TableAudioConfig>): void {
    const prevMotif = this.activeMotif;
    this.config = {
      ...this.config,
      ...patch,
      sfxVolume: clamp01(patch.sfxVolume ?? this.config.sfxVolume),
      musicVolume: clamp01(patch.musicVolume ?? this.config.musicVolume),
    };
    this.activeMotif = this.resolveMusicMotif(this.now());

    if (this.musicGain && this.ctx) {
      const target = this.config.musicEnabled && !this.hidden ? this.config.musicVolume * 0.14 : 0;
      this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }

    if (!this.config.musicEnabled || this.hidden) {
      this.stopMusicLoop();
    } else if (this.unlocked) {
      if (prevMotif !== this.activeMotif) {
        this.stopMusicLoop();
        this.chordIndex = 0;
      }
      this.startMusicLoop();
    }
  }

  public playShuffle(): void {
    for (let i = 0; i < 6; i++) {
      this.playNoiseBurst(i * 0.045, 0.055, 1600 + i * 160, 0.28);
    }
  }

  public playDeal(): void {
    this.playNoiseBurst(0, 0.04, 2100, 0.22);
    this.playTone(320, 0, 0.035, 'triangle', 0.08);
  }

  public playCardSnap(): void {
    this.playNoiseBurst(0, 0.045, 1300, 0.34);
    this.playTone(190, 0, 0.055, 'triangle', 0.16);
  }

  public playCardDraw(): void {
    this.playNoiseBurst(0, 0.075, 1900, 0.2);
  }

  public playCardPass(): void {
    this.playNoiseBurst(0, 0.11, 1450, 0.18);
    this.playTone(440, 0.02, 0.06, 'sine', 0.06);
  }

  public playTrickSweep(): void {
    this.playNoiseBurst(0, 0.14, 1100, 0.26);
    this.playNoiseBurst(0.06, 0.1, 1600, 0.18);
  }

  public playChime(): void {
    this.playTone(523.25, 0, 0.18, 'sine', 0.2);
    this.playTone(659.25, 0.07, 0.22, 'sine', 0.18);
    this.playTone(783.99, 0.14, 0.3, 'sine', 0.16);
  }

  public playTurnPing(): void {
    this.playTone(880, 0, 0.14, 'sine', 0.14);
    this.playTone(1174.66, 0.06, 0.18, 'sine', 0.1);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopMusicLoop();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibility);
    }
    if (this.ctx && typeof this.ctx.close === 'function') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.musicGain = null;
  }

  private canPlaySfx(): boolean {
    return (
      !this.disposed &&
      this.unlocked &&
      this.config.sfxEnabled &&
      this.config.sfxVolume > 0 &&
      this.ctx !== null
    );
  }

  private playTone(
    freqHz: number,
    offsetSec: number,
    durationSec: number,
    type: OscillatorType,
    gainScale: number,
  ): void {
    if (!this.canPlaySfx() || !this.ctx) {
      return;
    }
    const start = this.ctx.currentTime + offsetSec;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqHz, start);
    const peak = Math.max(0.0001, this.config.sfxVolume * gainScale);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  }

  private playNoiseBurst(
    offsetSec: number,
    durationSec: number,
    filterHz: number,
    gainScale: number,
  ): void {
    if (!this.canPlaySfx() || !this.ctx || typeof this.ctx.createBuffer !== 'function') {
      return;
    }
    const sampleRate = this.ctx.sampleRate || 44100;
    const frameCount = Math.max(1, Math.floor(sampleRate * durationSec));
    const buffer = this.ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterHz, this.ctx.currentTime + offsetSec);
    filter.Q.setValueAtTime(1.1, this.ctx.currentTime + offsetSec);
    const gain = this.ctx.createGain();
    const start = this.ctx.currentTime + offsetSec;
    const peak = Math.max(0.0001, this.config.sfxVolume * gainScale);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(start);
    src.stop(start + durationSec + 0.02);
  }

  private ensureMusicBus(): GainNode | null {
    if (!this.ctx) {
      return null;
    }
    if (!this.musicGain) {
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      this.musicGain.connect(this.ctx.destination);
    }
    return this.musicGain;
  }

  private playMusicChord(): void {
    if (this.disposed || this.hidden || !this.config.musicEnabled || !this.ctx) {
      return;
    }
    const bus = this.ensureMusicBus();
    if (!bus) {
      return;
    }
    const spec = MOTIF_SPECS[this.activeMotif];
    const chord = spec.chordsHz[this.chordIndex % spec.chordsHz.length] ?? spec.chordsHz[0]!;
    this.chordIndex += 1;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(spec.filterHz, this.ctx.currentTime);
    filter.connect(bus);

    const start = this.ctx.currentTime;
    const durSec = spec.chordIntervalMs / 1000;
    for (const hz of chord) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = spec.wave;
      osc.frequency.setValueAtTime(hz, start);
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(0.22, start + 0.45);
      env.gain.exponentialRampToValueAtTime(0.0001, start + durSec);
      osc.connect(env);
      env.connect(filter);
      osc.start(start);
      osc.stop(start + durSec + 0.05);
    }
  }

  private startMusicLoop(): void {
    if (this.musicTimer !== null || this.disposed || this.hidden || !this.config.musicEnabled) {
      return;
    }
    const bus = this.ensureMusicBus();
    if (bus && this.ctx) {
      bus.gain.setTargetAtTime(this.config.musicVolume * 0.14, this.ctx.currentTime, 0.2);
    }
    const spec = MOTIF_SPECS[this.activeMotif];
    this.playMusicChord();
    this.musicTimer = setInterval(() => this.playMusicChord(), spec.chordIntervalMs);
  }

  private stopMusicLoop(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.12);
    }
  }
}
