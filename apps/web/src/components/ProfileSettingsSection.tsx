import {
  CHARACTER_AVATAR_IDS,
  MAX_NICKNAME_LENGTH,
  PROFILE_ACCENT_IDS,
  isAvatarId,
  isProfileAccentId,
  validateNickname,
  type AvatarId,
  type AvatarSource,
  type ProfileAccentId,
  type SyncStatusState,
} from '@hearthside/game-core';
import { useEffect, useState, type FormEvent } from 'react';
import { updateMe } from '../api/client';
import type { RemoteUser } from '../api/types';
import { NicknamePicker } from './NicknamePicker';
import { ProfileAvatar } from './ProfileAvatar';

export interface ProfileSettingsSectionProps {
  readonly user: RemoteUser;
  readonly syncState?: SyncStatusState;
  readonly onUserUpdated: (user: RemoteUser) => Promise<void>;
  readonly onSyncNow: () => Promise<void>;
  readonly onSignOut: () => Promise<void>;
  readonly onOpenConflicts?: () => void;
}

export function ProfileSettingsSection({
  user,
  syncState,
  onUserUpdated,
  onSyncNow,
  onSignOut,
  onOpenConflicts,
}: ProfileSettingsSectionProps) {
  const [nickname, setNickname] = useState(user.nickname);
  const [avatarSource, setAvatarSource] = useState<AvatarSource>(user.avatarSource);
  const [presetAvatarId, setPresetAvatarId] = useState<AvatarId>(
    isAvatarId(user.presetAvatarId) ? user.presetAvatarId : 'fox',
  );
  const [accent, setAccent] = useState<ProfileAccentId>(
    isProfileAccentId(user.accent) ? user.accent : 'terracotta',
  );
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNickname(user.nickname);
    setAvatarSource(user.avatarSource);
    setPresetAvatarId(isAvatarId(user.presetAvatarId) ? user.presetAvatarId : 'fox');
    setAccent(isProfileAccentId(user.accent) ? user.accent : 'terracotta');
  }, [user]);

  const hasGoogleAvatar = Boolean(user.avatarUrl) || user.avatarSource === 'google';

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    const check = validateNickname(nickname);
    if (!check.ok) {
      setError(check.reason);
      return;
    }

    setBusy(true);
    try {
      const res = await updateMe({
        nickname: check.normalized,
        avatarSource,
        presetAvatarId,
        accent,
      });
      if (res.status !== 'ok') {
        setError(res.status === 'error' ? res.message : 'Unable to save profile right now.');
        return;
      }
      await onUserUpdated(res.data);
      setFeedback('Profile saved.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncClick() {
    setSyncing(true);
    setError(null);
    try {
      await onSyncNow();
    } finally {
      setSyncing(false);
    }
  }

  return (
    <section className="hs-card hs-settings-card" aria-label="Profile Settings">
      <div className="hs-settings-card-header">
        <div>
          <h3 className="hs-section-title">Profile</h3>
          <p className="hs-account-meta">
            Signed in as <strong>{user.email}</strong>
            {user.role === 'admin' ? ' · Admin' : ''}
            {user.isChild ? ' · Child Profile' : ''}
          </p>
        </div>
        <div className="hs-btn-group">
          {syncState && syncState.conflicts.length > 0 && onOpenConflicts ? (
            <button type="button" className="hs-btn hs-btn-secondary" onClick={onOpenConflicts}>
              Resolve Conflicts ({syncState.conflicts.length})
            </button>
          ) : null}
          <button
            type="button"
            className="hs-btn hs-btn-secondary"
            disabled={syncing}
            onClick={() => void handleSyncClick()}
          >
            {syncing ? 'Syncing...' : 'Sync Now'}
          </button>
          <button
            type="button"
            className="hs-btn hs-btn-secondary"
            onClick={() => void onSignOut()}
          >
            Sign Out
          </button>
        </div>
      </div>

      <form className="hs-account-panel" onSubmit={(e) => void handleSave(e)}>
        <div className="hs-welcome-preview">
          <ProfileAvatar
            avatarId={presetAvatarId}
            accentColor={accent}
            avatarSource={avatarSource}
            avatarUrl={user.avatarUrl}
            name={nickname}
            size="lg"
          />
          <div className="hs-household-member-meta">
            <span className="hs-profile-row-name">{nickname || user.nickname}</span>
            <span className="hs-account-meta">
              {avatarSource === 'google' && user.avatarUrl
                ? 'Using Google profile picture'
                : 'Using Hearthside preset avatar'}
            </span>
          </div>
        </div>

        <div className="hs-form-row">
          <label className="hs-field-label" htmlFor="hs-profile-nickname">
            Nickname
          </label>
          <input
            id="hs-profile-nickname"
            type="text"
            className="hs-input"
            maxLength={MAX_NICKNAME_LENGTH}
            value={nickname}
            onChange={(e) => {
              setNickname(e.target.value);
              setError(null);
              setFeedback(null);
            }}
          />
          <NicknamePicker
            label="Fun Nicknames"
            currentValue={nickname}
            onSelectNickname={(picked) => {
              setNickname(picked);
              setError(null);
              setFeedback(null);
            }}
          />
        </div>

        <div className="hs-picker-row">
          <span className="hs-field-label">Avatar source</span>
          <div className="hs-btn-group" role="group" aria-label="Avatar source">
            <button
              type="button"
              className="hs-btn hs-btn-secondary"
              aria-pressed={avatarSource === 'google'}
              disabled={!hasGoogleAvatar}
              onClick={() => setAvatarSource('google')}
            >
              Google Photo
            </button>
            <button
              type="button"
              className="hs-btn hs-btn-secondary"
              aria-pressed={avatarSource === 'preset'}
              onClick={() => setAvatarSource('preset')}
            >
              Preset Avatar
            </button>
          </div>
        </div>

        {avatarSource === 'preset' ? (
          <div className="hs-picker-row">
            <span className="hs-field-label">Preset avatar</span>
            <div className="hs-btn-group" role="group" aria-label="Choose preset avatar">
              {CHARACTER_AVATAR_IDS.map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  className="hs-picker-btn"
                  aria-label={`Avatar ${candidate}`}
                  aria-pressed={presetAvatarId === candidate}
                  onClick={() => setPresetAvatarId(candidate)}
                >
                  <ProfileAvatar
                    avatarId={candidate}
                    accentColor={accent}
                    name={candidate}
                    size="sm"
                  />
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="hs-picker-row">
          <span className="hs-field-label">Accent color</span>
          <div className="hs-btn-group" role="group" aria-label="Choose accent color">
            {PROFILE_ACCENT_IDS.map((candidate) => (
              <button
                key={candidate}
                type="button"
                className="hs-btn hs-btn-secondary"
                aria-label={`Accent ${candidate}`}
                aria-pressed={accent === candidate}
                onClick={() => setAccent(candidate)}
              >
                {candidate}
              </button>
            ))}
          </div>
        </div>

        {error ? (
          <p className="hs-diag-output" role="alert">
            {error}
          </p>
        ) : null}
        {feedback ? (
          <p className="hs-account-meta" role="status">
            {feedback}
          </p>
        ) : null}

        <div>
          <button type="submit" className="hs-btn hs-btn-primary" disabled={busy}>
            {busy ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </form>
    </section>
  );
}
