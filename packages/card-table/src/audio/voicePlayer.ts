import type { CharacterId } from '../types';

export interface VoiceAudioElementLike {
  src: string;
  volume: number;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  play(): Promise<void>;
  pause(): void;
}

export interface CharacterVoicePlayerOptions {
  readonly voiceEnabled?: boolean;
  readonly voiceVolume?: number; // 0..1
  readonly createAudioElement?: (src: string) => VoiceAudioElementLike;
  readonly onFallbackVoiceCue?: (characterId: CharacterId, volume: number) => void;
  readonly onFallbackBlip?: (characterId: CharacterId) => void;
  readonly onVoiceActiveChange?: (playing: boolean) => void;
  readonly onVoicePlayed?: (info: VoicePlaybackInfo) => void;
  readonly voiceCueDurationMs?: number;
}

export interface VoicePlaybackInfo {
  readonly characterId: CharacterId;
  readonly mode: 'ogg' | 'cue';
  readonly lineId?: string;
}

export interface PlayVoiceLineRequest {
  readonly characterId: CharacterId;
  readonly lineId?: string;
  readonly durationMs?: number;
}

const DEFAULT_FALLBACK_MS = 2200;
const DEFAULT_VOICE_CUE_MS = 550;

function defaultCreateAudioElement(src: string): VoiceAudioElementLike {
  const el = new Audio(src);
  return el as unknown as VoiceAudioElementLike;
}

/**
 * Plays optional voiced banter clips from `/assets/audio/voices/{characterId}/{lineId}.ogg`
 * (with `.mp3` fallback), degrading cleanly to a distinct character voice cue + duration timer
 * when offline, uncached, or domain-only.
 */
export class CharacterVoicePlayer {
  private voiceEnabled: boolean;
  private voiceVolume: number;
  private readonly createAudio: (src: string) => VoiceAudioElementLike;
  private readonly onFallbackVoiceCue?: (characterId: CharacterId, volume: number) => void;
  private readonly onFallbackBlip?: (characterId: CharacterId) => void;
  private readonly onVoiceActiveChange?: (playing: boolean) => void;
  private readonly onVoicePlayed?: (info: VoicePlaybackInfo) => void;
  private readonly voiceCueDurationMs: number;
  private activeEl: VoiceAudioElementLike | null = null;
  private activeTimer: ReturnType<typeof setTimeout> | null = null;
  private activeCueTimer: ReturnType<typeof setTimeout> | null = null;
  private activeResolve: (() => void) | null = null;
  private token = 0;

  constructor(options: CharacterVoicePlayerOptions = {}) {
    this.voiceEnabled = options.voiceEnabled ?? true;
    this.voiceVolume = Math.max(0, Math.min(1, options.voiceVolume ?? 0.85));
    this.createAudio = options.createAudioElement ?? defaultCreateAudioElement;
    this.onFallbackVoiceCue = options.onFallbackVoiceCue;
    this.onFallbackBlip = options.onFallbackBlip;
    this.onVoiceActiveChange = options.onVoiceActiveChange;
    this.onVoicePlayed = options.onVoicePlayed;
    this.voiceCueDurationMs = Math.max(100, options.voiceCueDurationMs ?? DEFAULT_VOICE_CUE_MS);
  }

  public updateConfig(patch: { voiceEnabled?: boolean; voiceVolume?: number }): void {
    if (patch.voiceEnabled !== undefined) {
      this.voiceEnabled = patch.voiceEnabled;
    }
    if (patch.voiceVolume !== undefined && Number.isFinite(patch.voiceVolume)) {
      this.voiceVolume = Math.max(0, Math.min(1, patch.voiceVolume));
    }
    if (this.activeEl) {
      this.activeEl.volume = this.voiceVolume;
      if (!this.voiceEnabled || this.voiceVolume <= 0) {
        this.stopAll();
      }
    } else if (!this.voiceEnabled || this.voiceVolume <= 0) {
      if (this.activeCueTimer !== null) {
        clearTimeout(this.activeCueTimer);
        this.activeCueTimer = null;
      }
      this.onVoiceActiveChange?.(false);
    }
  }

  public isAudioElementActive(): boolean {
    return this.activeEl !== null;
  }

