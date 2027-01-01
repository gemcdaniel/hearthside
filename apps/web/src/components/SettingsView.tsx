import {
  AMBIENT_TRACK_OPTIONS,
  BANTER_FREQUENCY_OPTIONS,
  CARD_DECK_OPTIONS,
  CARD_GAMES_SETTINGS_KEY,
  CardBack,
  PlayingCard,
  TableAudioEngine,
  getCardGamesSettings,
  normalizeCardDeckId,
  type AmbientTrackId,
  type BanterFrequency,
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
  BOARD_THEME_OPTIONS,
  CARD_BACK_OPTIONS,
  HOLIDAY_LABELS,
  HOLIDAY_OPTIONS,
  TABLE_THEME_OPTIONS,
  ThemeSwitcher,
  resolveActiveHoliday,
  type BoardThemeId,
  type CardBackId,
  type CardFaceStyleId,
  type HolidayThemeMode,
  type TableThemeId,
  type ThemeMode,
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
import { AdminInviteCard } from './AdminInviteCard';
import { AdminSettingsSection } from './AdminSettingsSection';
import { ProfileSettingsSection } from './ProfileSettingsSection';

const LazyDiagnosticsPanel = lazy(() =>
  import('./DiagnosticsPanel').then((mod) => ({ default: mod.DiagnosticsPanel })),
);

export type SettingsTabId = 'general' | 'tabletop' | 'audio' | 'gameplay' | 'account';

interface SettingsTabItem {
  readonly id: SettingsTabId;
  readonly label: string;
}

const SETTINGS_TABS: readonly SettingsTabItem[] = [
  { id: 'general', label: 'General & Appearance' },
  { id: 'tabletop', label: 'Card Decks & Tabletop' },
  { id: 'audio', label: 'Sound, Music & Voices' },
  { id: 'gameplay', label: 'Gameplay & Pacing' },
  { id: 'account', label: 'Profile & Account' },
];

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
  const [activeTab, setActiveTab] = useState<SettingsTabId>('general');
  const [persistStatus, setPersistStatus] = useState<StoragePersistenceStatus | 'checking'>(
    'checking',
  );
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [previewingMusic, setPreviewingMusic] = useState(false);
  const previewEngineRef = useRef<TableAudioEngine | null>(null);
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

  function handleModeChange(mode: ThemeMode) {
    onUpdateSettings({ ...settings, theme: 'warm-hearthside', mode });
  }

  const cardSettings = getCardGamesSettings(settings);
  const detectedHoliday = resolveActiveHoliday(new Date(), cardSettings.holidayThemeMode);
  const activeHolidayMusic = cardSettings.holidayMusicMode === 'auto' ? detectedHoliday : null;
  const activeDeckId = normalizeCardDeckId(cardSettings.cardFaceStyle);

  useEffect(() => {
    const engine = previewEngineRef.current;
    if (engine) {
      engine.updateConfig({
        musicVolume: settings.musicVolume,
        holidayMusicMode: cardSettings.holidayMusicMode,
        holidayThemeMode: cardSettings.holidayThemeMode,
        ambientTrack: cardSettings.ambientTrack,
      });
    }
  }, [
    settings.musicVolume,
    cardSettings.holidayMusicMode,
    cardSettings.holidayThemeMode,
    cardSettings.ambientTrack,
  ]);

  useEffect(() => {
    if (activeTab !== 'audio' && previewEngineRef.current) {
      previewEngineRef.current.stopPreview();
      setPreviewingMusic(false);
    }
  }, [activeTab]);

  useEffect(() => {
    return () => {
      previewEngineRef.current?.dispose();
      previewEngineRef.current = null;
    };
  }, []);

  function handleToggleMusicPreview() {
    if (previewingMusic) {
      previewEngineRef.current?.stopPreview();
      setPreviewingMusic(false);
      return;
    }
    if (!previewEngineRef.current) {
      previewEngineRef.current = new TableAudioEngine({
        initialConfig: {
          sfxEnabled: false,
          musicEnabled: false,
          musicVolume: Math.max(0.35, settings.musicVolume),
          holidayMusicMode: cardSettings.holidayMusicMode,
          holidayThemeMode: cardSettings.holidayThemeMode,
          ambientTrack: cardSettings.ambientTrack,
        },
      });
    } else {
      previewEngineRef.current.updateConfig({
        musicVolume: Math.max(0.35, settings.musicVolume),
        holidayMusicMode: cardSettings.holidayMusicMode,
        holidayThemeMode: cardSettings.holidayThemeMode,
        ambientTrack: cardSettings.ambientTrack,
      });
    }
    void previewEngineRef.current.startPreview();
    setPreviewingMusic(true);
  }

  function updateCardTheme(
    patch: Partial<{
      tableTheme: TableThemeId;
      boardTheme: BoardThemeId;
      cardBack: CardBackId;
      cardFaceStyle: CardFaceStyleId;
      fourColorDeck: boolean;
      holidayThemeMode: HolidayThemeMode;
      holidayMusicMode: HolidayMusicMode;
      ambientTrack: AmbientTrackId;
      banterFrequency: BanterFrequency;
      cpuBanterEnabled: boolean;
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
            Personalize appearance, decks, audio, gameplay pacing, and account controls for{' '}
            {activeProfile.name}.
          </p>
        </div>
      </div>

      <div className="hs-settings-layout">
        <div className="hs-settings-nav-wrap">
          <div className="hs-settings-nav" role="tablist" aria-label="Settings sections">
            {SETTINGS_TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`hs-settings-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`hs-settings-panel-${tab.id}`}
                  className={`hs-settings-nav-btn ${selected ? 'is-active' : ''}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="hs-settings-content">
          {activeTab === 'general' ? (
            <div
              role="tabpanel"
              id="hs-settings-panel-general"
              aria-labelledby="hs-settings-tab-general"
              className="hs-settings-panel"
            >
              <section className="hs-card hs-settings-card" aria-label="Appearance">
                <div className="hs-settings-card-intro">
                  <h3 className="hs-settings-heading">Warm Hearthside Appearance</h3>
                  <p className="hs-account-meta">
                    Choose Light or Dark mode for the unified Warm Hearthside theme.
                  </p>
                </div>

                <ThemeSwitcher
                  theme="warm-hearthside"
                  mode={settings.mode}
                  onModeChange={handleModeChange}
                />

                <div className="hs-theme-group hs-settings-divider">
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
              </section>

              <section className="hs-card hs-settings-card" aria-label="Accessibility">
                <div className="hs-settings-card-intro">
                  <h3 className="hs-settings-heading">Accessibility</h3>
                  <p className="hs-account-meta">
                    Comfort controls apply across all puzzle boards and card tables.
                  </p>
                </div>

                <label className="hs-checkbox-label">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.reducedMotion)}
                    onChange={(event) =>
                      onUpdateSettings({
                        ...settings,
                        reducedMotion: event.target.checked,
                      })
                    }
                  />
                  <span>Reduce Motion (disable hover lifts and card transitions)</span>
                </label>
                <p className="hs-account-meta">
                  System <code>prefers-reduced-motion</code> is always respected automatically.
                </p>
              </section>
            </div>
          ) : null}

          {activeTab === 'tabletop' ? (
            <div
              role="tabpanel"
              id="hs-settings-panel-tabletop"
              aria-labelledby="hs-settings-tab-tabletop"
              className="hs-settings-panel"
            >
              <section className="hs-card hs-settings-card" aria-label="Tabletop and Decks">
                <div className="hs-settings-card-intro">
                  <h3 className="hs-settings-heading">Card Decks &amp; Tabletop</h3>
                  <p className="hs-account-meta">
                    Preview table surfaces, card faces, and deck backs before you deal.
                  </p>
                </div>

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

                <div className="hs-theme-group hs-settings-divider">
                  <span className="hs-field-label">Board Surface</span>
                  <div className="hs-swatch-grid" role="group" aria-label="Board Surface">
                    {BOARD_THEME_OPTIONS.map((opt) => {
                      const selected = cardSettings.boardTheme === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className="hs-swatch-btn"
                          aria-pressed={selected}
                          onClick={() => updateCardTheme({ boardTheme: opt.id })}
                        >
                          <span
                            className="hs-board-swatch"
                            data-preview-board-theme={opt.id}
                            aria-hidden="true"
                          />
                          <span className="hs-swatch-label">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="hs-theme-group hs-settings-divider">
                  <span className="hs-field-label">Card Face Style &amp; Decks</span>
                  <div className="hs-deck-gallery-grid" role="group" aria-label="Card Face Style">
                    {CARD_DECK_OPTIONS.map((deck) => {
                      const selected = activeDeckId === deck.id;
                      return (
                        <button
                          key={deck.id}
                          type="button"
                          className="hs-deck-preview-card hs-deck-gallery-card"
                          aria-pressed={selected}
                          onClick={() => updateCardTheme({ cardFaceStyle: deck.id })}
                        >
                          <span
                            className="hs-deck-face-stage hs-deck-gallery-stage"
                            data-card-face={deck.id}
                            aria-hidden="true"
                          >
                            <PlayingCard
                              card={{ suit: 'S', rank: 14 }}
                              faceStyle={deck.id}
                              fourColor={cardSettings.fourColorDeck}
                              size="sm"
                            />
                            <PlayingCard
                              card={{ suit: 'H', rank: 12 }}
                              faceStyle={deck.id}
                              fourColor={cardSettings.fourColorDeck}
                              size="sm"
                            />
                            <PlayingCard
                              card={{ suit: 'D', rank: 13 }}
                              faceStyle={deck.id}
                              fourColor={cardSettings.fourColorDeck}
                              size="sm"
                            />
                            <PlayingCard
                              card={{ suit: 'C', rank: 11 }}
                              faceStyle={deck.id}
                              fourColor={cardSettings.fourColorDeck}
                              size="sm"
                            />
                          </span>
                          <span className="hs-deck-gallery-meta">
                            <span className="hs-swatch-label">{deck.name}</span>
                            <span className="hs-deck-gallery-desc">{deck.description}</span>
                            <span className="hs-deck-tag-row">
                              {deck.tags.map((tag) => (
                                <span key={tag} className="hs-badge">
                                  {tag}
                                </span>
                              ))}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="hs-setting-row">
                    <label className="hs-checkbox-label">
                      <input
                        type="checkbox"
                        checked={cardSettings.fourColorDeck}
                        onChange={(event) =>
                          updateCardTheme({ fourColorDeck: event.target.checked })
                        }
                      />
                      <span>4-Color Deck (Blue Diamonds &amp; Green Clubs)</span>
                    </label>
                  </div>
                </div>

                <div className="hs-theme-group hs-settings-divider">
                  <span className="hs-field-label">Card Back</span>
                  <div className="hs-deck-back-grid" role="group" aria-label="Card Back">
                    {CARD_BACK_OPTIONS.map((opt) => {
                      const selected = cardSettings.cardBack === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className="hs-deck-preview-card"
                          aria-pressed={selected}
                          onClick={() => updateCardTheme({ cardBack: opt.id })}
                        >
                          <span className="hs-deck-back-stage" aria-hidden="true">
                            <CardBack size="md" pattern={opt.id} />
                          </span>
                          <span className="hs-swatch-label">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            </div>
          ) : null}

          {activeTab === 'audio' ? (
            <div
              role="tabpanel"
              id="hs-settings-panel-audio"
              aria-labelledby="hs-settings-tab-audio"
              className="hs-settings-panel"
            >
              <section className="hs-card hs-settings-card" aria-label="Sound, Music and Voices">
                <div className="hs-settings-card-intro">
                  <h3 className="hs-settings-heading">Sound, Music &amp; Voices</h3>
                  <p className="hs-account-meta">
                    Tune foley sound effects, ambient music, and CPU character voiceovers.
                  </p>
                </div>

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

                <div className="hs-setting-row hs-settings-divider">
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

                  {activeHolidayMusic && settings.musicEnabled ? (
                    <div className="hs-holiday-music-banner" role="status">
                      <span className="hs-badge" data-tone="warning">
                        Holiday Override Active: {HOLIDAY_LABELS[activeHolidayMusic]}
                      </span>
                    </div>
                  ) : null}

                  <div className="hs-theme-group">
                    <label className="hs-field-label" htmlFor="hs-music-track-select">
                      Music Track
                    </label>
                    <div className="hs-track-preview-row">
                      <select
                        id="hs-music-track-select"
                        className="hs-select-control"
                        value={
                          cardSettings.holidayMusicMode === 'auto'
                            ? 'auto'
                            : cardSettings.ambientTrack
                        }
                        onChange={(event) => {
                          const val = event.target.value;
                          if (val === 'auto') {
                            updateCardTheme({
                              holidayMusicMode: 'auto',
                              ambientTrack: 'fireside_acoustic',
                            });
                          } else {
                            updateCardTheme({
                              holidayMusicMode: 'off',
                              ambientTrack: val as AmbientTrackId,
                            });
                          }
                        }}
                      >
                        <option value="auto">Auto (Seasonal)</option>
                        {AMBIENT_TRACK_OPTIONS.map((track) => (
                          <option key={track.id} value={track.id}>
                            {track.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className={
                          previewingMusic ? 'hs-btn hs-btn-primary' : 'hs-btn hs-btn-secondary'
                        }
                        aria-pressed={previewingMusic}
                        onClick={handleToggleMusicPreview}
                      >
                        {previewingMusic ? 'Stop Preview' : 'Preview'}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="hs-setting-row hs-settings-divider">
                  <h4 className="hs-settings-subheading">Character Voices &amp; Captions</h4>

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
                      onChange={(event) =>
                        updateCardTheme({ captionsEnabled: event.target.checked })
                      }
                    />
                    <span>Banter Captions</span>
                  </label>
                </div>
              </section>
            </div>
          ) : null}

          {activeTab === 'gameplay' ? (
            <div
              role="tabpanel"
              id="hs-settings-panel-gameplay"
              aria-labelledby="hs-settings-tab-gameplay"
              className="hs-settings-panel"
            >
              <section className="hs-card hs-settings-card" aria-label="Gameplay">
                <div className="hs-settings-card-intro">
                  <h3 className="hs-settings-heading">Gameplay &amp; Pacing</h3>
                  <p className="hs-account-meta">
                    Tune CPU banter, turn speed, and per-game assists for {activeProfile.name}.
                  </p>
                </div>

                <div className="hs-gameplay-groups">
                  <div className="hs-gameplay-section">
                    <h4 className="hs-settings-subheading">Tabletop &amp; CPU Pacing</h4>
                    <div className="hs-theme-group">
                      <label className="hs-field-label" htmlFor="hs-banter-frequency-select">
                        Banter Frequency
                      </label>
                      <select
                        id="hs-banter-frequency-select"
                        className="hs-select-control"
                        value={cardSettings.banterFrequency}
                        onChange={(event) => {
                          const freq = event.target.value as BanterFrequency;
                          updateCardTheme({
                            banterFrequency: freq,
                            cpuBanterEnabled: freq !== 'off',
                          });
                        }}
                      >
                        {BANTER_FREQUENCY_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="hs-settings-select-grid">
                      <div className="hs-theme-group">
                        <label className="hs-field-label" htmlFor="hs-cpu-speed-select">
                          CPU Speed
                        </label>
                        <select
                          id="hs-cpu-speed-select"
                          className="hs-select-control"
                          value={cardSettings.cpuSpeed}
                          onChange={(event) =>
                            updateCardTheme({ cpuSpeed: event.target.value as CpuSpeed })
                          }
                        >
                          <option value="slow">Slow</option>
                          <option value="normal">Normal</option>
                          <option value="fast">Fast</option>
                        </select>
                      </div>

                      <div className="hs-theme-group">
                        <label className="hs-field-label" htmlFor="hs-tap-to-confirm-select">
                          Tap-to-Confirm Card Play
                        </label>
                        <select
                          id="hs-tap-to-confirm-select"
                          className="hs-select-control"
                          value={cardSettings.tapToConfirm}
                          onChange={(event) =>
                            updateCardTheme({
                              tapToConfirm: event.target.value as TapToConfirmMode,
                            })
                          }
                        >
                          <option value="auto">Auto (Mobile / Touch)</option>
                          <option value="on">Always On</option>
                          <option value="off">Always Off</option>
                        </select>
                      </div>
                    </div>

                    <label className="hs-checkbox-label">
                      <input
                        type="checkbox"
                        checked={cardSettings.tieSpeedToBanter}
                        onChange={(event) =>
                          updateCardTheme({ tieSpeedToBanter: event.target.checked })
                        }
                      />
                      <span>Wait for banter before next CPU turn</span>
                    </label>

                    {canUseAdultBanter ? (
                      <label className="hs-checkbox-label">
                        <input
                          type="checkbox"
                          checked={cardSettings.adultBanter}
                          onChange={(event) =>
                            updateCardTheme({ adultBanter: event.target.checked })
                          }
                        />
                        <span>Adult Banter (PG-13)</span>
                      </label>
                    ) : null}
                  </div>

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
                </div>
              </section>
            </div>
          ) : null}

          {activeTab === 'account' ? (
            <div
              role="tabpanel"
              id="hs-settings-panel-account"
              aria-labelledby="hs-settings-tab-account"
              className="hs-settings-panel"
            >
              {isGuest ? (
                <section className="hs-card hs-settings-card" aria-label="Sign in with Google">
                  <div className="hs-settings-card-header">
                    <div>
                      <h3 className="hs-section-title">Playing as Guest (Offline)</h3>
                      <p className="hs-account-meta">
                        Sign in with {providers?.oidcProviderName || 'Google'} to sync saves, join
                        the family leaderboard, and race Head-to-Head.{' '}
                        <a className="hs-legal-link" href="/privacy">
                          Privacy Policy
                        </a>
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

              {!isGuest && remoteUser?.isAdmin === true ? <AdminInviteCard /> : null}

              {!isGuest && remoteUser?.role === 'admin' ? (
                <AdminSettingsSection currentUserId={remoteUser.id} />
              ) : null}

              <section className="hs-card hs-settings-card" aria-label="Data and Diagnostics">
                <details className="hs-settings-accordion">
                  <summary className="hs-diagnostics-summary hs-accordion-summary">
                    <span className="hs-accordion-summary-text">
                      <span className="hs-accordion-summary-title">Data &amp; Diagnostics</span>
                      <span className="hs-accordion-summary-sub">
                        Persistent storage, JSON backup export/import &amp; developer tools
                      </span>
                    </span>
                    <svg
                      className="hs-accordion-chevron"
                      viewBox="0 0 24 24"
                      width="20"
                      height="20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      focusable="false"
                    >
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </summary>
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
                        <Suspense
                          fallback={<p className="hs-diag-output">Loading diagnostics...</p>}
                        >
                          <LazyDiagnosticsPanel />
                        </Suspense>
                      ) : null}
                    </details>

                    <footer className="hs-settings-version-footer" aria-label="Application version">
                      <span>
                        {appTitle} v{appVersion}
                      </span>
                      {engineVersion ? <span>Go Engine v{engineVersion}</span> : null}
                      <a className="hs-legal-link" href="/privacy">
                        Privacy Policy
                      </a>
                    </footer>
                  </div>
                </details>
              </section>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
