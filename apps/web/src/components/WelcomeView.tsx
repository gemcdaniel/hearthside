import type { ThemeMode } from '@hearthside/ui';
import { getAppTitle } from '../appInfo';
import { buildOidcStartUrl } from '../api/client';
import type { AuthProvidersInfo, RemoteUser } from '../api/types';
import { ProfileAvatar } from './ProfileAvatar';
import { HearthsideEmblem } from './ShellNav';
import { isAvatarId, isProfileAccentId } from '@hearthside/game-core';

export interface WelcomeViewProps {
  readonly themeMode: ThemeMode;
  readonly onToggleMode: (next: ThemeMode) => void;
  readonly providers: AuthProvidersInfo | null;
  readonly backendOnline: boolean;
  readonly pendingUser: RemoteUser | null;
  readonly busy?: boolean;
  readonly error?: string | null;
  readonly onJustPlayOffline: () => void;
  readonly onCheckAgain: () => Promise<void>;
  readonly onSignOut: () => Promise<void>;
}

export function WelcomeView({
  themeMode,
  onToggleMode,
  providers,
  backendOnline,
  pendingUser,
  busy = false,
  error = null,
  onJustPlayOffline,
  onCheckAgain,
  onSignOut,
}: WelcomeViewProps) {
  const appTitle = getAppTitle();
  const oidcUrl = buildOidcStartUrl();
  const oidcEnabled = providers?.oidcEnabled !== false;
  const providerName = providers?.oidcProviderName?.trim() || 'Google';
  const isDenied = pendingUser?.status === 'denied';
  const isPending = pendingUser?.status === 'pending';

  return (
    <div className="hs-welcome-shell" data-view="welcome">
      <header className="hs-welcome-header">
        <div className="hs-welcome-brand">
          <HearthsideEmblem />
          <div>
            <h1 className="hs-title">{appTitle}</h1>
            <p className="hs-subtitle">Offline-first family puzzles and card games</p>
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

      <main className="hs-welcome-single">
        {isPending || isDenied ? (
          <section
            className="hs-card hs-welcome-card"
            aria-label={isDenied ? 'Access Denied' : 'Waiting for Approval'}
          >
            <div className="hs-welcome-preview">
              <ProfileAvatar
                avatarId={
                  isAvatarId(pendingUser.presetAvatarId) ? pendingUser.presetAvatarId : 'fox'
                }
                accentColor={
                  isProfileAccentId(pendingUser.accent) ? pendingUser.accent : 'terracotta'
                }
                avatarSource={pendingUser.avatarSource}
                avatarUrl={pendingUser.avatarUrl}
                name={pendingUser.nickname}
                size="lg"
              />
              <div className="hs-household-member-meta">
                <span className="hs-profile-row-name">{pendingUser.nickname}</span>
                <span className="hs-account-meta">{pendingUser.email}</span>
              </div>
            </div>

            <div>
              <h2 className="hs-section-title">
                {isDenied ? 'Access Denied' : 'Waiting for Approval'}
              </h2>
              <p className="hs-library-caption">
                {isDenied
                  ? 'This account does not have permission to access this Hearthside server. You can sign out or play offline on this device.'
                  : 'Your account is signed in and waiting for a family admin to approve access. Once approved, you can sync saves, join leaderboards, and play Head-to-Head.'}
              </p>
            </div>

            {error ? (
              <p className="hs-diag-output" role="alert">
                {error}
              </p>
            ) : null}

            <div className="hs-btn-group">
              {!isDenied ? (
                <button
                  type="button"
                  className="hs-btn hs-btn-primary"
                  disabled={busy}
                  onClick={() => void onCheckAgain()}
                >
                  {busy ? 'Checking...' : 'Check Again'}
                </button>
              ) : null}
              <button
                type="button"
                className="hs-btn hs-btn-secondary"
                disabled={busy}
                onClick={onJustPlayOffline}
              >
                Just Play (Offline)
              </button>
              <button
                type="button"
                className="hs-btn hs-btn-secondary"
                disabled={busy}
                onClick={() => void onSignOut()}
              >
                Sign Out
              </button>
            </div>
          </section>
        ) : (
          <section className="hs-card hs-welcome-card" aria-label={`Sign in to ${appTitle}`}>
            <div>
              <h2 className="hs-section-title">Welcome to {appTitle}</h2>
              <p className="hs-library-caption">
                {appTitle} is a cozy, offline-first family collection of puzzles, card games, board
                games, and dice games — zero ads, zero trackers, and kid-safe defaults. Play
                immediately offline, or sign in with {providerName} to sync progress, join the
                family leaderboard, and play online tables.
              </p>
            </div>

            {error ? (
              <p className="hs-diag-output" role="alert">
                {error}
              </p>
            ) : null}

            {!backendOnline ? (
              <p className="hs-account-meta">
                Server is currently unreachable. You can play all games offline right now.
              </p>
            ) : !oidcEnabled ? (
              <p className="hs-account-meta">
                {providerName} sign-in is not configured on this server yet.
              </p>
            ) : null}

            <div className="hs-welcome-actions">
              {oidcEnabled && backendOnline ? (
                <a className="hs-btn hs-btn-primary hs-welcome-cta" href={oidcUrl}>
                  Sign in with {providerName}
                </a>
              ) : (
                <button type="button" className="hs-btn hs-btn-primary hs-welcome-cta" disabled>
                  Sign in with {providerName}
                </button>
              )}
              <button
                type="button"
                className="hs-btn hs-btn-secondary hs-welcome-cta"
                disabled={busy}
                onClick={onJustPlayOffline}
              >
                Just Play (Offline)
              </button>
            </div>

            <p className="hs-account-meta">
              Guest progress stays on this device. You can sign in anytime from Settings.{' '}
              <a className="hs-legal-link" href="/privacy">
                Privacy Policy
              </a>
            </p>
          </section>
        )}
      </main>

      <footer className="hs-welcome-footer" aria-label="Legal">
        <span>{appTitle} &middot; Offline-first family games</span>
        <a className="hs-legal-link" href="/privacy">
          Privacy Policy
        </a>
      </footer>
    </div>
  );
}
