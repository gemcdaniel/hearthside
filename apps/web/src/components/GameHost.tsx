import type {
  AudioService,
  CloudSyncService,
  FamilyWordChallengeService,
  HeadToHeadMatchService,
  LeaderboardService,
  Profile,
  ProfileSettings,
} from '@hearthside/game-core';
import { useMemo } from 'react';
import { shellGameRegistry } from '../games/shellRegistry';
import { createGameStorageService } from '../storage/hearthsideDb';
import { createShellPuzzleSync } from '../sync/puzzleSync';
import { H2HOpponentStrip } from './H2HOpponentStrip';
import { H2HPodiumModal } from './H2HPodiumModal';

interface GameHostProps {
  readonly gameId: string;
  readonly initialMode?: string;
  readonly activeProfile: Profile;
  readonly settings: ProfileSettings;
  readonly audio: AudioService;
  readonly isSignedIn?: boolean;
  readonly reloadKey?: number;
  readonly syncService?: CloudSyncService;
  readonly leaderboardService?: LeaderboardService;
  readonly headToHeadService?: HeadToHeadMatchService;
  readonly challengeService?: FamilyWordChallengeService;
  readonly onUpdateSettings?: (next: ProfileSettings) => void;
  readonly onExitToLibrary: () => void;
}

export function GameHost({
  gameId,
  initialMode,
  activeProfile,
  settings,
  audio,
  isSignedIn = false,
  reloadKey = 0,
  syncService,
  leaderboardService,
  headToHeadService,
  challengeService,
  onUpdateSettings,
  onExitToLibrary,
}: GameHostProps) {
  const entry = shellGameRegistry.get(gameId);

  const storage = useMemo(
    () => createGameStorageService(activeProfile.id, gameId),
    [activeProfile.id, gameId],
  );
  const puzzleSync = useMemo(() => createShellPuzzleSync(isSignedIn), [isSignedIn]);

  if (!entry) {
    return (
      <section className="hs-diag-card" aria-label="Game unavailable">
        <p className="hs-diag-output">Game &ldquo;{gameId}&rdquo; is not registered.</p>
        <button type="button" className="hs-btn hs-btn-primary" onClick={onExitToLibrary}>
          Back to Library
        </button>
      </section>
    );
  }

  const GameComponent = entry.Component;
  const services = {
    activeProfile,
    settings,
    storage,
    audio,
    puzzleSync,
    ...(syncService ? { sync: syncService } : {}),
    ...(leaderboardService ? { leaderboards: leaderboardService } : {}),
    ...(headToHeadService ? { headToHead: headToHeadService } : {}),
    ...(challengeService ? { challenges: challengeService } : {}),
    ...(onUpdateSettings ? { onUpdateSettings } : {}),
    onExitToLibrary,
  };

  const h2hRoom = headToHeadService?.room;
  const h2hLocalPlayer = h2hRoom?.players.find(
    (p) => p.profileId === headToHeadService?.localRemoteProfileId,
  );
  const podiumOpen = Boolean(
    headToHeadService &&
    h2hRoom &&
    (h2hRoom.state === 'finished' ||
      h2hLocalPlayer?.status === 'finished' ||
      h2hLocalPlayer?.status === 'dnf'),
  );

  return (
    <section
      className="hs-game-host"
      aria-label={entry.metadata.name}
      data-h2h={headToHeadService ? 'true' : 'false'}
    >
      {headToHeadService && h2hRoom ? (
        <H2HOpponentStrip
          room={h2hRoom}
          localRemoteProfileId={headToHeadService.localRemoteProfileId}
          connectionStatus={headToHeadService.connectionStatus}
          lastError={headToHeadService.lastError}
        />
      ) : null}

      <GameComponent
        key={`${activeProfile.id}:${gameId}:${initialMode ?? ''}:${headToHeadService?.roomCode ?? ''}:${reloadKey}`}
        services={services}
        initialMode={initialMode}
      />

      {headToHeadService && h2hRoom ? (
        <H2HPodiumModal
          open={podiumOpen}
          room={h2hRoom}
          localRemoteProfileId={headToHeadService.localRemoteProfileId}
          connectionStatus={headToHeadService.connectionStatus}
          onRematch={headToHeadService.requestRematch}
          onLeaveToPlay={headToHeadService.leaveMatch}
        />
      ) : null}
    </section>
  );
}
