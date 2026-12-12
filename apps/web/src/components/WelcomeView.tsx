import {
  CHARACTER_AVATAR_IDS,
  MAX_NICKNAME_LENGTH,
  PROFILE_ACCENT_IDS,
  validateNickname,
  type AvatarId,
  type ProfileAccentId,
} from '@hearthside/game-core';
import type { ThemeMode } from '@hearthside/ui';
import { useState, type FormEvent } from 'react';
import { getAppTitle } from '../appInfo';
import type { AuthProvidersInfo, AuthSessionPayload } from '../api/types';
import { DEFAULT_PROFILE_NAME } from '../storage/hearthsideDb';
import { AccountHouseholdSection, type AccountBackendState } from './AccountHouseholdSection';
import { NicknamePicker } from './NicknamePicker';
import { ProfileAvatar } from './ProfileAvatar';
import { HearthsideEmblem } from './ShellNav';

export interface WelcomeViewProps {
  readonly themeMode: ThemeMode;
  readonly onToggleMode: (next: ThemeMode) => void;
  readonly onCreateLocalProfile: (input: {
    readonly name: string;
    readonly avatarId: AvatarId;
    readonly accentColor: ProfileAccentId;
  }) => Promise<void>;
  readonly session: AuthSessionPayload | null;
  readonly providers: AuthProvidersInfo | null;
  readonly backendState: AccountBackendState;
  readonly pendingInviteToken?: string | null;
  readonly onRefreshAccountStatus: () => Promise<void>;
  readonly onSessionChanged: (next: AuthSessionPayload | null) => Promise<void>;
  readonly onClearPendingInvite: () => void;
}

const noopAsync = async () => {};

export function WelcomeView({
  themeMode,
  onToggleMode,
  onCreateLocalProfile,
  session,
  providers,
  backendState,
  pendingInviteToken,
  onRefreshAccountStatus,
  onSessionChanged,
  onClearPendingInvite,
}: WelcomeViewProps) {
  const [name, setName] = useState('');
  const [avatarId, setAvatarId] = useState<AvatarId>('fox');
  const [accentColor, setAccentColor] = useState<ProfileAccentId>('terracotta');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const appTitle = getAppTitle();

  async function submitLocalProfile(useQuickDefault: boolean) {
    setError(null);
    let resolvedName = DEFAULT_PROFILE_NAME;
    if (!useQuickDefault && name.trim().length > 0) {
      const check = validateNickname(name);
      if (!check.ok) {
        setError(check.reason);
        return;
      }
      resolvedName = check.normalized;
    }

    setBusy(true);
    try {
      await onCreateLocalProfile({
        name: resolvedName,
        avatarId,
        accentColor,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create local profile.');
    } finally {
      setBusy(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitLocalProfile(false);
  }

  return (
    <div className="hs-welcome-shell" data-view="welcome">
      <header className="hs-welcome-header">
        <div className="hs-welcome-brand">
          <HearthsideEmblem />
          <div>
            <h1 className="hs-title">Welcome to {appTitle}</h1>
            <p className="hs-subtitle">
              Choose a profile to play offline right away, or sign in to connect your household.
            </p>
          </div>
        </div>

        <div className="hs-btn-group" role="group" aria-label="Color appearance">
          <button
            type="button"
            className="hs-btn hs-btn-secondary"
            aria-pressed={themeMode === 'light'}
            onClick={() => onToggleMode('light')}
          >
            Light
          </button>
          <button
            type="button"
            className="hs-btn hs-btn-secondary"
            aria-pressed={themeMode === 'dark'}
            onClick={() => onToggleMode('dark')}
          >
            Dark
          </button>
        </div>
      </header>

      <main className="hs-welcome-grid">
        <section className="hs-card hs-welcome-card" aria-label="Create Local Profile">
          <div>
            <h2 className="hs-section-title">Play Offline</h2>
            <p className="hs-library-caption">
              Create your player profile on this device. No email or internet required, and you can
              link a household account anytime in Settings.
            </p>
          </div>

          <form
            className="hs-account-panel"
            onSubmit={handleFormSubmit}
            aria-label="Create Initial Profile"
          >
            <div className="hs-welcome-preview">
              <ProfileAvatar avatarId={avatarId} accentColor={accentColor} size="lg" />
              <div className="hs-household-member-meta">
                <span className="hs-profile-row-name">
                  {name.trim() ? name.trim() : DEFAULT_PROFILE_NAME}
                </span>
                <span className="hs-account-meta">Saved locally on this device</span>
              </div>
            </div>

            <div className="hs-form-row">
              <label className="hs-field-label" htmlFor="hs-welcome-profile-name">
                Nickname (optional)
              </label>
              <input
                id="hs-welcome-profile-name"
                type="text"
                className="hs-input"
                placeholder={`e.g. Cozy Fox (defaults to ${DEFAULT_PROFILE_NAME})`}
                maxLength={MAX_NICKNAME_LENGTH}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setError(null);
                }}
              />
              <NicknamePicker
                label="Fun Nicknames"
                currentValue={name}
                onSelectNickname={(picked) => {
                  setName(picked);
                  setError(null);
                }}
              />
            </div>

            <div className="hs-picker-row">
              <span className="hs-field-label">Profile picture</span>
              <div className="hs-btn-group" role="group" aria-label="Choose welcome avatar">
                {CHARACTER_AVATAR_IDS.map((candidate) => (
                  <button
                    key={candidate}
                    type="button"
                    className="hs-picker-btn"
                    aria-label={`Welcome avatar ${candidate}`}
                    aria-pressed={avatarId === candidate}
                    onClick={() => setAvatarId(candidate)}
                  >
                    <ProfileAvatar avatarId={candidate} accentColor={accentColor} size="sm" />
                  </button>
                ))}
              </div>
            </div>

            <div className="hs-picker-row">
              <span className="hs-field-label">Accent color</span>
              <div className="hs-btn-group" role="group" aria-label="Choose welcome accent">
                {PROFILE_ACCENT_IDS.map((candidate) => (
                  <button
                    key={candidate}
                    type="button"
                    className="hs-btn hs-btn-secondary"
                    aria-label={`Welcome accent ${candidate}`}
                    aria-pressed={accentColor === candidate}
                    onClick={() => setAccentColor(candidate)}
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

            <div className="hs-btn-group">
              <button type="submit" className="hs-btn hs-btn-primary" disabled={busy}>
                {busy ? 'Starting...' : 'Create Profile & Play'}
              </button>
              <button
                type="button"
                className="hs-btn hs-btn-secondary"
                disabled={busy}
                onClick={() => void submitLocalProfile(true)}
              >
                Quick Start Offline
              </button>
            </div>
          </form>
        </section>

        <section className="hs-card hs-welcome-card" aria-label="Sign In or Create Account">
          <div>
            <h2 className="hs-section-title">Sign In or Create Account</h2>
            <p className="hs-library-caption">
              Connect to your family&rsquo;s Hearthside server to sync saves across devices and join
              household leaderboards.
            </p>
          </div>

          <AccountHouseholdSection
            variant="onboarding"
            session={session}
            providers={providers}
            backendState={backendState}
            cachedBankCount={0}
            localProfiles={[]}
            initialInviteToken={pendingInviteToken}
            onRefreshStatus={onRefreshAccountStatus}
            onSessionChanged={onSessionChanged}
            onLinkLocalProfile={noopAsync}
            onUnlinkLocalProfile={noopAsync}
            onAddRemoteProfileToDevice={noopAsync}
            onSyncNow={noopAsync}
            onClearPendingInvite={onClearPendingInvite}
          />
        </section>
      </main>
    </div>
  );
}
