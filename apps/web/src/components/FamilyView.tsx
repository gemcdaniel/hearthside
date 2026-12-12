import {
  CHARACTER_AVATAR_IDS,
  MAX_NICKNAME_LENGTH,
  PROFILE_ACCENT_IDS,
  isAvatarId,
  isProfileAccentId,
  validateNickname,
  type AvatarId,
  type GamePlayerSummary,
  type Profile,
  type ProfileAccentId,
  type SyncStatusState,
} from '@hearthside/game-core';
import { useState, type FormEvent } from 'react';
import type { AuthProvidersInfo, AuthSessionPayload, RemoteHouseholdProfile } from '../api/types';
import { AccountHouseholdSection, type AccountBackendState } from './AccountHouseholdSection';
import { NicknamePicker } from './NicknamePicker';
import { ProfileAvatar } from './ProfileAvatar';

export interface FamilyViewProps {
  readonly profiles: readonly Profile[];
  readonly activeProfile: Profile;
  readonly activePlayerSummary?: GamePlayerSummary;
  readonly onSelectProfile: (profileId: string) => void;
  readonly onCreateProfile: (input: {
    readonly name: string;
    readonly avatarId: AvatarId;
    readonly accentColor: ProfileAccentId;
  }) => Promise<void>;
  readonly onUpdateProfile: (
    profileId: string,
    updates: {
      readonly name: string;
      readonly avatarId: AvatarId;
      readonly accentColor: ProfileAccentId;
    },
  ) => Promise<void>;
  readonly onDeleteProfile: (profileId: string) => Promise<void>;
  readonly session: AuthSessionPayload | null;
  readonly providers: AuthProvidersInfo | null;
  readonly backendState: AccountBackendState;
  readonly cachedBankCount: number;
  readonly syncState?: SyncStatusState;
  readonly pendingInviteToken?: string | null;
  readonly onRefreshAccountStatus: () => Promise<void>;
  readonly onSessionChanged: (next: AuthSessionPayload | null) => Promise<void>;
  readonly onLinkLocalProfile: (
    localProfileId: string,
    remote: RemoteHouseholdProfile,
  ) => Promise<void>;
  readonly onUnlinkLocalProfile: (localProfileId: string) => Promise<void>;
  readonly onAddRemoteProfileToDevice: (remote: RemoteHouseholdProfile) => Promise<void>;
  readonly onRemoteProfileUpdated?: (updated: RemoteHouseholdProfile) => Promise<void> | void;
  readonly onSyncNow: () => Promise<void>;
  readonly onOpenConflicts?: () => void;
  readonly onClearPendingInvite: () => void;
  readonly onOpenAccountSettings: () => void;
}

function formatBestTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) {
    return '--:--';
  }
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function FamilyView({
  profiles,
  activeProfile,
  activePlayerSummary,
  onSelectProfile,
  onCreateProfile,
  onUpdateProfile,
  onDeleteProfile,
  session,
  providers,
  backendState,
  cachedBankCount,
  syncState,
  pendingInviteToken,
  onRefreshAccountStatus,
  onSessionChanged,
  onLinkLocalProfile,
  onUnlinkLocalProfile,
  onAddRemoteProfileToDevice,
  onRemoteProfileUpdated,
  onSyncNow,
  onOpenConflicts,
  onClearPendingInvite,
  onOpenAccountSettings,
}: FamilyViewProps) {
  const [addFormOpen, setAddFormOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newAvatar, setNewAvatar] = useState<AvatarId>('fox');
  const [newAccent, setNewAccent] = useState<ProfileAccentId>('terracotta');
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingAvatar, setEditingAvatar] = useState<AvatarId>('fox');
  const [editingAccent, setEditingAccent] = useState<ProfileAccentId>('terracotta');
  const [profileStatus, setProfileStatus] = useState<string | null>(null);

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const check = validateNickname(newName);
    if (!check.ok) {
      setProfileStatus(check.reason);
      return;
    }
    try {
      await onCreateProfile({
        name: check.normalized,
        avatarId: newAvatar,
        accentColor: newAccent,
      });
      setNewName('');
      setAddFormOpen(false);
      setProfileStatus(`Created and switched to profile "${check.normalized}".`);
    } catch (err) {
      setProfileStatus(err instanceof Error ? err.message : 'Unable to create profile.');
    }
  }

  async function handleEditSave(profileId: string) {
    const check = validateNickname(editingName);
    if (!check.ok) {
      setProfileStatus(check.reason);
      return;
    }
    try {
      await onUpdateProfile(profileId, {
        name: check.normalized,
        avatarId: editingAvatar,
        accentColor: editingAccent,
      });
      setEditingProfileId(null);
      setEditingName('');
      setProfileStatus(`Updated profile "${check.normalized}".`);
    } catch (err) {
      setProfileStatus(err instanceof Error ? err.message : 'Unable to update profile.');
    }
  }

  async function handleDelete(profile: Profile) {
    try {
      await onDeleteProfile(profile.id);
      setProfileStatus(`Deleted profile "${profile.name}".`);
    } catch (err) {
      setProfileStatus(err instanceof Error ? err.message : 'Unable to delete profile.');
    }
  }

  const summary = activePlayerSummary;

  return (
    <section className="hs-screen hs-family-screen" aria-label="Family">
      <div className="hs-screen-header">
        <div>
          <h2 className="hs-section-title">Family &amp; Players</h2>
          <p className="hs-library-caption">
            Tap any player card to switch saves, stats, and preferences on this device.
          </p>
        </div>
        <button
          type="button"
          className="hs-btn hs-btn-secondary"
          aria-expanded={addFormOpen}
          onClick={() => setAddFormOpen((prev) => !prev)}
        >
          {addFormOpen ? 'Cancel Add Player' : '+ Add Local Profile'}
        </button>
      </div>

      <section className="hs-card" aria-label="Who's Playing">
        <h3 className="hs-settings-heading">Who&rsquo;s Playing?</h3>
        <div className="hs-family-switcher-grid">
          {profiles.map((profile) => {
            const isActive = profile.id === activeProfile.id;
            const isEditing = editingProfileId === profile.id;
            return (
              <div
                key={profile.id}
                className="hs-family-player-tile"
                data-active={isActive ? 'true' : 'false'}
              >
                <button
                  type="button"
                  className="hs-family-player-card"
                  aria-pressed={isActive}
                  onClick={() => onSelectProfile(profile.id)}
                >
                  <ProfileAvatar
                    avatarId={profile.avatarId}
                    accentColor={profile.accentColor}
                    size="md"
                  />
                  <span className="hs-family-player-info">
                    <span className="hs-profile-row-name">{profile.name}</span>
                    <span className="hs-family-player-badges">
                      {isActive ? (
                        <span className="hs-badge" data-tone="success">
                          Active
                        </span>
                      ) : null}
                      {profile.isChild ? (
                        <span className="hs-badge" data-tone="warning">
                          Child
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>

                <div className="hs-family-player-actions">
                  {isEditing ? (
                    <div className="hs-profile-form">
                      <div className="hs-form-row">
                        <label
                          className="hs-field-label"
                          htmlFor={`hs-edit-local-name-${profile.id}`}
                        >
                          Profile name
                        </label>
                        <input
                          id={`hs-edit-local-name-${profile.id}`}
                          type="text"
                          className="hs-input"
                          aria-label={`Edit name for ${profile.name}`}
                          value={editingName}
                          maxLength={MAX_NICKNAME_LENGTH}
                          onChange={(event) => setEditingName(event.target.value)}
                        />
                        <NicknamePicker
                          label="Fun Nicknames"
                          currentValue={editingName}
                          onSelectNickname={(name) => {
                            setEditingName(name);
                            setProfileStatus(null);
                          }}
                        />
                      </div>

                      <div className="hs-picker-row">
                        <span className="hs-field-label">Profile picture</span>
                        <div
                          className="hs-btn-group"
                          role="group"
                          aria-label={`Choose picture for ${profile.name}`}
                        >
                          {CHARACTER_AVATAR_IDS.map((avatarId) => (
                            <button
                              key={avatarId}
                              type="button"
                              className="hs-picker-btn"
                              aria-label={`${profile.name} avatar ${avatarId}`}
                              aria-pressed={editingAvatar === avatarId}
                              onClick={() => setEditingAvatar(avatarId)}
                            >
                              <ProfileAvatar
                                avatarId={avatarId}
                                accentColor={editingAccent}
                                size="sm"
                              />
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="hs-picker-row">
                        <span className="hs-field-label">Accent color</span>
                        <div
                          className="hs-btn-group"
                          role="group"
                          aria-label={`Choose accent for ${profile.name}`}
                        >
                          {PROFILE_ACCENT_IDS.map((accentId) => (
                            <button
                              key={accentId}
                              type="button"
                              className="hs-btn hs-btn-secondary"
                              aria-label={`${profile.name} accent ${accentId}`}
                              aria-pressed={editingAccent === accentId}
                              onClick={() => setEditingAccent(accentId)}
                            >
                              {accentId}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="hs-btn-group">
                        <button
                          type="button"
                          className="hs-btn hs-btn-primary"
                          onClick={() => void handleEditSave(profile.id)}
                        >
                          Save Profile
                        </button>
                        <button
                          type="button"
                          className="hs-btn hs-btn-secondary"
                          onClick={() => {
                            setEditingProfileId(null);
                            setEditingName('');
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="hs-btn-group">
                      <button
                        type="button"
                        className="hs-btn hs-btn-secondary"
                        aria-label={`Edit ${profile.name}`}
                        onClick={() => {
                          setEditingProfileId(profile.id);
                          setEditingName(profile.name);
                          setEditingAvatar(isAvatarId(profile.avatarId) ? profile.avatarId : 'fox');
                          setEditingAccent(
                            isProfileAccentId(profile.accentColor)
                              ? profile.accentColor
                              : 'terracotta',
                          );
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="hs-btn hs-btn-secondary"
                        disabled={profiles.length <= 1}
                        aria-label={`Delete ${profile.name}`}
                        onClick={() => void handleDelete(profile)}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {addFormOpen ? (
          <form
            className="hs-profile-form"
            onSubmit={(event) => void handleCreateSubmit(event)}
            aria-label="Add Local Profile"
          >
            <div className="hs-form-row">
              <label className="hs-field-label" htmlFor="hs-new-profile-name">
                New profile name
              </label>
              <div className="hs-btn-group">
                <input
                  id="hs-new-profile-name"
                  type="text"
                  className="hs-input"
                  placeholder="e.g. Cozy Fox"
                  maxLength={MAX_NICKNAME_LENGTH}
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                />
                <button type="submit" className="hs-btn hs-btn-primary">
                  Add Profile
                </button>
              </div>
              <NicknamePicker
                label="Fun Nicknames"
                currentValue={newName}
                onSelectNickname={(name) => {
                  setNewName(name);
                  setProfileStatus(null);
                }}
              />
            </div>

            <div className="hs-picker-row">
              <span className="hs-field-label">Avatar icon</span>
              <div className="hs-btn-group" role="group" aria-label="Choose avatar icon">
                {CHARACTER_AVATAR_IDS.map((avatarId) => (
                  <button
                    key={avatarId}
                    type="button"
                    className="hs-picker-btn"
                    aria-label={`Avatar ${avatarId}`}
                    aria-pressed={newAvatar === avatarId}
                    onClick={() => setNewAvatar(avatarId)}
                  >
                    <ProfileAvatar avatarId={avatarId} accentColor={newAccent} size="sm" />
                  </button>
                ))}
              </div>
            </div>

            <div className="hs-picker-row">
              <span className="hs-field-label">Accent color</span>
              <div className="hs-btn-group" role="group" aria-label="Choose accent color">
                {PROFILE_ACCENT_IDS.map((accentId) => (
                  <button
                    key={accentId}
                    type="button"
                    className="hs-btn hs-btn-secondary"
                    aria-label={`Accent ${accentId}`}
                    aria-pressed={newAccent === accentId}
                    onClick={() => setNewAccent(accentId)}
                  >
                    {accentId}
                  </button>
                ))}
              </div>
            </div>
          </form>
        ) : null}

        {profileStatus ? (
          <p className="hs-diag-output" aria-live="polite">
            {profileStatus}
          </p>
        ) : null}
      </section>

      <section className="hs-card" aria-label="Player Stats">
        <div className="hs-family-stats-header">
          <h3 className="hs-settings-heading">{activeProfile.name}&rsquo;s Progress</h3>
          <span className="hs-account-meta">
            {summary?.gamesStarted ?? 0} started · {summary?.winRatePercent ?? 0}% win rate
          </span>
        </div>

        <div className="hs-family-stats-grid">
          <div className="hs-stat-tile">
            <span className="hs-stat-tile-value hs-tabular">{summary?.gamesWon ?? 0}</span>
            <span className="hs-stat-tile-label">Games Won</span>
          </div>
          <div className="hs-stat-tile">
            <span className="hs-stat-tile-value hs-tabular">
              {summary?.currentDailyStreak ?? 0}d
            </span>
            <span className="hs-stat-tile-label">Daily Streak</span>
          </div>
          <div className="hs-stat-tile">
            <span className="hs-stat-tile-value hs-tabular">{summary?.bestDailyStreak ?? 0}d</span>
            <span className="hs-stat-tile-label">Best Streak</span>
          </div>
          {(summary?.bestTimes ?? []).map((tier) => (
            <div key={tier.id} className="hs-stat-tile">
              <span className="hs-stat-tile-value hs-tabular">
                {formatBestTime(tier.bestTimeMs)}
              </span>
              <span className="hs-stat-tile-label">{tier.label} Best</span>
            </div>
          ))}
        </div>
      </section>

      {session ? (
        <div className="hs-card">
          <AccountHouseholdSection
            variant="household-family"
            session={session}
            providers={providers}
            backendState={backendState}
            cachedBankCount={cachedBankCount}
            localProfiles={profiles}
            activeProfile={activeProfile}
            syncState={syncState}
            initialInviteToken={pendingInviteToken}
            onRefreshStatus={onRefreshAccountStatus}
            onSessionChanged={onSessionChanged}
            onLinkLocalProfile={onLinkLocalProfile}
            onUnlinkLocalProfile={onUnlinkLocalProfile}
            onAddRemoteProfileToDevice={onAddRemoteProfileToDevice}
            onRemoteProfileUpdated={onRemoteProfileUpdated}
            onSyncNow={onSyncNow}
            onOpenConflicts={onOpenConflicts}
            onClearPendingInvite={onClearPendingInvite}
          />
        </div>
      ) : (
        <section className="hs-card" aria-label="Household and Invites">
          <h3 className="hs-settings-heading">Household &amp; Family Invites</h3>
          <p className="hs-account-meta">
            Sign in to a household account in Settings to link profiles across devices, manage child
            profiles, and invite family members.
          </p>
          <div>
            <button
              type="button"
              className="hs-btn hs-btn-secondary"
              onClick={onOpenAccountSettings}
            >
              Open Account &amp; Sync
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
