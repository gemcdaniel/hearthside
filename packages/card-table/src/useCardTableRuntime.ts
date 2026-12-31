import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CardChoreographyController, ChoreographyAnchorId } from './animations/types';
import { useCardChoreography } from './animations/useCardChoreography';
import { useTableAudio, type UseTableAudioResult } from './audio/useTableAudio';
import type { TableAudioQuickControls } from './CardTableShell';
import type { CardGamesSettings, CpuSpeed } from './types';
import { useBanterQueue, type UseBanterQueueResult } from './useBanterQueue';

export function seatToChoreographyAnchor(
  seatIndex: number,
  viewerSeat: number,
  seatCount: number,
): ChoreographyAnchorId {
  if (seatIndex === viewerSeat) {
    return 'south';
  }
  const safeCount = Math.max(2, seatCount);
  const offset = (seatIndex - viewerSeat + safeCount) % safeCount;
  if (safeCount === 2) {
    return 'north';
  }
  if (safeCount === 3) {
    return offset === 1 ? 'west' : 'east';
  }
  if (offset === 1) {
    return 'west';
  }
  if (offset === 2) {
    return 'north';
  }
  return 'east';
}

function isFastTestMode(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__)
  );
}

export function getCpuSpeedDelayMs(speed: CpuSpeed): number {
  if (isFastTestMode()) {
    return 40;
  }
  switch (speed) {
    case 'slow':
      return 1400;
    case 'fast':
      return 400;
    default:
      return 850;
  }
}

export interface UseCardTableRuntimeResult {
  readonly audio: UseTableAudioResult;
  readonly choreography: CardChoreographyController;
  readonly audioControls: TableAudioQuickControls;
  readonly banterQueue: UseBanterQueueResult;
  readonly captionsEnabled: boolean;
  readonly effectiveAdultBanter: boolean;
  readonly getCpuTurnDelayMs: () => number;
  readonly waitBeforeCpuTurn: () => Promise<void>;
}

export function useCardTableRuntime(
  services: ShellServices,
  cardSettings: CardGamesSettings,
): UseCardTableRuntimeResult {
  const [sfxEnabled, setSfxEnabled] = useState(services.settings.sfxEnabled);
  const [musicEnabled, setMusicEnabled] = useState(services.settings.musicEnabled);
  const [voiceEnabled, setVoiceEnabled] = useState(cardSettings.voiceEnabled);
  const [captionsEnabled, setCaptionsEnabled] = useState(cardSettings.captionsEnabled);

  useEffect(() => {
    setSfxEnabled(services.settings.sfxEnabled);
  }, [services.settings.sfxEnabled]);

  useEffect(() => {
    setMusicEnabled(services.settings.musicEnabled);
  }, [services.settings.musicEnabled]);

  useEffect(() => {
    setVoiceEnabled(cardSettings.voiceEnabled);
  }, [cardSettings.voiceEnabled]);

  useEffect(() => {
    setCaptionsEnabled(cardSettings.captionsEnabled);
  }, [cardSettings.captionsEnabled]);

  const audio = useTableAudio({
    sfxEnabled,
    sfxVolume: services.settings.sfxVolume,
    musicEnabled,
    musicVolume: services.settings.musicVolume,
    voiceEnabled,
    voiceVolume: cardSettings.voiceVolume,
    holidayMusicMode: cardSettings.holidayMusicMode,
    holidayThemeMode: cardSettings.holidayThemeMode,
    ambientTrack: cardSettings.ambientTrack,
  });

  useEffect(() => {
    audio.engine.updateConfig({
      voiceEnabled,
      voiceVolume: cardSettings.voiceVolume,
    });
  }, [audio.engine, voiceEnabled, cardSettings.voiceVolume]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const unlockOnGesture = () => {
      void audio.unlock();
    };
    window.addEventListener('pointerdown', unlockOnGesture, { once: true, passive: true });
    window.addEventListener('keydown', unlockOnGesture, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
    };
  }, [audio]);

  const choreography = useCardChoreography({
    audio,
    cardBack: cardSettings.cardBack,
  });

  const banterQueue = useBanterQueue({
    enabled: cardSettings.banterFrequency !== 'off',
    frequency: cardSettings.banterFrequency,
    voiceEnabled,
    voiceVolume: cardSettings.voiceVolume,
    onFallbackVoiceCue: (characterId, volume) =>
      audio.engine.playCharacterVoiceCue(characterId, volume),
  });

  // Hard child/guest safety invariant (D74).
  const effectiveAdultBanter =
    !services.activeProfile.isGuest && !services.activeProfile.isChild && cardSettings.adultBanter;

  const onToggleSfx = useCallback(() => {
    setSfxEnabled((curr) => {
      const next = !curr;
      services.audio.setSfxEnabled(next);
      return next;
    });
  }, [services.audio]);

  const onToggleMusic = useCallback(() => {
    setMusicEnabled((curr) => {
      const next = !curr;
      services.audio.setMusicEnabled(next);
      return next;
    });
  }, [services.audio]);

  const onToggleVoice = useCallback(() => {
    setVoiceEnabled((curr) => !curr);
  }, []);

  const onToggleCaptions = useCallback(() => {
    setCaptionsEnabled((curr) => !curr);
  }, []);

  const audioControls = useMemo<TableAudioQuickControls>(
    () => ({
      sfxEnabled,
      musicEnabled,
      voiceEnabled,
      captionsEnabled,
      onToggleSfx,
      onToggleMusic,
      onToggleVoice,
      onToggleCaptions,
    }),
    [
      sfxEnabled,
      musicEnabled,
      voiceEnabled,
      captionsEnabled,
      onToggleSfx,
      onToggleMusic,
      onToggleVoice,
      onToggleCaptions,
    ],
  );

  const getCpuTurnDelayMs = useCallback(
    () => getCpuSpeedDelayMs(cardSettings.cpuSpeed),
    [cardSettings.cpuSpeed],
  );

  const waitBeforeCpuTurn = useCallback(async () => {
    if (!cardSettings.tieSpeedToBanter || isFastTestMode()) {
      return;
    }
    await banterQueue.waitForBanterIdle();
  }, [cardSettings.tieSpeedToBanter, banterQueue]);

  return useMemo(
    () => ({
      audio,
      choreography,
      audioControls,
      banterQueue,
      captionsEnabled,
      effectiveAdultBanter,
      getCpuTurnDelayMs,
      waitBeforeCpuTurn,
    }),
    [
      audio,
      choreography,
      audioControls,
      banterQueue,
      captionsEnabled,
      effectiveAdultBanter,
      getCpuTurnDelayMs,
      waitBeforeCpuTurn,
    ],
  );
}
