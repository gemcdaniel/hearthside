import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CharacterVoicePlayer, type VoicePlaybackInfo } from './audio/voicePlayer';
import type { BanterFrequency, BanterMessage, CharacterId } from './types';

export interface VoicePlaybackRecord extends VoicePlaybackInfo {
  readonly seq: number;
}

export interface UseBanterQueueOptions {
  readonly enabled?: boolean;
  readonly frequency?: BanterFrequency;
  readonly random?: () => number;
  readonly voiceEnabled?: boolean;
  readonly voiceVolume?: number;
  readonly onFallbackVoiceCue?: (characterId: CharacterId, volume: number) => void;
  readonly onFallbackBlip?: () => void;
}

export interface UseBanterQueueResult {
  readonly activeBanter: BanterMessage | null;
  readonly speakingSeatIndex: number | null;
  readonly isVoicePlaying: boolean;
  readonly lastVoicePlayback: VoicePlaybackRecord | null;
  readonly enqueue: (message: BanterMessage) => void;
  readonly dismiss: (messageId?: string) => void;
  readonly clear: () => void;
  readonly waitForBanterIdle: () => Promise<void>;
}

const FREQUENCY_POLICY: Readonly<
  Record<
    Exclude<BanterFrequency, 'off'>,
    { readonly minGap: number; readonly maxGap: number; readonly probability: number }
  >
> = {
  rare: { minGap: 7, maxGap: 10, probability: 0.35 },
  normal: { minGap: 4, maxGap: 6, probability: 0.45 },
  chatty: { minGap: 1, maxGap: 2, probability: 0.65 },
};

export function useBanterQueue(options: UseBanterQueueOptions = {}): UseBanterQueueResult {
  const {
    enabled = true,
    frequency = 'normal',
    random = Math.random,
    voiceEnabled = true,
    voiceVolume = 0.85,
    onFallbackVoiceCue,
    onFallbackBlip,
  } = options;
  const [activeBanter, setActiveBanter] = useState<BanterMessage | null>(null);
  const [isVoicePlaying, setIsVoicePlaying] = useState(false);
  const [lastVoicePlayback, setLastVoicePlayback] = useState<VoicePlaybackRecord | null>(null);

  const activeBanterIdRef = useRef<string | null>(null);
  const queueRef = useRef<BanterMessage[]>([]);
  const playingRef = useRef(false);
  const totalEnqueuesRef = useRef(0);
  const eventsSinceLastSpokenRef = useRef(0);
  const voiceSeqRef = useRef(0);
  const idleResolversRef = useRef<(() => void)[]>([]);
  const playerRef = useRef<CharacterVoicePlayer | null>(null);
  const mountedRef = useRef(true);
  const onFallbackVoiceCueRef = useRef(onFallbackVoiceCue);
  const onFallbackBlipRef = useRef(onFallbackBlip);

  activeBanterIdRef.current = activeBanter?.id ?? null;
  onFallbackVoiceCueRef.current = onFallbackVoiceCue;
  onFallbackBlipRef.current = onFallbackBlip;

  if (!playerRef.current) {
    playerRef.current = new CharacterVoicePlayer({
      voiceEnabled,
      voiceVolume,
      onFallbackVoiceCue: (characterId, volume) => {
        if (onFallbackVoiceCueRef.current) {
          onFallbackVoiceCueRef.current(characterId, volume);
        } else {
          onFallbackBlipRef.current?.();
        }
      },
      onVoiceActiveChange: (playing) => {
        if (mountedRef.current) {
          setIsVoicePlaying(playing);
        }
      },
      onVoicePlayed: (info) => {
        if (mountedRef.current) {
          voiceSeqRef.current += 1;
          setLastVoicePlayback({ ...info, seq: voiceSeqRef.current });
        }
      },
    });
  }

  useEffect(() => {
    playerRef.current?.updateConfig({ voiceEnabled, voiceVolume });
  }, [voiceEnabled, voiceVolume]);

  const flushIdleResolvers = useCallback(() => {
    const waiters = idleResolversRef.current.splice(0, idleResolversRef.current.length);
    for (const resolve of waiters) {
      resolve();
    }
  }, []);

  const drainNext = useCallback(() => {
    if (!mountedRef.current || playingRef.current) {
      return;
    }
    const next = queueRef.current.shift();
    if (!next) {
      setActiveBanter(null);
      setIsVoicePlaying(false);
      flushIdleResolvers();
      return;
    }
    playingRef.current = true;
    setActiveBanter(next);
    void playerRef.current
      ?.playLine({
        characterId: next.characterId,
        lineId: next.lineId,
        durationMs: next.durationMs ?? 2400,
      })
      .finally(() => {
        playingRef.current = false;
        if (mountedRef.current) {
          drainNext();
        } else {
          flushIdleResolvers();
        }
      });
  }, [flushIdleResolvers]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      queueRef.current = [];
      playerRef.current?.stopAll();
      flushIdleResolvers();
    };
  }, [flushIdleResolvers]);

  const enqueue = useCallback(
    (message: BanterMessage) => {
      if (!enabled || frequency === 'off') {
        return;
      }
      // Never stack multiple CPUs speaking back-to-back or overlap an active line.
      if (playingRef.current || queueRef.current.length > 0) {
        return;
      }

      const isFirstLine = totalEnqueuesRef.current === 0;
      totalEnqueuesRef.current += 1;

      if (!isFirstLine) {
        const policy = FREQUENCY_POLICY[frequency];
        const gap = eventsSinceLastSpokenRef.current + 1;
        if (gap < policy.minGap) {
          eventsSinceLastSpokenRef.current = gap;
          return;
        }
        if (gap < policy.maxGap && random() > policy.probability) {
          eventsSinceLastSpokenRef.current = gap;
          return;
        }
      }

      eventsSinceLastSpokenRef.current = 0;
      queueRef.current.push(message);
      drainNext();
    },
    [drainNext, enabled, frequency, random],
  );

  const dismiss = useCallback((messageId?: string) => {
    if (messageId && activeBanterIdRef.current !== messageId) {
      return;
    }
    // Never cut off an actively loading/playing .ogg clip; let `onended` finish it.
    if (playerRef.current?.isAudioElementActive()) {
      return;
    }
    playerRef.current?.stopAll();
  }, []);

  const clear = useCallback(() => {
    queueRef.current = [];
    totalEnqueuesRef.current = 0;
    eventsSinceLastSpokenRef.current = 0;
    playerRef.current?.stopAll();
    setActiveBanter(null);
    setIsVoicePlaying(false);
    flushIdleResolvers();
  }, [flushIdleResolvers]);

  const waitForBanterIdle = useCallback((): Promise<void> => {
    if (!playingRef.current && queueRef.current.length === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      idleResolversRef.current.push(resolve);
    });
  }, []);

  return useMemo(
    () => ({
      activeBanter,
      speakingSeatIndex: activeBanter ? activeBanter.seatIndex : null,
      isVoicePlaying,
      lastVoicePlayback,
      enqueue,
      dismiss,
      clear,
      waitForBanterIdle,
    }),
    [activeBanter, isVoicePlaying, lastVoicePlayback, enqueue, dismiss, clear, waitForBanterIdle],
  );
}
