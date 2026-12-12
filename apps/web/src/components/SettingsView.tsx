import type {
  AudioService,
  Profile,
  ProfileSettings,
  SyncStatusState,
} from '@hearthside/game-core';
import { ThemeSwitcher, type ThemeMode, type ThemeName } from '@hearthside/ui';
import { Suspense, lazy, useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { AuthProvidersInfo, AuthSessionPayload, RemoteHouseholdProfile } from '../api/types';
import { getAppTitle, getAppVersion } from '../appInfo';
import type { StoragePersistenceStatus } from '../diagnostics/indexedDb';
import { shellGameRegistry } from '../games/shellRegistry';
import {
  exportAllData,
  getStoragePersistenceStatus,
  importAllData,
  requestStoragePersistence,
} from '../storage/hearthsideDb';
import { AccountHouseholdSection, type AccountBackendState } from './AccountHouseholdSection';

const LazyDiagnosticsPanel = lazy(() =>
  import('./DiagnosticsPanel').then((mod) => ({ default: mod.DiagnosticsPanel })),
);

export interface SettingsViewProps {
  readonly profiles: readonly Profile[];
  readonly activeProfile: Profile;
  readonly settings: ProfileSettings;
  readonly audio: AudioService;
  readonly onUpdateSettings: (next: ProfileSettings) => void;
  readonly onDataImported: () => Promise<void>;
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
  readonly onSyncNow: () => Promise<void>;
  readonly onOpenConflicts?: () => void;
  readonly onClearPendingInvite: () => void;
}

function formatPersistenceLabel(status: StoragePersistenceStatus | 'checking'): string {
  switch (status) {
    case 'checking':
      return 'Checking...';
    case 'granted':
      return 'Granted';
    case 'denied':
      return 'Not granted';
    case 'unsupported':
      return 'Unsupported';
  }
}

export function SettingsView({
  profiles,
  activeProfile,
  settings,
  audio,
  onUpdateSettings,
  onDataImported,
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
  onSyncNow,
  onOpenConflicts,
  onClearPendingInvite,
}: SettingsViewProps) {
  const [persistStatus, setPersistStatus] = useState<StoragePersistenceStatus | 'checking'>(
    'checking',
  );
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  const appTitle = getAppTitle();
  const appVersion = getAppVersion();
  const engineVersion = shellGameRegistry
    .listMetadata()
    .find((game) => game.engineVersion)?.engineVersion;

  useEffect(() => {
    let active = true;
    void getStoragePersistenceStatus()
      .then((status) => {
        if (active) {
          setPersistStatus(status);
        }
      })
      .catch(() => {
        if (active) {
          setPersistStatus('unsupported');
        }
      });

    return () => {
      active = false;
    };
  }, []);

  function handleThemeChange(theme: ThemeName) {
    onUpdateSettings({ ...settings, theme });
  }

  function handleModeChange(mode: ThemeMode) {
    onUpdateSettings({ ...settings, mode });
  }

  async function handleExport() {
    setBackupStatus(null);
    try {
      const json = await exportAllData();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `hearthside-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setBackupStatus('Exported backup JSON file.');
    } catch (err) {
      setBackupStatus(err instanceof Error ? err.message : 'Failed to export backup data.');
    }
  }

  async function handleImportChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setBackupStatus(null);
    try {
      const text = await file.text();
      const imported = await importAllData(text);
      await onDataImported();
      setBackupStatus(
        `Imported ${imported.data.profiles.length} profile(s) and ${imported.data.saves.length} save(s).`,
      );
    } catch (err) {
      setBackupStatus(err instanceof Error ? err.message : 'Failed to import backup file.');
    }
  }

  async function handleRequestPersist() {
    const status = await requestStoragePersistence().catch(() => getStoragePersistenceStatus());
    setPersistStatus(status);
  }

  return (
    <section className="hs-screen hs-settings-screen" aria-label="Settings">
      <div className="hs-screen-header">
        <div>
          <h2 className="hs-section-title">Settings</h2>
          <p className="hs-library-caption">
            Appearance, sound, Sudoku defaults, and home-server sync for {activeProfile.name}.
          </p>
        </div>
      </div>

      <section className="hs-card hs-settings-card" aria-label="Look and Sound">
        <h3 className="hs-settings-heading">Look &amp; Sound ({activeProfile.name})</h3>

        <ThemeSwitcher
          theme={settings.theme}
          mode={settings.mode}
          onThemeChange={handleThemeChange}
          onModeChange={handleModeChange}
        />

        <div className="hs-setting-row">
          <label className="hs-checkbox-label">
            <input
              type="checkbox"
              checked={settings.sfxEnabled}
              onChange={(event) =>
                onUpdateSettings({ ...settings, sfxEnabled: event.target.checked })
              }
            />
            <span>Sound effects (SFX)</span>
          </label>

          <div className="hs-slider-group">
            <label className="hs-field-label" htmlFor="hs-sfx-volume">
              SFX volume ({Math.round(settings.sfxVolume * 100)}%)
            </label>
            <input
              id="hs-sfx-volume"
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.sfxVolume * 100)}
              onChange={(event) =>
                onUpdateSettings({
                  ...settings,
                  sfxVolume: Number(event.target.value) / 100,
                })
              }
            />
            <button
              type="button"
              className="hs-btn hs-btn-secondary"
              onClick={() => {
                void audio.unlock();
                audio.playSfx('hint');
              }}
            >
              Test Sound
            </button>
          </div>
        </div>

        <div className="hs-setting-row">
          <label className="hs-checkbox-label">
            <input
              type="checkbox"
              checked={settings.musicEnabled}
              aria-label="Background music"
              onChange={(event) => {
                if (event.target.checked) {
                  void audio.unlock();
                }
                onUpdateSettings({ ...settings, musicEnabled: event.target.checked });
              }}
            />
            <span>Background music</span>
          </label>

          <div className="hs-slider-group">
            <label className="hs-field-label" htmlFor="hs-music-volume">
              Music volume ({Math.round(settings.musicVolume * 100)}%)
            </label>
            <input
              id="hs-music-volume"
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.musicVolume * 100)}
              onChange={(event) =>
                onUpdateSettings({
                  ...settings,
                  musicVolume: Number(event.target.value) / 100,
                })
              }
            />
          </div>
        </div>
      </section>

      <section className="hs-card hs-settings-card" aria-label="Gameplay">
        <h3 className="hs-settings-heading">Gameplay ({activeProfile.name})</h3>
        <label className="hs-checkbox-label">
          <input
            type="checkbox"
            checked={settings.sudoku.flagDuplicateConflicts}
            onChange={(event) =>
              onUpdateSettings({
                ...settings,
                sudoku: {
                  ...settings.sudoku,
                  flagDuplicateConflicts: event.target.checked,
                },
              })
            }
          />
          <span>Flag duplicate conflicts in row, column, or box</span>
        </label>

        <label className="hs-checkbox-label">
          <input
            type="checkbox"
            checked={settings.sudoku.flagWrongValues}
            onChange={(event) =>
              onUpdateSettings({
                ...settings,
                sudoku: {
                  ...settings.sudoku,
                  flagWrongValues: event.target.checked,
                },
              })
            }
          />
          <span>Flag wrong values live (kid-friendly)</span>
        </label>

        <label className="hs-checkbox-label">
          <input
            type="checkbox"
            checked={settings.sudoku.highlightMatchingNotes}
            onChange={(event) =>
              onUpdateSettings({
                ...settings,
                sudoku: {
                  ...settings.sudoku,
                  highlightMatchingNotes: event.target.checked,
                },
              })
            }
          />
          <span>Highlight matching notes for selected number</span>
        </label>
      </section>

      <section className="hs-card hs-settings-card" aria-label="Account and Sync">
        <AccountHouseholdSection
          variant="account-sync"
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
          onSyncNow={onSyncNow}
          onOpenConflicts={onOpenConflicts}
          onClearPendingInvite={onClearPendingInvite}
        />
      </section>

      <section className="hs-card hs-settings-card" aria-label="Data and Diagnostics">
        <details className="hs-settings-accordion">
          <summary className="hs-diagnostics-summary">Data &amp; Diagnostics</summary>
          <div className="hs-settings-accordion-body">
            <div className="hs-diag-row">
              <span className="hs-diag-label">
                Persistent Storage:{' '}
                <span
                  className="hs-badge"
                  data-tone={persistStatus === 'granted' ? 'success' : 'warning'}
                >
                  {formatPersistenceLabel(persistStatus)}
                </span>
              </span>
              <button
                type="button"
                className="hs-btn hs-btn-secondary"
                onClick={() => void handleRequestPersist()}
              >
                Request Persist
              </button>
            </div>

            <div className="hs-btn-group">
              <button
                type="button"
                className="hs-btn hs-btn-primary"
                onClick={() => void handleExport()}
              >
                Export Save Data (JSON)
              </button>
              <button
                type="button"
                className="hs-btn hs-btn-secondary"
                onClick={() => importInputRef.current?.click()}
              >
                Import Save Data (JSON)
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                className="hs-sr-only"
                aria-label="Import save backup file"
                onChange={(event) => void handleImportChange(event)}
              />
            </div>

            {backupStatus ? (
              <p className="hs-diag-output" aria-live="polite">
                {backupStatus}
              </p>
            ) : null}

            <details
              className="hs-diagnostics-drawer"
              onToggle={(event) => setDiagnosticsOpen(event.currentTarget.open)}
            >
              <summary className="hs-diagnostics-summary">Developer Diagnostics</summary>
              {diagnosticsOpen ? (
                <Suspense fallback={<p className="hs-diag-output">Loading diagnostics...</p>}>
                  <LazyDiagnosticsPanel />
                </Suspense>
              ) : null}
            </details>

            <footer className="hs-settings-version-footer" aria-label="Application version">
              <span>
                {appTitle} v{appVersion}
              </span>
              {engineVersion ? <span>Go Engine v{engineVersion}</span> : null}
            </footer>
          </div>
        </details>
      </section>
    </section>
  );
}