  public stopAll(): void {
    this.token += 1;
    if (this.activeTimer !== null) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.activeCueTimer !== null) {
      clearTimeout(this.activeCueTimer);
      this.activeCueTimer = null;
    }
    if (this.activeEl) {
      this.activeEl.onended = null;
      this.activeEl.onerror = null;
      try {
        this.activeEl.pause();
      } catch {
        // Ignore media pause error.
      }
      this.activeEl = null;
    }
    this.onVoiceActiveChange?.(false);
    if (this.activeResolve) {
      const resolve = this.activeResolve;
      this.activeResolve = null;
      resolve();
    }
  }

  private triggerFallbackCue(
    characterId: CharacterId,
    myToken: number,
    bubbleDurationMs: number,
  ): void {
    if (myToken !== this.token || !this.voiceEnabled || this.voiceVolume <= 0) {
      this.onVoiceActiveChange?.(false);
      return;
    }
    if (this.onFallbackVoiceCue) {
      this.onFallbackVoiceCue(characterId, this.voiceVolume);
    } else {
      this.onFallbackBlip?.(characterId);
    }
    this.onVoicePlayed?.({ characterId, mode: 'cue' });
    this.onVoiceActiveChange?.(true);
    const cueMs = Math.min(this.voiceCueDurationMs, bubbleDurationMs);
    if (this.activeCueTimer !== null) {
      clearTimeout(this.activeCueTimer);
    }
    this.activeCueTimer = setTimeout(() => {
      if (myToken !== this.token) {
        return;
      }
      this.activeCueTimer = null;
      this.onVoiceActiveChange?.(false);
    }, cueMs);
  }

  public playLine(req: PlayVoiceLineRequest): Promise<void> {
    this.stopAll();
    const myToken = this.token;
    const durationMs = Math.max(400, req.durationMs ?? DEFAULT_FALLBACK_MS);

    const waitFallback = (playCue: boolean) =>
      new Promise<void>((resolve) => {
        if (myToken !== this.token) {
          resolve();
          return;
        }
        this.activeResolve = resolve;
        if (playCue && this.voiceEnabled && this.voiceVolume > 0) {
          this.triggerFallbackCue(req.characterId, myToken, durationMs);
        } else {
          this.onVoiceActiveChange?.(false);
        }
        this.activeTimer = setTimeout(() => {
          if (myToken !== this.token) {
            return;
          }
          this.activeTimer = null;
          if (this.activeCueTimer !== null) {
            clearTimeout(this.activeCueTimer);
            this.activeCueTimer = null;
          }
          this.onVoiceActiveChange?.(false);
          this.activeResolve = null;
          resolve();
        }, durationMs);
      });

    if (!this.voiceEnabled || this.voiceVolume <= 0) {
      return waitFallback(false);
    }

    const safeSegment = /^[a-z0-9_-]+$/i;
    if (!req.lineId || !safeSegment.test(req.lineId) || !safeSegment.test(req.characterId)) {
      return waitFallback(true);
    }

    const base = `/assets/audio/voices/${req.characterId}/${req.lineId}`;
    const stallTimeoutMs = Math.max(15_000, durationMs * 3);
    return new Promise<void>((resolve) => {
      let settled = false;
      this.activeResolve = resolve;

      const clearActiveTimer = () => {
        if (this.activeTimer !== null) {
          clearTimeout(this.activeTimer);
          this.activeTimer = null;
        }
      };

      const scheduleOfflineFallback = (src: string, err?: unknown) => {
        if (settled || myToken !== this.token) {
          return;
        }
        settled = true;
        clearActiveTimer();
        this.activeEl = null;
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          if (err !== undefined) {
            console.warn(`[voice] Failed to play voice clip: ${src}`, err);
          } else {
            console.warn(`[voice] Failed to load voice clip: ${src}`);
          }
        }
        this.triggerFallbackCue(req.characterId, myToken, durationMs);
        this.activeTimer = setTimeout(() => {
          if (myToken !== this.token) {
            return;
          }
          this.activeTimer = null;
          if (this.activeCueTimer !== null) {
            clearTimeout(this.activeCueTimer);
            this.activeCueTimer = null;
          }
          this.onVoiceActiveChange?.(false);
          this.activeResolve = null;
          resolve();
        }, durationMs);
      };

      const tryPlay = (src: string, fallbackSrc: string | null) => {
        if (settled || myToken !== this.token) {
          resolve();
          return;
        }
        let attemptFailed = false;
        let el: VoiceAudioElementLike;
        try {
          el = this.createAudio(src);
        } catch {
          void waitFallback(true).then(resolve);
          return;
        }
        const handleFailure = (err?: unknown) => {
          if (attemptFailed || settled || myToken !== this.token) {
            return;
          }
          attemptFailed = true;
          clearActiveTimer();
          this.activeEl = null;
          if (fallbackSrc) {
            tryPlay(fallbackSrc, null);
          } else {
            scheduleOfflineFallback(src, err);
          }
        };
        this.activeEl = el;
        el.volume = this.voiceVolume;
        el.onended = () => {
          if (settled || myToken !== this.token) {
            return;
          }
          settled = true;
          clearActiveTimer();
          this.activeEl = null;
          this.onVoiceActiveChange?.(false);
          this.activeResolve = null;
          resolve();
        };
        el.onerror = () => {
          handleFailure();
        };
        // Generous stall guard so real clips always finish on `onended` while a
        // permanently stalled network stream cannot deadlock the banter queue.
        clearActiveTimer();
        this.activeTimer = setTimeout(() => {
          if (settled || myToken !== this.token) {
            return;
          }
          settled = true;
          this.activeTimer = null;
          if (this.activeEl) {
            this.activeEl.onended = null;
            this.activeEl.onerror = null;
            try {
              this.activeEl.pause();
            } catch {
              // Ignore media pause error.
            }
            this.activeEl = null;
          }
          this.onVoiceActiveChange?.(false);
          this.activeResolve = null;
          resolve();
        }, stallTimeoutMs);
        this.onVoiceActiveChange?.(true);
        let playResult: Promise<void>;
        try {
          playResult = Promise.resolve(el.play());
        } catch (err: unknown) {
          handleFailure(err);
          return;
        }
        playResult
          .then(() => {
            if (!attemptFailed && !settled && myToken === this.token) {
              this.onVoicePlayed?.({
                characterId: req.characterId,
                mode: 'ogg',
                lineId: req.lineId,
              });
            }
          })
          .catch((err: unknown) => {
            handleFailure(err);
          });
      };

      tryPlay(`${base}.ogg`, null);
    });
  }
}
