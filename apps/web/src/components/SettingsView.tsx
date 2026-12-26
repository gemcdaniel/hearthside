import {
  CARD_GAMES_SETTINGS_KEY,
  CardBack,
  getCardGamesSettings,
  type AmbientTrackId,
  type CpuSpeed,
  type HolidayMusicMode,
  type TapToConfirmMode,
} from '@hearthside/card-table';
import {
  updateGameSettings,
  type AudioService,
  type Profile,
  type ProfileSettings,
  type SyncStatusState,
} from '@hearthside/game-core';
import {
  CARD_BACK_OPTIONS,
  CARD_FACE_OPTIONS,
  HOLIDAY_LABELS,
  HOLIDAY_OPTIONS,
  TABLE_THEME_OPTIONS,
  ThemeSwitcher,
  resolveActiveHoliday,
  type CardBackId,
  type CardFaceStyleId,
  type HolidayThemeMode,
  type TableThemeId,
  type ThemeMode,
  type ThemeName,
} from '@hearthside/ui';
import { Suspense, lazy, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { buildOidcStartUrl } from '../api/client';
import type { AuthProvidersInfo, RemoteUser } from '../api/types';
import { getAppTitle, getAppVersion } from '../appInfo';
import type { StoragePersistenceStatus } from '../diagnostics/indexedDb';
import { shellGameRegistry } from '../games/shellRegistry';
import {
  exportAllData,
  getStoragePersistenceStatus,
  importAllData,
  requestStoragePersistence,
} from '../storage/hearthsideDb';
import { AdminSettingsSection } from './AdminSettingsSection';
import { ProfileSettingsSection } from './ProfileSettingsSection';

const LazyDiagnosticsPanel = lazy(() =>
  import('./DiagnosticsPanel').then((mod) => ({ default: mod.DiagnosticsPanel })),
);

export interface SettingsViewProps {
  readonly activeProfile: Profile;
  readonly isGuest: boolean;
  readonly remoteUser: RemoteUser | null;
  readonly providers: AuthProvidersInfo | null;
  readonly backendOnline: boolean;
  readonly settings: ProfileSettings;
  readonly audio: AudioService;
  readonly syncState?: SyncStatusState;
  readonly onUpdateSettings: (next: ProfileSettings) => void;
  readonly onDataImported: () => Promise<void>;
  readonly onUserUpdated: (user: RemoteUser) => Promise<void>;
  readonly onSyncNow: () => Promise<void>;
  readonly onSignOut: () => Promise<void>;
  readonly onOpenConflicts?: () => void;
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
  activeProfile,
  isGuest,
  remoteUser,
  providers,
  backendOnline,
  settings,
  audio,
  syncState,
  onUpdateSettings,
  onDataImported,
  onUserUpdated,
  onSyncNow,
  onSignOut,
  onOpenConflicts,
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

  const cardSettings = getCardGamesSettings(settings);
  const detectedHoliday = resolveActiveHoliday(new Date(), cardSettings.holidayThemeMode);

  function updateCardTheme(
    patch: Partial<{
      tableTheme: TableThemeId;
      cardBack: CardBackId;
      cardFaceStyle: CardFaceStyleId;
      holidayThemeMode: HolidayThemeMode;
      holidayMusicMode: HolidayMusicMode;
      ambientTrack: AmbientTrackId;
      cpuSpeed: CpuSpeed;
      tieSpeedToBanter: boolean;
      voiceEnabled: boolean;
      voiceVolume: number;
      captionsEnabled: boolean;
      adultBanter: boolean;
      tapToConfirm: TapToConfirmMode;
    }>,
  ) {
    onUpdateSettings(updateGameSettings(settings, CARD_GAMES_SETTINGS_KEY, patch));
  }

  const canUseAdultBanter = !isGuest && !remoteUser?.isChild;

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
            Appearance, sound, gameplay defaults, and account controls for {activeProfile.name}.
          </p>
        </div>
      </div>

      {isGuest ? (
        <section className="hs-card hs-settings-card" aria-label="Sign in with Google">
          <div className="hs-settings-card-header">
            <div>
              <h3 className="hs-section-title">Playing as Guest (Offline)</h3>
              <p className="hs-account-meta">
                Sign in with {providers?.oidcProviderName || 'Google'} to sync saves, join the
                family leaderboard, and race Head-to-Head.
              </p>
            </div>
            {backendOnline && providers?.oidcEnabled !== false ? (
              <a className="hs-btn hs-btn-primary" href={buildOidcStartUrl('/settings')}>
                Sign in with {providers?.oidcProviderName || 'Google'}
              </a>
            ) : (
              <button type="button" className="hs-btn hs-btn-primary" disabled>
                Sign in with {providers?.oidcProviderName || 'Google'}
              </button>
            )}
          </div>
        </section>
      ) : remoteUser ? (
        <ProfileSettingsSection
          user={remoteUser}
          syncState={syncState}
          onUserUpdated={onUserUpdated}
          onSyncNow={onSyncNow}
          onSignOut={onSignOut}
          onOpenConflicts={onOpenConflicts}
        />
      ) : null}

      {!isGuest && remoteUser?.role === 'admin' ? (
        <AdminSettingsSection currentUserId={remoteUser.id} />
      ) : null}

      <section className="hs-card hs-settings-card" aria-label="Look and Sound">
        <h3 className="hs-settings-heading">Look &amp; Sound ({activeProfile.name})</h3>

        <ThemeSwitcher
          theme={settings.theme}
          mode={settings.mode}
          onThemeChange={handleThemeChange}
          onModeChange={handleModeChange}
        />

        <div className="hs-tabletop-themes" role="group" aria-label="Tabletop and Themes">
          <h4 className="hs-settings-subheading">Tabletop &amp; Themes</h4>

          <div className="hs-theme-group">
            <span className="hs-field-label">Table Surface</span>
            <div className="hs-swatch-grid">
              {TABLE_THEME_OPTIONS.map((opt) => {
                const selected = cardSettings.tableTheme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className="hs-swatch-btn"
                    aria-pressed={selected}
                    onClick={() => updateCardTheme({ tableTheme: opt.id })}
                  >
                    <span
                      className="hs-table-swatch"
                      data-preview-table-theme={opt.id}
                      aria-hidden="true"
                    />
                    <span className="hs-swatch-label">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="hs-theme-group">
            <span className="hs-field-label">Card Back</span>
            <div className="hs-swatch-grid">
              {CARD_BACK_OPTIONS.map((opt) => {
                const selected = cardSettings.cardBack === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className="hs-swatch-btn"
                    aria-pressed={selected}
                    onClick={() => updateCardTheme({ cardBack: opt.id })}
                  >
                    <CardBack size="sm" pattern={opt.id} className="hs-swatch-card-back" />
                    <span className="hs-swatch-label">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="hs-theme-group">
            <span className="hs-field-label">Card Face Style</span>
            <div className="hs-switcher-group">
              {CARD_FACE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className="hs-switcher-btn"
                  aria-pressed={cardSettings.cardFaceStyle === opt.id}
                  onClick={() => updateCardTheme({ cardFaceStyle: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="hs-theme-group">
            <label className="hs-field-label" htmlFor="hs-holiday-theme-select">
              Holiday Themes
              {cardSettings.holidayThemeMode === 'auto' && detectedHoliday
                ? ` (Active: ${HOLIDAY_LABELS[detectedHoliday]})`
                : ''}
            </label>
            <select
              id="hs-holiday-theme-select"
              className="hs-select-control"
              value={cardSettings.holidayThemeMode}
              onChange={(event) =>
                updateCardTheme({
                  holidayThemeMode: event.target.value as HolidayThemeMode,
                })
              }
            >
              <option value="auto">Auto (Seasonal)</option>
              <option value="off">Off</option>
              {HOLIDAY_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <h4 className="hs-subsection-title hs-settings-divider">Sound &amp; Music</h4>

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

          <div className="hs-theme-group">
            <label className="hs-field-label" htmlFor="hs-ambient-track-select">
              Ambient Track
            </label>
            <select
              id="hs-ambient-track-select"
              className="hs-select-control"
              value={cardSettings.ambientTrack}
              onChange={(event) =>
                updateCardTheme({
                  ambientTrack: event.target.value as AmbientTrackId,
                })
              }
            >
              <option value="fireside_acoustic">Fireside Acoustic</option>
              <option value="evening_lounge">Evening Lounge</option>
            </select>
          </div>

          <div className="hs-theme-group">
            <label className="hs-field-label" htmlFor="hs-holiday-music-select">
              Holiday Music
            </label>
            <select
              id="hs-holiday-music-select"
              className="hs-select-control"
              value={cardSettings.holidayMusicMode}
              onChange={(event) =>
                updateCardTheme({
                  holidayMusicMode: event.target.value as HolidayMusicMode,
                })
              }
            >
              <option value="auto">Auto (Seasonal)</option>
              <option value="off">Off</option>
            </select>
          </div>
        </div>
      </section>

      <section className="hs-card hs-settings-card" aria-label="Gameplay">
        <h3 className="hs-settings-heading">Gameplay ({activeProfile.name})</h3>
        <div className="hs-gameplay-groups">
          {shellGameRegistry.list().map((entry) => {
            const GameplayPanel = entry.GameplaySettings;
            if (!GameplayPanel) {
              return null;
            }
            return (
              <div key={entry.metadata.id} className="hs-gameplay-section">
                <h4 className="hs-settings-subheading">{entry.metadata.name}</h4>
                <GameplayPanel settings={settings} onUpdateSettings={onUpdateSettings} />
              </div>
            );
          })}
          <div className="hs-gameplay-section">
            <h4 className="hs-settings-subheading">Card Games</h4>
            <label className="hs-checkbox-label">
              <input
                type="checkbox"
                checked={cardSettings.cpuBanterEnabled}
                onChange={(event) =>
                  onUpdateSettings(
                    updateGameSettings(settings, CARD_GAMES_SETTINGS_KEY, {
                      cpuBanterEnabled: event.target.checked,
                    }),
                  )
                }
              />
              <span>CPU Banter</span>
            </label>

            <label className="hs-checkbox-label">
              <input
                type="checkbox"
                checked={cardSettings.voiceEnabled}
                onChange={(event) => updateCardTheme({ voiceEnabled: event.target.checked })}
              />
              <span>Character Voices</span>
            </label>

            <div className="hs-slider-group">
              <label className="hs-field-label" htmlFor="hs-voice-volume">
                Voice volume ({Math.round(cardSettings.voiceVolume * 100)}%)
              </label>
              <input
                id="hs-voice-volume"
                type="range"
                min={0}
                max={100}
                value={Math.round(cardSettings.voiceVolume * 100)}
                onChange={(event) =>
                  updateCardTheme({ voiceVolume: Number(event.target.value) / 100 })
                }
              />
            </div>

            <label className="hs-checkbox-label">
              <input
                type="checkbox"
                checked={cardSettings.captionsEnabled}
                onChange={(event) => updateCardTheme({ captionsEnabled: event.target.checked })}
              />
              <span>Banter Captions</span>
            </label>

            <div className="hs-theme-group">
              <label className="hs-field-label" htmlFor="hs-cpu-speed-select">
                CPU Speed
              </label>
              <select
                id="hs-cpu-speed-select"
                className="hs-select-control"
                value={cardSettings.cpuSpeed}
                onChange={(event) => updateCardTheme({ cpuSpeed: event.target.value as CpuSpeed })}
              >
                <option value="slow">Slow</option>
                <option value="normal">Normal</option>
                <option value="fast">Fast</option>
              </select>
            </div>

            <label className="hs-checkbox-label">
              <input
                type="checkbox"
                checked={cardSettings.tieSpeedToBanter}
                onChange={(event) => updateCardTheme({ tieSpeedToBanter: event.target.checked })}
              />
              <span>Wait for banter before next CPU turn</span>
            </label>

            <div className="hs-theme-group">
              <label className="hs-field-label" htmlFor="hs-tap-to-confirm-select">
                Tap-to-Confirm Card Play
              </label>
              <select
                id="hs-tap-to-confirm-select"
                className="hs-select-control"
                value={cardSettings.tapToConfirm}
                onChange={(event) =>
                  updateCardTheme({ tapToConfirm: event.target.value as TapToConfirmMode })
                }
              >
                <option value="auto">Auto (Mobile / Touch)</option>
                <option value="on">Always On</option>
                <option value="off">Always Off</option>
              </select>
            </div>

            {canUseAdultBanter ? (
              <label className="hs-checkbox-label">
                <input
                  type="checkbox"
                  checked={cardSettings.adultBanter}
                  onChange={(event) => updateCardTheme({ adultBanter: event.target.checked })}
                />
                <span>Adult Banter (PG-13)</span>
              </label>
            ) : null}
          </div>
        </div>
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
