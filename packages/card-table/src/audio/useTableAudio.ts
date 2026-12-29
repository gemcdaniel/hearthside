import { useEffect, useMemo, useRef, useState } from 'react';
import {
  TableAudioEngine,
  type TableAudioConfig,
  type TableMusicMotifId,
} from './TableAudioEngine';

export interface UseTableAudioResult {
  readonly engine: TableAudioEngine;
  readonly activeMotif: TableMusicMotifId;
  readonly unlock: () => Promise<void>;
  readonly playShuffle: () => void;
  readonly playDeal: () => void;
  readonly playCardSnap: () => void;
  readonly playCardDraw: () => void;
  readonly playCardPass: () => void;
  readonly playTrickSweep: () => void;
  readonly playChime: () => void;
  readonly playTurnPing: () => void;
  readonly playPegTap: () => void;
  readonly playDiscDrop: () => void;
  readonly playPieceSlide: () => void;
  readonly playKingCrown: () => void;
  readonly playTileFlip: () => void;
  readonly playDiceRoll: () => void;
  readonly playStoneDrop: () => void;
  readonly playCheckerSlide: () => void;
  readonly playChessMove: () => void;
  readonly playChessCapture: () => void;
  readonly playChessCheck: () => void;
  readonly playTrailHop: (stepIndex?: number) => void;
  readonly playTrailShortcut: () => void;
  readonly playTrailSticky: () => void;
  readonly playTrailFanfare: () => void;
  readonly playDiceHold: () => void;
  readonly playScoreBank: () => void;
  readonly playFarkleBust: () => void;
  readonly playYachtFanfare: () => void;
  readonly playDominoClack: () => void;
  readonly playDominoDraw: () => void;
}

export function useTableAudio(config: Partial<TableAudioConfig>): UseTableAudioResult {
  const engineRef = useRef<TableAudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new TableAudioEngine({ initialConfig: config });
  }
  const engine = engineRef.current;
  const [activeMotif, setActiveMotif] = useState<TableMusicMotifId>(() => engine.getActiveMotif());

  useEffect(() => {
    engine.updateConfig(config);
    setActiveMotif(engine.getActiveMotif());
  }, [
    engine,
    config.sfxEnabled,
    config.sfxVolume,
    config.musicEnabled,
    config.musicVolume,
    config.holidayMusicMode,
    config.holidayThemeMode,
    config.ambientTrack,
  ]);

  useEffect(() => {
    engine.reopen();
    const onFirstGesture = () => {
      void engine.unlock();
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true });
    window.addEventListener('keydown', onFirstGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      engine.dispose();
    };
  }, [engine]);

  return useMemo(
    () => ({
      engine,
      activeMotif,
      unlock: () => engine.unlock(),
      playShuffle: () => engine.playShuffle(),
      playDeal: () => engine.playDeal(),
      playCardSnap: () => engine.playCardSnap(),
      playCardDraw: () => engine.playCardDraw(),
      playCardPass: () => engine.playCardPass(),
      playTrickSweep: () => engine.playTrickSweep(),
      playChime: () => engine.playChime(),
      playTurnPing: () => engine.playTurnPing(),
      playPegTap: () => engine.playPegTap(),
      playDiscDrop: () => engine.playDiscDrop(),
      playPieceSlide: () => engine.playPieceSlide(),
      playKingCrown: () => engine.playKingCrown(),
      playTileFlip: () => engine.playTileFlip(),
      playDiceRoll: () => engine.playDiceRoll(),
      playStoneDrop: () => engine.playStoneDrop(),
      playCheckerSlide: () => engine.playCheckerSlide(),
      playChessMove: () => engine.playChessMove(),
      playChessCapture: () => engine.playChessCapture(),
      playChessCheck: () => engine.playChessCheck(),
      playTrailHop: (stepIndex?: number) => engine.playTrailHop(stepIndex),
      playTrailShortcut: () => engine.playTrailShortcut(),
      playTrailSticky: () => engine.playTrailSticky(),
      playTrailFanfare: () => engine.playTrailFanfare(),
      playDiceHold: () => engine.playDiceHold(),
      playScoreBank: () => engine.playScoreBank(),
      playFarkleBust: () => engine.playFarkleBust(),
      playYachtFanfare: () => engine.playYachtFanfare(),
      playDominoClack: () => engine.playDominoClack(),
      playDominoDraw: () => engine.playDominoDraw(),
    }),
    [engine, activeMotif],
  );
}
