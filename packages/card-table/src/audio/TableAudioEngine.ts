import { resolveActiveHoliday, type HolidayId, type HolidayThemeMode } from '@hearthside/ui';
import type { AmbientTrackId, CharacterId, HolidayMusicMode } from '../types';

export type TableMusicMotifId = AmbientTrackId | HolidayId;

export interface TableAudioConfig {
  readonly sfxEnabled: boolean;
  readonly sfxVolume: number; // 0..1
  readonly musicEnabled: boolean;
  readonly musicVolume: number; // 0..1
  readonly voiceEnabled?: boolean;
  readonly voiceVolume?: number; // 0..1
  readonly holidayMusicMode: HolidayMusicMode;
  readonly holidayThemeMode: HolidayThemeMode;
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
  voiceEnabled: true,
  voiceVolume: 0.85,
  holidayMusicMode: 'auto',
  holidayThemeMode: 'auto',
  ambientTrack: 'fireside_acoustic',
};

interface CharacterVoiceProfile {
  readonly baseHz: number;
  readonly ratios: readonly [number, number, number];
  readonly glideRatios: readonly [number, number, number];
  readonly wave: OscillatorType;
  readonly overtoneWave: OscillatorType;
  readonly filterHz: number;
  readonly stepSec: number;
  readonly noteDurSec: number;
}

const CHARACTER_VOICE_PROFILES: Readonly<Record<CharacterId, CharacterVoiceProfile>> = {
  zorp: {
    baseHz: 392,
    ratios: [1.0, 1.33, 1.18],
    glideRatios: [1.12, 1.48, 1.06],
    wave: 'triangle',
    overtoneWave: 'sine',
    filterHz: 2100,
    stepSec: 0.145,
    noteDurSec: 0.135,
  },
  pip: {
    baseHz: 540,
    ratios: [1.0, 1.25, 1.5],
    glideRatios: [1.18, 1.38, 1.62],
    wave: 'sine',
    overtoneWave: 'triangle',
    filterHz: 2800,
    stepSec: 0.125,
    noteDurSec: 0.115,
  },
  aurelia: {
    baseHz: 432,
    ratios: [1.0, 1.19, 1.34],
    glideRatios: [1.04, 1.22, 1.28],
    wave: 'sine',
    overtoneWave: 'sine',
    filterHz: 1900,
    stepSec: 0.17,
    noteDurSec: 0.175,
  },
  barnaby: {
    baseHz: 235,
    ratios: [1.0, 1.12, 0.94],
    glideRatios: [1.08, 1.05, 0.9],
    wave: 'triangle',
    overtoneWave: 'sine',
    filterHz: 1050,
    stepSec: 0.175,
    noteDurSec: 0.165,
  },
  nana_ruth: {
    baseHz: 302,
    ratios: [1.0, 1.18, 1.06],
    glideRatios: [1.05, 1.2, 1.02],
    wave: 'sine',
    overtoneWave: 'triangle',
    filterHz: 1350,
    stepSec: 0.18,
    noteDurSec: 0.18,
  },
  leo: {
    baseHz: 349,
    ratios: [1.0, 1.2, 1.42],
    glideRatios: [1.06, 1.26, 1.36],
    wave: 'triangle',
    overtoneWave: 'sine',
    filterHz: 1850,
    stepSec: 0.14,
    noteDurSec: 0.135,
  },
  captain_sal: {
    baseHz: 185,
    ratios: [1.0, 0.92, 1.18],
    glideRatios: [1.08, 0.88, 1.12],
    wave: 'sawtooth',
    overtoneWave: 'triangle',
    filterHz: 860,
    stepSec: 0.165,
    noteDurSec: 0.155,
  },
  maya: {
    baseHz: 370,
    ratios: [1.0, 1.25, 1.12],
    glideRatios: [1.04, 1.28, 1.1],
    wave: 'triangle',
    overtoneWave: 'sine',
    filterHz: 1750,
    stepSec: 0.15,
    noteDurSec: 0.14,
  },
};

interface MotifArrangement {
  readonly filterHz: number;
  readonly stepMs: number;
  readonly wave: OscillatorType;
  readonly melodyWave: OscillatorType;
  readonly chordsHz: readonly (readonly number[])[];
  readonly bassHz: readonly number[];
  readonly melodyHz: readonly (number | null)[];
  readonly pattern:
    | 'arpeggio_3_4'
    | 'lounge_brush'
    | 'walking_jazz'
    | 'nocturne'
    | 'ragtime'
    | 'waltz_bells'
    | 'pizzicato'
    | 'folk'
    | 'harp_flute'
    | 'chimes';
  readonly attackSec: number;
  readonly releaseRatio: number;
  readonly brushAccent?: boolean;
}

