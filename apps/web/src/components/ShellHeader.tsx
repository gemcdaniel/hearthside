import type { Profile, SyncStatusState } from '@hearthside/game-core';
import type { RefObject } from 'react';
import { getAppTitle } from '../appInfo';
import { ProfileAvatar } from './ProfileAvatar';
import { HearthsideEmblemSvg } from './ShellNav';

interface ShellHeaderProps {
  readonly activeProfile: Profile;
  readonly activeGameName: string | null;
  readonly dailyStreak?: number;
  readonly showSyncStatus?: boolean;
  readonly syncState?: SyncStatusState;
  readonly conflictButtonRef?: RefObject<HTMLButtonElement | null>;
  readonly onOpenFamily: () => void;
  readonly onOpenSettings: () => void;
  readonly onOpenConflicts?: () => void;
  readonly onNavigateHome: () => void;
}

export function ShellHeader({
  activeProfile,
  activeGameName,
  dailyStreak = 0,
  showSyncStatus = false,
  syncState,
  conflictButtonRef,
  onOpenFamily,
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
            <HearthsideEmblemSvg />
            <span>{appTitle}</span>
          </button>
        </h1>
        <p className="hs-subtitle">
          {isPlayingGame ? `${activeGameName} · Offline Ready` : 'Offline Family Puzzle Studio'}
        </p>
      </div>

      <div className="hs-header-actions">
        {showSyncStatus && syncState && syncState.conflicts.length > 0 && onOpenConflicts ? (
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
        ) : showSyncStatus && syncState?.status === 'error' ? (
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
              size="sm"
            />
            <span className="hs-profile-trigger-name">{activeProfile.name}</span>
          </div>
        ) : (
          <button
            type="button"
            className="hs-btn hs-btn-secondary hs-profile-trigger"
            aria-label={`Active profile: ${activeProfile.name}`}
            onClick={onOpenFamily}
          >
            <ProfileAvatar
              avatarId={activeProfile.avatarId}
              accentColor={activeProfile.accentColor}
              size="sm"
            />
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
