import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CharacterVoicePlayer } from './audio/voicePlayer';
import type { BanterMessage } from './types';

export interface UseBanterQueueOptions {
  readonly enabled?: boolean;
  readonly voiceEnabled?: boolean;
  readonly voiceVolume?: number;
  readonly onFallbackBlip?: () => void;
}

export interface UseBanterQueueResult {
  readonly activeBanter: BanterMessage | null;
  readonly speakingSeatIndex: number | null;
  readonly isVoicePlaying: boolean;
  readonly enqueue: (message: BanterMessage) => void;
  readonly dismiss: (messageId?: string) => void;
  readonly clear: () => void;
  readonly waitForBanterIdle: () => Promise<void>;
}

export function useBanterQueue(options: UseBanterQueueOptions = {}): UseBanterQueueResult {
  const { enabled = true, voiceEnabled = true, voiceVolume = 0.85, onFallbackBlip } = options;
  const [activeBanter, setActiveBanter] = useState<BanterMessage | null>(null);
  const [isVoicePlaying, setIsVoicePlaying] = useState(false);

  const queueRef = useRef<BanterMessage[]>([]);
  const playingRef = useRef(false);
  const idleResolversRef = useRef<(() => void)[]>([]);
  const playerRef = useRef<CharacterVoicePlayer | null>(null);
  const mountedRef = useRef(true);

  if (!playerRef.current) {
    playerRef.current = new CharacterVoicePlayer({
      voiceEnabled,
      voiceVolume,
      onFallbackBlip: onFallbackBlip ? () => onFallbackBlip() : undefined,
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
    setIsVoicePlaying(voiceEnabled);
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
  }, [flushIdleResolvers, voiceEnabled]);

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
      if (!enabled) {
        return;
      }
      queueRef.current.push(message);
      drainNext();
    },
    [drainNext, enabled],
  );

  const dismiss = useCallback(
    (messageId?: string) => {
      if (!messageId || activeBanter?.id === messageId) {
        playerRef.current?.stopAll();
      }
    },
    [activeBanter?.id],
  );

  const clear = useCallback(() => {
    queueRef.current = [];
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
      enqueue,
      dismiss,
      clear,
      waitForBanterIdle,
    }),
    [activeBanter, isVoicePlaying, enqueue, dismiss, clear, waitForBanterIdle],
  );
}