const MOTIF_ARRANGEMENTS: Readonly<Record<TableMusicMotifId, MotifArrangement>> = {
  // 5 Standard Cozy Tabletop Tracks
  fireside_acoustic: {
    filterHz: 1100,
    stepMs: 420,
    wave: 'triangle',
    melodyWave: 'sine',
    pattern: 'arpeggio_3_4',
    attackSec: 0.02,
    releaseRatio: 2.2,
    chordsHz: [
      [174.61, 220.0, 261.63, 329.63],
      [146.83, 220.0, 261.63, 293.66],
      [233.08, 293.66, 349.23, 440.0],
      [196.0, 246.94, 293.66, 349.23],
    ],
    bassHz: [87.31, 73.42, 116.54, 98.0],
    melodyHz: [
      329.63,
      null,
      293.66,
      261.63,
      null,
      220.0,
      293.66,
      null,
      349.23,
      329.63,
      null,
      261.63,
    ],
  },
  evening_lounge: {
    filterHz: 1450,
    stepMs: 520,
    wave: 'sine',
    melodyWave: 'triangle',
    pattern: 'lounge_brush',
    attackSec: 0.08,
    releaseRatio: 3.1,
    brushAccent: true,
    chordsHz: [
      [261.63, 311.13, 392.0, 493.88],
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66, 440.0],
    ],
    bassHz: [65.41, 110.0, 87.31, 98.0],
    melodyHz: [493.88, null, 440.0, 392.0, null, 329.63, 392.0, null, 440.0, 493.88, null, null],
  },
  cabin_jazz: {
    filterHz: 1650,
    stepMs: 360,
    wave: 'triangle',
    melodyWave: 'sine',
    pattern: 'walking_jazz',
    attackSec: 0.03,
    releaseRatio: 1.9,
    brushAccent: true,
    chordsHz: [
      [233.08, 293.66, 349.23, 440.0],
      [196.0, 246.94, 293.66, 392.0],
      [261.63, 329.63, 392.0, 466.16],
      [174.61, 220.0, 261.63, 349.23],
    ],
    bassHz: [116.54, 130.81, 146.83, 155.56, 98.0, 110.0, 123.47, 130.81],
    melodyHz: [440.0, null, 523.25, 493.88, null, 440.0, 392.0, null, 466.16, 440.0, 349.23, null],
  },
  rainy_parlor: {
    filterHz: 860,
    stepMs: 680,
    wave: 'sine',
    melodyWave: 'sine',
    pattern: 'nocturne',
    attackSec: 0.14,
    releaseRatio: 3.6,
    chordsHz: [
      [164.81, 196.0, 246.94, 293.66],
      [130.81, 164.81, 196.0, 246.94],
      [146.83, 174.61, 220.0, 261.63],
      [123.47, 146.83, 196.0, 246.94],
    ],
    bassHz: [82.41, 65.41, 73.42, 61.74],
    melodyHz: [392.0, null, null, 329.63, 293.66, null, 246.94, null, 329.63, null, 293.66, null],
  },
  parlor_ragtime: {
    filterHz: 2100,
    stepMs: 250,
    wave: 'triangle',
    melodyWave: 'square',
    pattern: 'ragtime',
    attackSec: 0.015,
    releaseRatio: 1.3,
    chordsHz: [
      [261.63, 329.63, 392.0],
      [293.66, 369.99, 440.0],
      [196.0, 246.94, 349.23],
      [261.63, 329.63, 392.0],
    ],
    bassHz: [130.81, 98.0, 146.83, 110.0, 98.0, 123.47, 130.81, 98.0],
    melodyHz: [
      523.25,
      587.33,
      659.25,
      523.25,
      659.25,
      null,
      587.33,
      440.0,
      493.88,
      587.33,
      523.25,
      null,
    ],
  },

  // 7 Seasonal Holiday Arrangements
  winter_holidays: {
    filterHz: 2200,
    stepMs: 390,
    wave: 'sine',
    melodyWave: 'sine',
    pattern: 'waltz_bells',
    attackSec: 0.015,
    releaseRatio: 2.8,
    chordsHz: [
      [261.63, 329.63, 392.0, 523.25],
      [293.66, 349.23, 440.0, 587.33],
      [246.94, 293.66, 392.0, 493.88],
      [261.63, 329.63, 392.0, 523.25],
    ],
    bassHz: [130.81, 146.83, 98.0, 130.81],
    melodyHz: [
      659.25,
      659.25,
      659.25,
      659.25,
      783.99,
      523.25,
      587.33,
      659.25,
      null,
      698.46,
      659.25,
      523.25,
    ],
  },
  new_year: {
    filterHz: 2300,
    stepMs: 340,
    wave: 'triangle',
    melodyWave: 'sine',
    pattern: 'chimes',
    attackSec: 0.02,
    releaseRatio: 2.4,
    chordsHz: [
      [293.66, 369.99, 440.0, 587.33],
      [246.94, 293.66, 369.99, 493.88],
      [196.0, 246.94, 293.66, 392.0],
      [220.0, 277.18, 329.63, 440.0],
    ],
    bassHz: [146.83, 123.47, 98.0, 110.0],
    melodyHz: [
      587.33,
      null,
      739.99,
      880.0,
      739.99,
      null,
      587.33,
      659.25,
      739.99,
      587.33,
      null,
      null,
    ],
  },
  valentines: {
    filterHz: 1500,
    stepMs: 460,
    wave: 'sine',
    melodyWave: 'sine',
    pattern: 'harp_flute',
    attackSec: 0.06,
    releaseRatio: 2.8,
    chordsHz: [
      [220.0, 277.18, 329.63, 415.3],
      [174.61, 220.0, 277.18, 329.63],
      [146.83, 185.0, 220.0, 277.18],
      [164.81, 207.65, 246.94, 329.63],
    ],
    bassHz: [110.0, 87.31, 73.42, 82.41],
    melodyHz: [
      554.37,
      null,
      659.25,
      554.37,
      493.88,
      null,
      440.0,
      493.88,
      554.37,
      null,
      415.3,
      null,
    ],
  },
  spring: {
    filterHz: 1850,
    stepMs: 380,
    wave: 'sine',
    melodyWave: 'sine',
    pattern: 'harp_flute',
    attackSec: 0.04,
    releaseRatio: 2.6,
    chordsHz: [
      [196.0, 246.94, 293.66, 392.0],
      [220.0, 261.63, 329.63, 440.0],
      [261.63, 329.63, 392.0, 493.88],
      [293.66, 369.99, 440.0, 523.25],
    ],
    bassHz: [98.0, 110.0, 130.81, 146.83],
    melodyHz: [
      587.33,
      493.88,
      392.0,
      523.25,
      440.0,
      null,
      659.25,
      587.33,
      493.88,
      null,
      392.0,
      null,
    ],
  },
  summer_fourth: {
    filterHz: 2050,
    stepMs: 320,
    wave: 'triangle',
    melodyWave: 'sine',
    pattern: 'chimes',
    attackSec: 0.02,
    releaseRatio: 2.0,
    chordsHz: [
      [261.63, 329.63, 392.0, 440.0],
      [174.61, 220.0, 261.63, 349.23],
      [196.0, 246.94, 293.66, 392.0],
      [261.63, 329.63, 392.0, 523.25],
    ],
    bassHz: [130.81, 87.31, 98.0, 130.81],
    melodyHz: [
      523.25,
      659.25,
      783.99,
      null,
      698.46,
      659.25,
      587.33,
      null,
      523.25,
      587.33,
      659.25,
      null,
    ],
  },
  halloween: {
    filterHz: 980,
    stepMs: 310,
    wave: 'triangle',
    melodyWave: 'triangle',
    pattern: 'pizzicato',
    attackSec: 0.01,
    releaseRatio: 0.95,
    chordsHz: [
      [146.83, 174.61, 220.0, 261.63],
      [130.81, 155.56, 196.0, 233.08],
      [116.54, 146.83, 174.61, 220.0],
      [110.0, 138.59, 164.81, 207.65],
    ],
    bassHz: [73.42, 110.0, 65.41, 98.0, 58.27, 87.31, 55.0, 82.41],
    melodyHz: [
      440.0,
      null,
      349.23,
      329.63,
      293.66,
      null,
      415.3,
      392.0,
      349.23,
      329.63,
      293.66,
      null,
    ],
  },
  autumn: {
    filterHz: 1120,
    stepMs: 440,
    wave: 'triangle',
    melodyWave: 'sine',
    pattern: 'folk',
    attackSec: 0.04,
    releaseRatio: 2.5,
    chordsHz: [
      [164.81, 196.0, 246.94, 293.66],
      [130.81, 164.81, 196.0, 246.94],
      [146.83, 174.61, 220.0, 261.63],
      [123.47, 164.81, 196.0, 246.94],
    ],
    bassHz: [82.41, 65.41, 73.42, 61.74],
    melodyHz: [
      392.0,
      329.63,
      293.66,
      null,
      329.63,
      261.63,
      293.66,
      null,
      349.23,
      329.63,
      246.94,
      null,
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
  private stepIndex = 0;
  private unlocked = false;
  private hidden = false;
  private disposed = false;
  private previewing = false;
  private previewMotif: TableMusicMotifId | null = null;
  private activeMotif: TableMusicMotifId;

  private readonly handleVisibility = () => {
    this.hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (this.hidden) {
      this.stopMusicLoop();
    } else if (this.shouldPlayMusic() && this.unlocked) {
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

  public isPreviewing(): boolean {
    return this.previewing;
  }

  public getActiveMotif(): TableMusicMotifId {
    return this.previewMotif ?? this.activeMotif;
  }

  public resolveMusicMotif(date: Date = this.now()): TableMusicMotifId {
    if (this.config.holidayMusicMode === 'auto') {
      const holiday = resolveActiveHoliday(date, this.config.holidayThemeMode);
      if (holiday) {
        return holiday;
      }
    }
    return this.config.ambientTrack;
  }

  public setAmbientTrack(trackId: AmbientTrackId): void {
    this.updateConfig({ ambientTrack: trackId });
  }

  public setHolidayMusic(mode: HolidayMusicMode): void {
    this.updateConfig({ holidayMusicMode: mode });
  }

  public setHolidayTheme(mode: HolidayThemeMode): void {
    this.updateConfig({ holidayThemeMode: mode });
  }

  public async startPreview(motif?: TableMusicMotifId): Promise<void> {
    this.previewing = true;
    this.previewMotif = motif ?? null;
    this.activeMotif = this.resolveMusicMotif(this.now());
    await this.unlock();
    this.restartMusicLoop();
  }

  public stopPreview(): void {
    if (!this.previewing) {
      return;
    }
    this.previewing = false;
    this.previewMotif = null;
    if (!this.config.musicEnabled || this.hidden) {
      this.stopMusicLoop();
    } else if (this.unlocked) {
      this.restartMusicLoop();
    }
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
        return;
      }
    }
    this.unlocked = true;
    if (this.shouldPlayMusic() && !this.hidden) {
      this.startMusicLoop();
    }
  }

  public updateConfig(patch: Partial<TableAudioConfig>): void {
    const prevEffective = this.getActiveMotif();
    this.config = {
      ...this.config,
      ...patch,
      sfxVolume: clamp01(patch.sfxVolume ?? this.config.sfxVolume),
      musicVolume: clamp01(patch.musicVolume ?? this.config.musicVolume),
      voiceEnabled: patch.voiceEnabled ?? this.config.voiceEnabled ?? true,
      voiceVolume: clamp01(patch.voiceVolume ?? this.config.voiceVolume ?? 0.85),
    };
    this.activeMotif = this.resolveMusicMotif(this.now());
    const nextEffective = this.getActiveMotif();

    if (this.musicGain && this.ctx) {
      const target = this.shouldPlayMusic() && !this.hidden ? this.getEffectiveMusicGain() : 0;
      this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }

    if (!this.shouldPlayMusic() || this.hidden) {
      this.stopMusicLoop();
    } else if (this.unlocked) {
      if (prevEffective !== nextEffective) {
        this.restartMusicLoop();
      } else {
        this.startMusicLoop();
      }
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

  public playPegTap(): void {
    // Crisp wooden peg-into-board tap for Cribbage scoring jumps.
    this.playNoiseBurst(0, 0.025, 950, 0.32);
    this.playTone(540, 0, 0.032, 'triangle', 0.22);
    this.playTone(280, 0.008, 0.028, 'sine', 0.14);
  }

  public playDiscDrop(): void {
    // Warm wooden clack + subtle bounce for Connect Four gravity drop.
    this.playNoiseBurst(0, 0.03, 620, 0.36);
    this.playTone(210, 0, 0.045, 'triangle', 0.28);
    this.playNoiseBurst(0.085, 0.02, 740, 0.2);
    this.playTone(260, 0.085, 0.032, 'sine', 0.16);
  }

  public playPieceSlide(): void {
    // Soft brushed wood slide + crisp landing tap for Checkers moves.
    this.playNoiseBurst(0, 0.075, 1100, 0.16);
    this.playTone(320, 0.068, 0.036, 'triangle', 0.2);
    this.playNoiseBurst(0.068, 0.022, 820, 0.26);
  }

  public playKingCrown(): void {
    // Wooden tap + ascending regal chime triad for Checkers promotion.
    this.playPieceSlide();
    this.playTone(587.33, 0.09, 0.18, 'sine', 0.18);
    this.playTone(783.99, 0.15, 0.22, 'sine', 0.16);
    this.playTone(1046.5, 0.22, 0.28, 'sine', 0.14);
  }

  public playDiceRoll(): void {
    // Crisp wooden dice rattle + settle taps for Backgammon rolls.
    const offsets = [0, 0.055, 0.11, 0.17, 0.235, 0.31];
    offsets.forEach((delay, i) => {
      const pitch = 780 + ((i * 190) % 480);
      this.playNoiseBurst(delay, 0.026, pitch, 0.24 - i * 0.018);
      this.playTone(340 + i * 35, delay, 0.024, 'triangle', 0.16 - i * 0.012);
    });
    this.playTone(260, 0.36, 0.04, 'sine', 0.18);
  }

  public playStoneDrop(): void {
    // Warm resonant glass/pebble click for Mancala sequential sowing.
    this.playNoiseBurst(0, 0.018, 2200, 0.2);
    this.playTone(760, 0, 0.055, 'sine', 0.22);
    this.playTone(1140, 0.004, 0.04, 'triangle', 0.12);
  }

  public playCheckerSlide(): void {
    // Soft wooden slide + crisp tap for Backgammon checker moves & bar hits.
    this.playNoiseBurst(0, 0.065, 1050, 0.15);
    this.playTone(290, 0.058, 0.036, 'triangle', 0.22);
    this.playNoiseBurst(0.058, 0.02, 780, 0.25);
  }

  public playChessMove(): void {
    // Warm resonant wooden piece placement for Chess moves.
    this.playNoiseBurst(0, 0.028, 860, 0.28);
    this.playTone(240, 0, 0.045, 'triangle', 0.22);
    this.playTone(480, 0.006, 0.025, 'sine', 0.09);
  }

  public playChessCapture(): void {
    // Crisp heavier wood clack for Chess captures.
    this.playNoiseBurst(0, 0.035, 1280, 0.36);
    this.playTone(195, 0, 0.055, 'triangle', 0.28);
    this.playNoiseBurst(0.028, 0.024, 920, 0.22);
  }

  public playChessCheck(): void {
    // Subtle alert chime paired with wooden placement for Chess check.
    this.playChessMove();
    this.playTone(698.46, 0.04, 0.16, 'sine', 0.16);
    this.playTone(880, 0.09, 0.2, 'sine', 0.12);
  }

  public playTileFlip(): void {
    // Crisp ceramic/wood disc flip for Reversi captures.
    this.playNoiseBurst(0, 0.02, 1650, 0.24);
    this.playTone(690, 0, 0.028, 'triangle', 0.16);
    this.playTone(920, 0.03, 0.032, 'sine', 0.12);
  }

  public playTrailHop(stepIndex = 0): void {
    // Cheerful ascending wooden/marimba hop tap for Wonder Trail stepping stones.
    const semitones = Math.min(Math.max(0, stepIndex), 10);
    const freq = 392 * Math.pow(2, semitones / 12);
    this.playNoiseBurst(0, 0.016, 1450, 0.16);
    this.playTone(freq, 0, 0.09, 'triangle', 0.2);
    this.playTone(freq * 2, 0.005, 0.055, 'sine', 0.08);
  }

  public playTrailShortcut(): void {
    // Bright celebratory chime arpeggio for Wonder Trail shortcuts & bridges.
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((hz, idx) => {
      this.playTone(hz, idx * 0.065, 0.22, 'sine', 0.16 - idx * 0.015);
      this.playTone(hz * 1.5, idx * 0.065 + 0.01, 0.14, 'triangle', 0.05);
    });
  }

  public playTrailSticky(): void {
    // Playful soft comedic boing/squish for Wonder Trail sticky spaces.
    if (!this.canPlaySfx() || !this.ctx) {
      return;
    }
    const start = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, start);
    if (typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
      osc.frequency.exponentialRampToValueAtTime(115, start + 0.12);
      osc.frequency.exponentialRampToValueAtTime(165, start + 0.22);
    }
    const peak = Math.max(0.0001, this.config.sfxVolume * 0.22);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.26);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(start);
    osc.stop(start + 0.28);
    this.playNoiseBurst(0, 0.07, 420, 0.18);
  }

  public playTrailFanfare(): void {
    // Warm victory flourish for reaching the Finish castle/keep/station.
    const chord = [
      { hz: 523.25, offset: 0, dur: 0.2 },
      { hz: 659.25, offset: 0.09, dur: 0.22 },
      { hz: 783.99, offset: 0.18, dur: 0.26 },
      { hz: 1046.5, offset: 0.28, dur: 0.45 },
      { hz: 783.99, offset: 0.28, dur: 0.42 },
      { hz: 659.25, offset: 0.28, dur: 0.42 },
    ];
    chord.forEach((n) => {
      this.playTone(n.hz, n.offset, n.dur, 'triangle', 0.14);
      this.playTone(n.hz, n.offset, n.dur, 'sine', 0.11);
    });
  }

  public playDiceHold(): void {
    // Crisp wooden/ivory click when locking or releasing a die.
    this.playNoiseBurst(0, 0.015, 1950, 0.2);
    this.playTone(620, 0, 0.04, 'triangle', 0.18);
  }

  public playScoreBank(): void {
    // Warm parlor tally chime when committing a scorecard category or banking Farkle points.
    this.playTone(523.25, 0, 0.14, 'sine', 0.15);
    this.playTone(659.25, 0.06, 0.18, 'sine', 0.16);
    this.playTone(783.99, 0.12, 0.24, 'triangle', 0.14);
  }

  public playFarkleBust(): void {
    // Playful low wood-thud/slide sound on a Farkle bust.
    if (!this.canPlaySfx() || !this.ctx) {
      return;
    }
    const start = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, start);
    if (typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
      osc.frequency.exponentialRampToValueAtTime(78, start + 0.24);
    }
    const peak = Math.max(0.0001, this.config.sfxVolume * 0.25);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(start);
    osc.stop(start + 0.3);
    this.playNoiseBurst(0.02, 0.11, 360, 0.22);
  }

  public playYachtFanfare(): void {
    // Celebratory flourish on Five of a Kind (Yacht) or Hot Dice.
    const notes = [
      { hz: 523.25, offset: 0, dur: 0.14 },
      { hz: 659.25, offset: 0.07, dur: 0.14 },
      { hz: 783.99, offset: 0.14, dur: 0.16 },
      { hz: 1046.5, offset: 0.22, dur: 0.42 },
      { hz: 1318.5, offset: 0.28, dur: 0.38 },
    ];
    notes.forEach((n) => {
      this.playTone(n.hz, n.offset, n.dur, 'sine', 0.16);
      this.playTone(n.hz, n.offset, n.dur, 'triangle', 0.09);
    });
  }

  public playDominoClack(): void {
    // Crisp dry ivory/bone click on domino placement.
    if (!this.canPlaySfx() || !this.ctx) {
      return;
    }
    const start = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1420, start);
    if (typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
      osc.frequency.exponentialRampToValueAtTime(420, start + 0.038);
    }
    const peak = Math.max(0.0001, this.config.sfxVolume * 0.24);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.055);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(start);
    osc.stop(start + 0.065);
    this.playNoiseBurst(0, 0.032, 2900, 0.18);
  }

  public playDominoDraw(): void {
    // Soft tile slide/shuffle when drawing from the boneyard.
    this.playNoiseBurst(0, 0.09, 1350, 0.14);
    this.playTone(620, 0.025, 0.05, 'triangle', 0.05);
  }

  public playCharacterVoiceCue(characterId: CharacterId, volume01?: number): void {
    if (this.disposed) {
      return;
    }
    const voiceEnabled = this.config.voiceEnabled ?? true;
    const effectiveVolume =
      volume01 !== undefined
        ? clamp01(volume01)
        : voiceEnabled
          ? clamp01(this.config.voiceVolume ?? 0.85)
          : 0;
    if (effectiveVolume <= 0 || (volume01 === undefined && !voiceEnabled)) {
      return;
    }

    if (!this.ctx) {
      this.ctx = this.createCtx();
    }
    if (!this.ctx || this.ctx.state === 'closed') {
      return;
    }

    const scheduleCadence = () => {
      if (this.disposed || !this.ctx || this.ctx.state === 'closed') {
        return;
      }
      try {
        const profile = CHARACTER_VOICE_PROFILES[characterId] ?? CHARACTER_VOICE_PROFILES.maya;
        const baseStart = this.ctx.currentTime + 0.01;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(profile.filterHz, baseStart);
        filter.Q.setValueAtTime(1.4, baseStart);
        filter.connect(this.ctx.destination);

        const masterPeak = Math.max(0.0001, effectiveVolume * 0.16);
        for (let i = 0; i < 3; i += 1) {
          const start = baseStart + i * profile.stepSec;
          const end = start + profile.noteDurSec;
          const freq = profile.baseHz * (profile.ratios[i] ?? 1);
          const glideFreq = profile.baseHz * (profile.glideRatios[i] ?? 1);

          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = profile.wave;
          osc.frequency.setValueAtTime(freq, start);
          if (typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
            osc.frequency.exponentialRampToValueAtTime(
              glideFreq,
              start + profile.noteDurSec * 0.72,
            );
          }

          const syllablePeak = i === 1 ? masterPeak * 1.12 : masterPeak * (i === 0 ? 0.92 : 0.88);
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.linearRampToValueAtTime(syllablePeak, start + 0.018);
          gain.gain.exponentialRampToValueAtTime(0.0001, end);

          osc.connect(gain);
          gain.connect(filter);
          osc.start(start);
          osc.stop(end + 0.025);

          const overtone = this.ctx.createOscillator();
          const overtoneGain = this.ctx.createGain();
          overtone.type = profile.overtoneWave;
          overtone.frequency.setValueAtTime(freq * 1.5, start);
          overtoneGain.gain.setValueAtTime(0.0001, start);
          overtoneGain.gain.linearRampToValueAtTime(syllablePeak * 0.28, start + 0.02);
          overtoneGain.gain.exponentialRampToValueAtTime(0.0001, end * 0.99);
          overtone.connect(overtoneGain);
          overtoneGain.connect(filter);
          overtone.start(start);
          overtone.stop(end + 0.02);
        }
      } catch {
        // Ignore AudioContext errors in headless/SSR/test environments.
      }
    };

    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      void this.unlock().then(() => {
        if (!this.disposed && this.ctx && this.ctx.state === 'running') {
          scheduleCadence();
        }
      });
      return;
    }

    this.unlocked = true;
    scheduleCadence();
  }

  public reopen(): void {
    if (!this.disposed) {
      return;
    }
    this.disposed = false;
    if (typeof document !== 'undefined') {
      this.hidden = document.visibilityState === 'hidden';
      document.addEventListener('visibilitychange', this.handleVisibility);
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.previewing = false;
    this.previewMotif = null;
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

  private shouldPlayMusic(): boolean {
    return this.previewing || this.config.musicEnabled;
  }

  private getEffectiveMusicGain(): number {
    const baseVol = this.previewing
      ? Math.max(0.35, this.config.musicVolume)
      : this.config.musicVolume;
    return baseVol * 0.18;
  }

  private canPlaySfx(): boolean {
    return (
      !this.disposed &&
      this.unlocked &&
      this.config.sfxEnabled &&
      this.config.sfxVolume > 0 &&
      this.ctx !== null &&
      this.ctx.state !== 'closed'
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

  private resetMusicBusForTrackSwitch(): void {
    if (this.musicGain && this.ctx) {
      const oldBus = this.musicGain;
      try {
        oldBus.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
      } catch {
        // Ignore closed context.
      }
      this.musicGain = null;
      setTimeout(() => {
        try {
          oldBus.disconnect();
        } catch {
          // Already disconnected.
        }
      }, 300);
    }
  }

  private playVoice(
    bus: GainNode,
    hz: number,
    wave: OscillatorType,
    attackSec: number,
    durSec: number,
    level: number,
    filterHz: number,
  ): void {
    if (!this.ctx) {
      return;
    }
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterHz, this.ctx.currentTime);
    filter.connect(bus);

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    const start = this.ctx.currentTime;
    osc.type = wave;
    osc.frequency.setValueAtTime(hz, start);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(level, start + attackSec);
    env.gain.exponentialRampToValueAtTime(0.0001, start + durSec);
    osc.connect(env);
    env.connect(filter);
    osc.start(start);
    osc.stop(start + durSec + 0.04);
  }

  private playBrushTick(bus: GainNode): void {
    if (!this.ctx || typeof this.ctx.createBuffer !== 'function') {
      return;
    }
    const durSec = 0.055;
    const sampleRate = this.ctx.sampleRate || 44100;
    const frameCount = Math.max(1, Math.floor(sampleRate * durSec));
    const buffer = this.ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(2400, this.ctx.currentTime);
    const gain = this.ctx.createGain();
    const start = this.ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.055, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durSec);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    src.start(start);
    src.stop(start + durSec + 0.02);
  }

  private playMusicStep(): void {
    if (
      this.disposed ||
      this.hidden ||
      !this.shouldPlayMusic() ||
      !this.ctx ||
      this.ctx.state === 'closed'
    ) {
      return;
    }
    try {
      const bus = this.ensureMusicBus();
      if (!bus) {
        return;
      }
      const motif = this.getActiveMotif();
      const spec = MOTIF_ARRANGEMENTS[motif];
      const step = this.stepIndex;
      this.stepIndex += 1;

      const barIndex = Math.floor(step / 3) % spec.chordsHz.length;
      const chord = spec.chordsHz[barIndex] ?? spec.chordsHz[0]!;
      const stepSec = spec.stepMs / 1000;
      const durSec = stepSec * spec.releaseRatio;

      // Arpeggiated chord note per step (keeps loops lively and distinct).
      const chordNote = chord[step % chord.length] ?? chord[0]!;
      this.playVoice(bus, chordNote, spec.wave, spec.attackSec, durSec, 0.24, spec.filterHz);

      // Downbeat bass note + full chord shimmer on bar start.
      if (step % 3 === 0) {
        const bassNote = spec.bassHz[Math.floor(step / 3) % spec.bassHz.length] ?? spec.bassHz[0]!;
        this.playVoice(
          bus,
          bassNote,
          'triangle',
          spec.attackSec,
          durSec * 1.15,
          0.28,
          spec.filterHz * 0.8,
        );
        if (
          spec.pattern === 'lounge_brush' ||
          spec.pattern === 'nocturne' ||
          spec.pattern === 'folk'
        ) {
          for (const hz of chord) {
            this.playVoice(
              bus,
              hz,
              spec.wave,
              spec.attackSec * 1.5,
              durSec * 1.1,
              0.09,
              spec.filterHz,
            );
          }
        }
      }

      // Distinct melodic voice when step has a melody pitch.
      const melNote = spec.melodyHz[step % spec.melodyHz.length];
      if (melNote !== null && melNote !== undefined) {
        this.playVoice(
          bus,
          melNote,
          spec.melodyWave,
          spec.attackSec,
          stepSec * 1.55,
          0.16,
          spec.filterHz * 1.2,
        );
      }

      // Soft brushed percussion for lounge / walking jazz.
      if (spec.brushAccent && step % 2 === 1) {
        this.playBrushTick(bus);
      }
    } catch {
      // Ignore AudioContext teardown / hardware errors cleanly.
    }
  }

  private restartMusicLoop(): void {
    this.stopMusicLoop();
    this.resetMusicBusForTrackSwitch();
    this.stepIndex = 0;
    if (this.shouldPlayMusic() && !this.hidden && this.unlocked) {
      this.startMusicLoop();
    }
  }

  private startMusicLoop(): void {
    if (this.musicTimer !== null || this.disposed || this.hidden || !this.shouldPlayMusic()) {
      return;
    }
    const bus = this.ensureMusicBus();
    if (bus && this.ctx) {
      bus.gain.setTargetAtTime(this.getEffectiveMusicGain(), this.ctx.currentTime, 0.12);
    }
    const spec = MOTIF_ARRANGEMENTS[this.getActiveMotif()];
    this.playMusicStep();
    this.musicTimer = setInterval(() => this.playMusicStep(), spec.stepMs);
  }

  private stopMusicLoop(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
    }
  }
}
