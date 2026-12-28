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
  readonly onFallbackBlip?: (characterId: CharacterId) => void;
}

export interface PlayVoiceLineRequest {
  readonly characterId: CharacterId;
  readonly lineId?: string;
  readonly durationMs?: number;
}

const DEFAULT_FALLBACK_MS = 2200;

function defaultCreateAudioElement(src: string): VoiceAudioElementLike {
  const el = new Audio(src);
  return el as unknown as VoiceAudioElementLike;
}

/**
 * Plays optional voiced banter clips from `/assets/audio/voices/{characterId}/{lineId}.ogg`
 * (with `.mp3` fallback), degrading cleanly to a subtle character blip + duration timer
 * when offline, uncached, or muted.
 */
export class CharacterVoicePlayer {
  private voiceEnabled: boolean;
  private voiceVolume: number;
  private readonly createAudio: (src: string) => VoiceAudioElementLike;
  private readonly onFallbackBlip?: (characterId: CharacterId) => void;
  private activeEl: VoiceAudioElementLike | null = null;
  private activeTimer: ReturnType<typeof setTimeout> | null = null;
  private activeResolve: (() => void) | null = null;
  private token = 0;

  constructor(options: CharacterVoicePlayerOptions = {}) {
    this.voiceEnabled = options.voiceEnabled ?? true;
    this.voiceVolume = Math.max(0, Math.min(1, options.voiceVolume ?? 0.85));
    this.createAudio = options.createAudioElement ?? defaultCreateAudioElement;
    this.onFallbackBlip = options.onFallbackBlip;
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
      if (!this.voiceEnabled) {
        this.stopAll();
      }
    }
  }

  public stopAll(): void {
    this.token += 1;
    if (this.activeTimer !== null) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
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
    if (this.activeResolve) {
      const resolve = this.activeResolve;
      this.activeResolve = null;
      resolve();
    }
  }

  public playLine(req: PlayVoiceLineRequest): Promise<void> {
    this.stopAll();
    const myToken = this.token;
    const durationMs = Math.max(400, req.durationMs ?? DEFAULT_FALLBACK_MS);

    const waitFallback = () =>
      new Promise<void>((resolve) => {
        if (myToken !== this.token) {
          resolve();
          return;
        }
        this.activeResolve = resolve;
        if (this.voiceEnabled && this.voiceVolume > 0) {
          this.onFallbackBlip?.(req.characterId);
        }
        this.activeTimer = setTimeout(() => {
          if (myToken !== this.token) {
            return;
          }
          this.activeTimer = null;
          this.activeResolve = null;
          resolve();
        }, durationMs);
      });

    const safeSegment = /^[a-z0-9_-]+$/i;
    if (
      !this.voiceEnabled ||
      this.voiceVolume <= 0 ||
      !req.lineId ||
      !safeSegment.test(req.lineId) ||
      !safeSegment.test(req.characterId)
    ) {
      return waitFallback();
    }

    const base = `/assets/audio/voices/${req.characterId}/${req.lineId}`;
    return new Promise<void>((resolve) => {
      let settled = false;
      this.activeResolve = resolve;

      const scheduleOfflineFallback = (src: string, err?: unknown) => {
        if (settled || myToken !== this.token) {
          return;
        }
        settled = true;
        this.activeEl = null;
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          if (err !== undefined) {
            console.warn(`[voice] Failed to play voice clip: ${src}`, err);
          } else {
            console.warn(`[voice] Failed to load voice clip: ${src}`);
          }
        }
        this.onFallbackBlip?.(req.characterId);
        this.activeTimer = setTimeout(() => {
          if (myToken !== this.token) {
            return;
          }
          this.activeTimer = null;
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
          void waitFallback().then(resolve);
          return;
        }
        const handleFailure = (err?: unknown) => {
          if (attemptFailed || settled || myToken !== this.token) {
            return;
          }
          attemptFailed = true;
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
          this.activeEl = null;
          this.activeResolve = null;
          resolve();
        };
        el.onerror = () => {
          handleFailure();
        };
        let playResult: Promise<void>;
        try {
          playResult = Promise.resolve(el.play());
        } catch (err: unknown) {
          handleFailure(err);
          return;
        }
        playResult.catch((err: unknown) => {
          handleFailure(err);
        });
      };

      tryPlay(`${base}.ogg`, null);
    });
  }
}
