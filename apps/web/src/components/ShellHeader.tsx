import type { Profile, SyncStatusState } from '@hearthside/game-core';
import type { RefObject } from 'react';
import { getAppTitle } from '../appInfo';
import { ProfileAvatar } from './ProfileAvatar';
import { HearthsideEmblem } from './ShellNav';

interface ShellHeaderProps {
  readonly activeProfile: Profile;
  readonly activeGameName: string | null;
  readonly isGuest?: boolean;
  readonly dailyStreak?: number;
  readonly showSyncStatus?: boolean;
  readonly syncState?: SyncStatusState;
  readonly conflictButtonRef?: RefObject<HTMLButtonElement | null>;
  readonly onOpenSettings: () => void;
  readonly onOpenConflicts?: () => void;
  readonly onNavigateHome: () => void;
}

export function ShellHeader({
  activeProfile,
  activeGameName,
  isGuest = false,
  dailyStreak = 0,
  showSyncStatus = false,
  syncState,
  conflictButtonRef,
  onOpenSettings,
  onOpenConflicts,
  onNavigateHome,
}: ShellHeaderProps) {
  const appTitle = getAppTitle();
  const isPlayingGame = activeGameName !== null;

  return (
    <header className="hs-header">
      <div className="hs-brand">
        <h1 className="hs-title">
          <button
            type="button"
            className="hs-brand-btn"
            onClick={onNavigateHome}
            aria-label={`${appTitle} home`}
          >
            <HearthsideEmblem />
            <span>{appTitle}</span>
          </button>
        </h1>
        <p className="hs-subtitle">
          {isPlayingGame ? `${activeGameName} · Offline Ready` : 'Offline Family Games & Puzzles'}
        </p>
      </div>

      <div className="hs-header-actions">
        {!isGuest &&
        showSyncStatus &&
        syncState &&
        syncState.conflicts.length > 0 &&
        onOpenConflicts ? (
          <button
            ref={conflictButtonRef}
            type="button"
            className="hs-sync-pill"
            data-tone="conflict"
            onClick={onOpenConflicts}
          >
            {syncState.conflicts.length === 1
              ? 'Resolve Conflict'
              : `Resolve Conflicts (${syncState.conflicts.length})`}
          </button>
        ) : !isGuest && showSyncStatus && syncState?.status === 'error' ? (
          <button
            type="button"
            className="hs-sync-pill"
            data-tone="error"
            aria-label="Sync error — open Settings"
            onClick={onOpenSettings}
          >
            Sync Error
          </button>
        ) : null}

        {isPlayingGame ? (
          <div className="hs-profile-pill hs-profile-pill-static">
            <ProfileAvatar
              avatarId={activeProfile.avatarId}
              accentColor={activeProfile.accentColor}
              avatarSource={activeProfile.avatarSource}
              avatarUrl={activeProfile.avatarUrl}
              name={activeProfile.name}
              size="sm"
            />
            <span className="hs-profile-trigger-name">{activeProfile.name}</span>
          </div>
        ) : (
          <button
            type="button"
            className="hs-btn hs-btn-secondary hs-profile-trigger"
            onClick={onOpenSettings}
          >
            <ProfileAvatar
              avatarId={activeProfile.avatarId}
              accentColor={activeProfile.accentColor}
              avatarSource={activeProfile.avatarSource}
              avatarUrl={activeProfile.avatarUrl}
              name={activeProfile.name}
              size="sm"
            />
            <span className="hs-sr-only">Active profile: </span>
            <span className="hs-profile-trigger-name">{activeProfile.name}</span>
            {dailyStreak > 0 ? (
              <span className="hs-badge" data-tone="success">
                {dailyStreak}d
              </span>
            ) : null}
          </button>
        )}
      </div>
    </header>
  );
}
