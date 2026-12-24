import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CardChoreographyController, ChoreographyAnchorId } from './animations/types';
import { useCardChoreography } from './animations/useCardChoreography';
import { useTableAudio, type UseTableAudioResult } from './audio/useTableAudio';
import type { TableAudioQuickControls } from './CardTableShell';
import type { CardGamesSettings } from './types';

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

export interface UseCardTableRuntimeResult {
  readonly audio: UseTableAudioResult;
  readonly choreography: CardChoreographyController;
  readonly audioControls: TableAudioQuickControls;
}

export function useCardTableRuntime(
  services: ShellServices,
  cardSettings: CardGamesSettings,
): UseCardTableRuntimeResult {
  const [sfxEnabled, setSfxEnabled] = useState(services.settings.sfxEnabled);
  const [musicEnabled, setMusicEnabled] = useState(services.settings.musicEnabled);

  useEffect(() => {
    setSfxEnabled(services.settings.sfxEnabled);
  }, [services.settings.sfxEnabled]);

  useEffect(() => {
    setMusicEnabled(services.settings.musicEnabled);
  }, [services.settings.musicEnabled]);

  const audio = useTableAudio({
    sfxEnabled,
    sfxVolume: services.settings.sfxVolume,
    musicEnabled,
    musicVolume: services.settings.musicVolume,
    holidayMusicMode: cardSettings.holidayMusicMode,
    ambientTrack: cardSettings.ambientTrack,
  });

  const choreography = useCardChoreography({
    audio,
    cardBack: cardSettings.cardBack,
  });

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

  const audioControls = useMemo<TableAudioQuickControls>(
    () => ({ sfxEnabled, musicEnabled, onToggleSfx, onToggleMusic }),
    [sfxEnabled, musicEnabled, onToggleSfx, onToggleMusic],
  );

  return useMemo(
    () => ({ audio, choreography, audioControls }),
    [audio, choreography, audioControls],
  );
}
