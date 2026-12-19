import {
  APP_DISPLAY_NAME,
  createDefaultProfileSettings,
  formatRoomCodeDisplay,
  haveSyncedProfilePreferencesChanged,
  normalizeRoomCode,
  type AvatarId,
  type FamilyWordChallengeService,
  type GamePlayerSummary,
  type HeadToHeadMatchService,
  type LeaderboardOpenTarget,
  type Profile,
  type ProfileAccentId,
  type ProfileSettings,
  type RoomDifficulty,
  type RoomSnapshot,
  type SaveEnvelope,
  type SaveSlotSummary,
  type SaveSyncConflict,
  type SyncStatusState,
} from '@hearthside/game-core';
import { applyThemeToDocument, type ThemeMode } from '@hearthside/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createRoom,
  getAuthProviders,
  getFamilyChallenge,
  getMe,
  getRoom,
  hasSessionHint,
  isNavigatorOnline,
  listHouseholdProfiles,
  submitFamilyChallengeGuess,
  updateHouseholdProfile,
} from './api/client';
import type { AuthProvidersInfo, AuthSessionPayload, RemoteHouseholdProfile } from './api/types';
import { attachAudioUnlockListeners, audioService } from './audio/audioService';
import type { AccountBackendState } from './components/AccountHouseholdSection';
import { FamilyView } from './components/FamilyView';
import { GameHost } from './components/GameHost';
import { H2HLobbyView } from './components/H2HLobbyView';
import { LeaderboardsView } from './components/LeaderboardsView';
import { PlayView, type RecentSaveCardInfo, type SavedSlotsByGame } from './components/PlayView';
import { PwaUpdateBanner } from './components/PwaUpdateBanner';
import { SettingsView } from './components/SettingsView';
import { ShellHeader } from './components/ShellHeader';
import { ShellNav, type ShellDestination } from './components/ShellNav';
import { SyncConflictModal } from './components/SyncConflictModal';
import { WelcomeView } from './components/WelcomeView';
import { shellGameRegistry } from './games/shellRegistry';
import {
  DEFAULT_PROFILE_ID,
  DEFAULT_PROFILE_NAME,
  addRemoteProfileToDevice,
  countServerBankPuzzles,
  createGameStorageService,
  createProfile,
  deleteProfile,
  ensureInitialized,
  getProfileSettings,
  isDeviceLocalSlot,
  linkLocalProfileToHousehold,
  listSavesForProfileGame,
  listSyncConflicts,
  loadInitialStorageState,
  requestStoragePersistence,
  saveProfileSettings,
  setStoredActiveProfileId,
  syncRemoteProfilesToLocal,
  unlinkLocalProfile,
  updateProfile,
} from './storage/hearthsideDb';
import { loadInitialThemePreference, saveThemePreference } from './storage/themeStorage';
import { RoomClient, type RoomClientState } from './rooms/roomClient';
import { prefetchDailyAndBank } from './sync/puzzleSync';
import { SyncManager } from './sync/syncManager';

interface ActiveGameLaunch {
  readonly gameId: string;
  readonly modeId?: string;
}

const FALLBACK_PROFILE: Profile = {
  id: DEFAULT_PROFILE_ID,
  name: DEFAULT_PROFILE_NAME,
  avatarId: 'fox',
  accentColor: 'terracotta',
  createdAt: '2026-11-27T00:00:00.000Z',
};

const ACTIVE_H2H_ROOM_STORAGE_KEY = 'hearthside:active-h2h-room';
const ACTIVE_H2H_ROOM_MAX_AGE_MS = 30 * 60 * 1000;

function saveActiveH2HRoom(code: string, remoteProfileId: string): void {
  try {
    window.sessionStorage.setItem(
      ACTIVE_H2H_ROOM_STORAGE_KEY,
      JSON.stringify({ code, remoteProfileId, savedAt: Date.now() }),
    );
  } catch {
    // Ignore storage quota/privacy mode errors.
  }
}

function readActiveH2HRoom(): { code: string; remoteProfileId: string } | null {
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_H2H_ROOM_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as {
      code?: unknown;
      remoteProfileId?: unknown;
      savedAt?: unknown;
    };
    if (
      typeof parsed.code !== 'string' ||
      typeof parsed.remoteProfileId !== 'string' ||
      typeof parsed.savedAt !== 'number' ||
      Date.now() - parsed.savedAt > ACTIVE_H2H_ROOM_MAX_AGE_MS
    ) {
      window.sessionStorage.removeItem(ACTIVE_H2H_ROOM_STORAGE_KEY);
      return null;
    }
    return { code: parsed.code, remoteProfileId: parsed.remoteProfileId };
  } catch {
    return null;
  }
}

function clearActiveH2HRoom(): void {
  try {
    window.sessionStorage.removeItem(ACTIVE_H2H_ROOM_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

function createInitialFallbackSettings(): ProfileSettings {
  const initialTheme = loadInitialThemePreference();
  return {
    ...createDefaultProfileSettings(initialTheme.mode),
    theme: initialTheme.theme,
  };
}

function syncAudioFromSettings(settings: ProfileSettings) {
  audioService.setSfxEnabled(settings.sfxEnabled);
  audioService.setSfxVolume(settings.sfxVolume);
  audioService.playMusicTrack(settings.theme);
  audioService.setMusicVolume(settings.musicVolume);
  audioService.setMusicEnabled(settings.musicEnabled);
}

function areRemoteProfilesEqual(
  a: readonly RemoteHouseholdProfile[],
  b: readonly RemoteHouseholdProfile[],
): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (
      !left ||
      !right ||
      left.id !== right.id ||
      left.householdId !== right.householdId ||
      left.userId !== right.userId ||
      left.name !== right.name ||
      left.avatarId !== right.avatarId ||
      left.accentColor !== right.accentColor ||
      left.isChild !== right.isChild ||
      left.friendsVisible !== right.friendsVisible ||
      left.createdAt !== right.createdAt
    ) {
      return false;
    }
  }
  return true;
}

export function App() {
  const [storageReady, setStorageReady] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [profiles, setProfiles] = useState<readonly Profile[]>([FALLBACK_PROFILE]);
  const [activeProfile, setActiveProfile] = useState<Profile>(FALLBACK_PROFILE);
  const [settings, setSettings] = useState<ProfileSettings>(createInitialFallbackSettings);
  const [activeTab, setActiveTab] = useState<ShellDestination>('play');
  const [activeLaunch, setActiveLaunch] = useState<ActiveGameLaunch | null>(null);
  const [savedSlotsByGame, setSavedSlotsByGame] = useState<SavedSlotsByGame>({});
  const [recentSaves, setRecentSaves] = useState<readonly RecentSaveCardInfo[]>([]);
  const [playerSummaryByGame, setPlayerSummaryByGame] = useState<
    Readonly<Record<string, GamePlayerSummary>>
  >({});
  const [todayDateYYYYMMDD] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const [leaderboardTarget, setLeaderboardTarget] = useState<LeaderboardOpenTarget>(() => ({
    kind: 'daily',
    gameId: 'sudoku',
    date: todayDateYYYYMMDD,
    difficulty: 'easy',
  }));
  const [leaderboardRefreshVersion, setLeaderboardRefreshVersion] = useState(0);
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(null);
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(null);
  const [pendingRoomError, setPendingRoomError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() => isNavigatorOnline());
  const [roomClientState, setRoomClientState] = useState<RoomClientState | null>(null);
  const roomClientRef = useRef<RoomClient | null>(null);
  const [session, setSession] = useState<AuthSessionPayload | null>(null);
  const [providers, setProviders] = useState<AuthProvidersInfo | null>(null);
  const [backendState, setBackendState] = useState<AccountBackendState>('loading');
  const [cachedBankCount, setCachedBankCount] = useState(0);
  const [syncState, setSyncState] = useState<SyncStatusState>({
    status: 'idle',
    pendingCount: 0,
    conflicts: [],
  });
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [conflictTargetSlot, setConflictTargetSlot] = useState<{
    readonly gameId: string;
    readonly slot: string;
  } | null>(null);
  const [pendingLaunchAfterConflict, setPendingLaunchAfterConflict] =
    useState<ActiveGameLaunch | null>(null);
  const [pendingCloudUpdate, setPendingCloudUpdate] = useState<{
    readonly gameId: string;
    readonly slot: string;
    readonly deleted?: boolean;
  } | null>(null);
  const [gameReloadNonce, setGameReloadNonce] = useState(0);
  const initPromiseRef = useRef<Promise<void> | null>(null);
  const conflictButtonRef = useRef<HTMLButtonElement>(null);
  const activeProfileIdRef = useRef<string>(activeProfile.id);
  activeProfileIdRef.current = activeProfile.id;
  const needsOnboardingRef = useRef(false);
  needsOnboardingRef.current = needsOnboarding;
  const activeLaunchRef = useRef<ActiveGameLaunch | null>(null);
  activeLaunchRef.current = activeLaunch;
  const sessionRef = useRef<AuthSessionPayload | null>(null);
  sessionRef.current = session;
  const providersRef = useRef<AuthProvidersInfo | null>(null);
  providersRef.current = providers;
  const backendStateRef = useRef<AccountBackendState>('loading');
  backendStateRef.current = backendState;

  const games = shellGameRegistry.listMetadata();
  const activeGameName =
    activeLaunch !== null
      ? (shellGameRegistry.get(activeLaunch.gameId)?.metadata.name ?? null)
      : roomClientState?.room && roomClientState.room.state !== 'lobby'
        ? (shellGameRegistry.get('sudoku')?.metadata.name ?? 'Sudoku')
        : null;

  const refreshProfileProgress = useCallback(
    async (profileId: string) => {
      const entries = shellGameRegistry.listMetadata();
      const slotMapByGame: Record<string, Record<string, SaveSlotSummary>> = {};
      const summaryMap: Record<string, GamePlayerSummary> = {};
      const activeCandidates: Array<{
        readonly envelope: SaveEnvelope;
        readonly gameName: string;
        readonly modeLabel: string;
      }> = [];

      await Promise.all(
        entries.map(async (game) => {
          const pluginEntry = shellGameRegistry.get(game.id);
          const gameSlotMap: Record<string, SaveSlotSummary> = {};
          let rawStats: unknown = null;

          try {
            const [saves, statsRecord] = await Promise.all([
              listSavesForProfileGame(profileId, game.id),
              createGameStorageService(profileId, game.id).loadStats(),
            ]);
            rawStats = statsRecord?.stats ?? null;

            for (const save of saves) {
              if (isDeviceLocalSlot(save.slot) || save.deleted === true) {
                continue;
              }
              const summary = save.summary ?? {};
              gameSlotMap[save.slot] = summary;

              if (summary.completed !== true) {
                activeCandidates.push({
                  envelope: save,
                  gameName: game.name,
                  modeLabel:
                    summary.label ?? pluginEntry?.formatSlotLabel?.(save.slot) ?? save.slot,
                });
              }
            }
          } catch {
            // Ignore unavailable IndexedDB reads in restricted environments.
          }

          if (Object.keys(gameSlotMap).length > 0) {
            slotMapByGame[game.id] = gameSlotMap;
          }
          if (pluginEntry?.summarizePlayerProgress) {
            summaryMap[game.id] = pluginEntry.summarizePlayerProgress(
              rawStats,
              gameSlotMap,
              todayDateYYYYMMDD,
            );
          }
        }),
      );

      setSavedSlotsByGame(slotMapByGame);
      setPlayerSummaryByGame(summaryMap);

      activeCandidates.sort((a, b) => {
        const aTime = Date.parse(a.envelope.updatedAt);
        const bTime = Date.parse(b.envelope.updatedAt);
        return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
      });

      setRecentSaves(
        activeCandidates.map((picked) => {
          const summary = picked.envelope.summary;
          const gameSummary = summaryMap[picked.envelope.gameId];
          return {
            gameId: picked.envelope.gameId,
            gameName: picked.gameName,
            slot: picked.envelope.slot,
            modeLabel: picked.modeLabel,
            elapsedMs: summary?.elapsedMs ?? 0,
            filledCells: summary?.filledCells,
            totalCells: gameSummary?.totalCells,
            progressLabel: summary?.progressLabel,
            updatedAt: picked.envelope.updatedAt,
          };
        }),
      );
    },
    [todayDateYYYYMMDD],
  );

  const applyUpdatedLocalProfiles = useCallback((updatedLocal: readonly Profile[]) => {
    if (updatedLocal.length === 0) {
      return;
    }
    const updatedById = new Map(updatedLocal.map((p) => [p.id, p]));
    setProfiles((prev) => prev.map((p) => updatedById.get(p.id) ?? p));
    const activeUpdated = updatedById.get(activeProfileIdRef.current);
    if (activeUpdated) {
      setActiveProfile(activeUpdated);
    }
  }, []);

  const reconcileRemoteProfiles = useCallback(
    async (remoteProfiles: readonly RemoteHouseholdProfile[]) => {
      if (remoteProfiles.length === 0) {
        return;
      }
      const updatedLocal = await syncRemoteProfilesToLocal(remoteProfiles);
      applyUpdatedLocalProfiles(updatedLocal);
    },
    [applyUpdatedLocalProfiles],
  );

  const syncManagerRef = useRef<SyncManager | null>(null);
  if (syncManagerRef.current === null) {
    syncManagerRef.current = new SyncManager({
      onRemoteSettingsApplied: (profileId, nextSettings) => {
        if (activeProfileIdRef.current === profileId) {
          setSettings(nextSettings);
          const themePref = { theme: nextSettings.theme, mode: nextSettings.mode };
          applyThemeToDocument(themePref);
          void saveThemePreference(themePref);
          syncAudioFromSettings(nextSettings);
        }
      },
      onRemoteSavesApplied: (profileId, gameId, slots, meta) => {
        if (activeProfileIdRef.current === profileId) {
          void refreshProfileProgress(profileId);
          const currentLaunch = activeLaunchRef.current;
          if (currentLaunch && currentLaunch.gameId === gameId) {
            const activeSlot =
              shellGameRegistry.get(gameId)?.resolveSlot?.(currentLaunch.modeId) ??
              currentLaunch.modeId ??
              'easy';
            if (!slots || slots.includes(activeSlot)) {
              const isDeleted = Boolean(meta?.deletedSlots?.includes(activeSlot));
              setPendingCloudUpdate({ gameId, slot: activeSlot, deleted: isDeleted });
            }
          }
        }
      },
      onRemoteRecordsApplied: (profileId) => {
        if (activeProfileIdRef.current === profileId) {
          void refreshProfileProgress(profileId);
        }
      },
      onRemoteProfilesSynced: (remoteProfiles, updatedLocalProfiles) => {
        if (
          sessionRef.current &&
          !areRemoteProfilesEqual(sessionRef.current.profiles, remoteProfiles)
        ) {
          sessionRef.current = { ...sessionRef.current, profiles: remoteProfiles };
          setSession((prev) => (prev ? { ...prev, profiles: remoteProfiles } : prev));
        }
        applyUpdatedLocalProfiles(updatedLocalProfiles);
      },
      onLeaderboardSubmitted: () => {
        setLeaderboardRefreshVersion((v) => v + 1);
      },
      onUnauthorized: () => {
        setSession(null);
        if (roomClientRef.current) {
          roomClientRef.current.dispose();
          roomClientRef.current = null;
          setRoomClientState(null);
        }
      },
    });
  }
  const syncManager = syncManagerRef.current;

  useEffect(() => syncManager.subscribe(setSyncState), [syncManager]);

  useEffect(() => {
    return syncManager.attachWindowListeners();
  }, [syncManager]);

  useEffect(() => {
    syncManager.setSessionActive(session !== null);
  }, [syncManager, session]);

  useEffect(() => {
    syncManager.setActiveProfileId(activeProfile.id);
  }, [syncManager, activeProfile.id]);

  const applyActiveProfileState = useCallback(
    (nextProfile: Profile, nextSettings: ProfileSettings) => {
      activeProfileIdRef.current = nextProfile.id;
      setActiveProfile(nextProfile);
      setSettings(nextSettings);
      setStoredActiveProfileId(nextProfile.id);
      const themePref = { theme: nextSettings.theme, mode: nextSettings.mode };
      applyThemeToDocument(themePref);
      void saveThemePreference(themePref);
      syncAudioFromSettings(nextSettings);
      void refreshProfileProgress(nextProfile.id);
    },
    [refreshProfileProgress],
  );

  const completeOnboardingWithRemoteSession = useCallback(
    async (nextSession: AuthSessionPayload, preferredMode: ThemeMode): Promise<string | null> => {
      const ownRemote =
        nextSession.profiles.find((p) => p.userId === nextSession.user.id) ??
        nextSession.profiles[0];
      if (!ownRemote) {
        return null;
      }
      const added = await addRemoteProfileToDevice(
        {
          id: ownRemote.id,
          householdId: ownRemote.householdId,
          name: ownRemote.name,
          avatarId: ownRemote.avatarId,
          accentColor: ownRemote.accentColor,
          isChild: ownRemote.isChild,
          friendsVisible: ownRemote.friendsVisible,
        },
        preferredMode,
      );
      setProfiles((prev) => {
        const hadOnlyFallback =
          needsOnboardingRef.current || (prev.length === 1 && prev[0]?.id === FALLBACK_PROFILE.id);
        if (hadOnlyFallback) {
          return [added.profile];
        }
        return added.created ? [...prev, added.profile] : prev;
      });
      needsOnboardingRef.current = false;
      setNeedsOnboarding(false);
      setStorageReady(true);
      applyActiveProfileState(added.profile, added.settings);
      syncManager.setActiveProfileId(added.profile.id);
      setActiveTab('play');
      return added.profile.id;
    },
    [applyActiveProfileState, syncManager],
  );

  const refreshCachedCounts = useCallback(async () => {
    try {
      const counts = await countServerBankPuzzles();
      setCachedBankCount(counts.total);
    } catch {
      // Ignore IndexedDB errors when unavailable.
    }
  }, []);

  const refreshAccountStatus = useCallback(
    async (options?: {
      readonly profileIdOverride?: string;
      readonly includePrefetch?: boolean;
      readonly forceProviders?: boolean;
    }) => {
      void refreshCachedCounts();
      if (!isNavigatorOnline()) {
        setBackendState('offline');
        return;
      }

      if (providersRef.current === null || options?.forceProviders) {
        setBackendState((prev) => (prev === 'ready' ? 'ready' : 'loading'));
        const provRes = await getAuthProviders();
        if (provRes.status === 'offline') {
          setBackendState('offline');
          return;
        }
        if (provRes.status === 'unavailable') {
          providersRef.current = null;
          sessionRef.current = null;
          setProviders(null);
          setSession(null);
          setBackendState('unavailable');
          return;
        }
        if (provRes.status !== 'ok') {
          // Preserve existing providers/session across transient errors (e.g. HTTP 429/5xx).
          return;
        }
        providersRef.current = provRes.data;
        setProviders(provRes.data);
      }
      setBackendState('ready');

      if (!hasSessionHint()) {
        sessionRef.current = null;
        setSession(null);
        return;
      }

      const meRes = await getMe();
      if (meRes.status === 'ok') {
        sessionRef.current = meRes.data;
        setSession(meRes.data);
        let targetId = options?.profileIdOverride ?? activeProfileIdRef.current;
        if (needsOnboardingRef.current) {
          const onboardedId = await completeOnboardingWithRemoteSession(
            meRes.data,
            loadInitialThemePreference().mode,
          );
          if (onboardedId) {
            targetId = onboardedId;
          }
        } else {
          await reconcileRemoteProfiles(meRes.data.profiles);
        }
        syncManager.setSessionActive(true);
        void syncManager.syncNow(targetId);
        if (options?.includePrefetch) {
          await prefetchDailyAndBank(targetId);
          await refreshCachedCounts();
        }
      } else if (meRes.status === 'unauthorized' || meRes.status === 'unavailable') {
        sessionRef.current = null;
        setSession(null);
      }
    },
    [
      completeOnboardingWithRemoteSession,
      reconcileRemoteProfiles,
      refreshCachedCounts,
      syncManager,
    ],
  );

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const url = new URL(window.location.href);
    let urlChanged = false;
    const invite = url.searchParams.get('invite')?.trim();
    if (invite) {
      url.searchParams.delete('invite');
      urlChanged = true;
      setPendingInviteToken(invite);
      setActiveTab('settings');
    }
    const roomParam = url.searchParams.get('room');
    if (roomParam !== null) {
      url.searchParams.delete('room');
      urlChanged = true;
      const normalized = normalizeRoomCode(roomParam);
      if (normalized) {
        setPendingRoomCode(normalized);
        setPendingRoomError(null);
      } else {
        setPendingRoomError('The room invite link had an invalid 6-character code.');
      }
    }
    if (urlChanged) {
      const cleaned = `${url.pathname}${url.searchParams.toString() ? `?${url.searchParams.toString()}` : ''}${url.hash}`;
      window.history.replaceState({}, '', cleaned);
    }
  }, []);

  useEffect(() => {
    return () => {
      roomClientRef.current?.dispose();
      roomClientRef.current = null;
    };
  }, []);

  useEffect(() => {
    applyThemeToDocument({ theme: settings.theme, mode: settings.mode });
    syncAudioFromSettings(settings);
  }, [settings]);

  useEffect(() => {
    const detachAudio = attachAudioUnlockListeners(audioService);
    void requestStoragePersistence().catch(() => {});

    let active = true;
    const initPromise = loadInitialStorageState()
      .then((init) => {
        if (!active) {
          return;
        }
        if (init === null) {
          needsOnboardingRef.current = true;
          setNeedsOnboarding(true);
          setStorageReady(true);
          if (isNavigatorOnline()) {
            void refreshAccountStatus({ includePrefetch: hasSessionHint() });
          } else {
            setBackendState('offline');
            void refreshCachedCounts();
          }
          return;
        }

        needsOnboardingRef.current = false;
        setNeedsOnboarding(false);
        setProfiles(init.profiles);
        applyActiveProfileState(init.activeProfile, init.settings);
        setStorageReady(true);
        if (hasSessionHint() && isNavigatorOnline()) {
          void refreshAccountStatus({
            profileIdOverride: init.activeProfile.id,
            includePrefetch: true,
          });
        } else {
          void refreshCachedCounts();
        }
      })
      .catch(() => {
        if (!active) {
          return;
        }
        setStorageReady(true);
      });
    initPromiseRef.current = initPromise;

    return () => {
      active = false;
      detachAudio();
    };
  }, [applyActiveProfileState, refreshAccountStatus, refreshCachedCounts]);

  useEffect(() => {
    if (activeTab === 'settings' || activeTab === 'family') {
      const needsRefresh =
        backendStateRef.current !== 'ready' ||
        providersRef.current === null ||
        (!sessionRef.current && Boolean(providersRef.current?.bootstrapRequired)) ||
        (hasSessionHint() && sessionRef.current === null);
      if (needsRefresh) {
        void refreshAccountStatus({ forceProviders: true });
      } else if (activeTab === 'family' && sessionRef.current !== null && isNavigatorOnline()) {
        let active = true;
        void listHouseholdProfiles().then(async (res) => {
          if (!active) {
            return;
          }
          if (res.status === 'ok') {
            if (
              sessionRef.current &&
              !areRemoteProfilesEqual(sessionRef.current.profiles, res.data)
            ) {
              sessionRef.current = { ...sessionRef.current, profiles: res.data };
              setSession((prev) => (prev ? { ...prev, profiles: res.data } : prev));
            }
            await reconcileRemoteProfiles(res.data);
          } else if (res.status === 'unauthorized') {
            sessionRef.current = null;
            setSession(null);
          }
        });
        return () => {
          active = false;
        };
      }
    }
    return undefined;
  }, [activeTab, refreshAccountStatus, reconcileRemoteProfiles]);

  async function waitForInit(): Promise<void> {
    if (initPromiseRef.current) {
      await initPromiseRef.current;
    }
  }

  async function handleSelectProfile(profileId: string) {
    await waitForInit();
    const target = profiles.find((p) => p.id === profileId);
    if (!target) {
      return;
    }
    if (target.id !== activeProfileIdRef.current && roomClientRef.current) {
      roomClientRef.current.leave();
      roomClientRef.current.dispose();
      roomClientRef.current = null;
      setRoomClientState(null);
    }
    audioService.playSfx('tap');
    const nextSettings = await getProfileSettings(target.id);
    applyActiveProfileState(target, nextSettings);
    void syncManager.syncNow(target.id);
  }

  async function handleOnboardingCreateLocal(input: {
    readonly name: string;
    readonly avatarId: AvatarId;
    readonly accentColor: ProfileAccentId;
  }) {
    await waitForInit();
    const initialSettings: ProfileSettings = {
      ...createDefaultProfileSettings(settings.mode),
      theme: settings.theme,
    };
    const created = await createProfile({
      id: DEFAULT_PROFILE_ID,
      name: input.name,
      avatarId: input.avatarId,
      accentColor: input.accentColor,
      settings: initialSettings,
    });
    needsOnboardingRef.current = false;
    setNeedsOnboarding(false);
    setStorageReady(true);
    setProfiles([created]);
    applyActiveProfileState(created, initialSettings);
    setActiveTab('play');
    audioService.playSfx('place');
  }

  async function handleCreateProfile(input: {
    readonly name: string;
    readonly avatarId: AvatarId;
    readonly accentColor: ProfileAccentId;
  }) {
    await waitForInit();
    const initialSettings = createDefaultProfileSettings(settings.mode);
    const created = await createProfile({
      name: input.name,
      avatarId: input.avatarId,
      accentColor: input.accentColor,
      settings: initialSettings,
    });
    setProfiles((prev) => [...prev, created]);
    applyActiveProfileState(created, initialSettings);
    audioService.playSfx('place');
  }

  async function handleUpdateProfile(
    profileId: string,
    updates: {
      readonly name: string;
      readonly avatarId: AvatarId;
      readonly accentColor: ProfileAccentId;
    },
  ) {
    await waitForInit();
    const updated = await updateProfile(profileId, updates);
    setProfiles((prev) => prev.map((p) => (p.id === profileId ? updated : p)));
    if (activeProfileIdRef.current === profileId) {
      setActiveProfile(updated);
    }

    if (sessionRef.current && updated.remoteProfileId && isNavigatorOnline()) {
      const res = await updateHouseholdProfile(updated.remoteProfileId, updates);
      if (res.status === 'ok') {
        if (sessionRef.current) {
          sessionRef.current = {
            ...sessionRef.current,
            profiles: sessionRef.current.profiles.map((rp) =>
              rp.id === res.data.id ? res.data : rp,
            ),
          };
        }
        setSession((prev) =>
          prev
            ? {
                ...prev,
                profiles: prev.profiles.map((rp) => (rp.id === res.data.id ? res.data : rp)),
              }
            : prev,
        );
      }
    }
  }

  async function handleRemoteProfileUpdated(remote: RemoteHouseholdProfile) {
    await waitForInit();
    if (sessionRef.current) {
      sessionRef.current = {
        ...sessionRef.current,
        profiles: sessionRef.current.profiles.map((rp) => (rp.id === remote.id ? remote : rp)),
      };
    }
    setSession((prev) =>
      prev
        ? {
            ...prev,
            profiles: prev.profiles.map((rp) => (rp.id === remote.id ? remote : rp)),
          }
        : prev,
    );
    await reconcileRemoteProfiles([remote]);
  }

  async function handleDeleteProfile(profileId: string) {
    await waitForInit();
    await deleteProfile(profileId);
    const remaining = profiles.filter((p) => p.id !== profileId);
    setProfiles(remaining);
    if (activeProfile.id === profileId) {
      const next = remaining[0];
      if (next) {
        const nextSettings = await getProfileSettings(next.id);
        applyActiveProfileState(next, nextSettings);
      }
    }
  }

  function handleUpdateSettings(next: ProfileSettings) {
    const prev = settings;
    const syncedChanged = haveSyncedProfilePreferencesChanged(prev, next);
    setSettings(next);
    const themePref = { theme: next.theme, mode: next.mode };
    applyThemeToDocument(themePref);
    void saveThemePreference(themePref);
    syncAudioFromSettings(next);
    void saveProfileSettings(activeProfile.id, next).then(() => {
      if (syncedChanged) {
        syncManager.notifyPreferencesChanged(activeProfile.id);
      }
    });
  }

  async function handleDataImported() {
    const init = await ensureInitialized();
    needsOnboardingRef.current = false;
    setNeedsOnboarding(false);
    setStorageReady(true);
    setProfiles(init.profiles);
    applyActiveProfileState(init.activeProfile, init.settings);
    setActiveLaunch(null);
    setActiveTab('play');
  }

  async function handleSessionChanged(next: AuthSessionPayload | null) {
    sessionRef.current = next;
    setSession(next);
    if (next) {
      let targetProfileId = activeProfileIdRef.current;
      if (needsOnboardingRef.current) {
        const onboardedId = await completeOnboardingWithRemoteSession(next, settings.mode);
        if (onboardedId) {
          targetProfileId = onboardedId;
        }
      } else {
        await reconcileRemoteProfiles(next.profiles);
      }
      syncManager.setSessionActive(true);
      await syncManager.syncNow(targetProfileId);
      await prefetchDailyAndBank(targetProfileId);
      await refreshCachedCounts();
      if (providersRef.current === null) {
        const provRes = await getAuthProviders();
        if (provRes.status === 'ok') {
          providersRef.current = provRes.data;
          setProviders(provRes.data);
        }
      }
      setBackendState('ready');
    } else {
      await refreshAccountStatus({ forceProviders: true });
    }
  }

  async function handleLinkLocalProfile(localProfileId: string, remote: RemoteHouseholdProfile) {
    await waitForInit();
    const updated = await linkLocalProfileToHousehold(localProfileId, {
      id: remote.id,
      householdId: remote.householdId,
      name: remote.name,
      avatarId: remote.avatarId,
      accentColor: remote.accentColor,
      isChild: remote.isChild,
      friendsVisible: remote.friendsVisible,
    });
    setProfiles((prev) => prev.map((p) => (p.id === localProfileId ? updated : p)));
    if (activeProfileIdRef.current === localProfileId) {
      setActiveProfile(updated);
      syncManager.setActiveProfileId(updated.id);
    }
    await syncManager.syncNow(localProfileId);
  }

  async function handleUnlinkLocalProfile(localProfileId: string) {
    await waitForInit();
    const updated = await unlinkLocalProfile(localProfileId);
    setProfiles((prev) => prev.map((p) => (p.id === localProfileId ? updated : p)));
    if (activeProfileIdRef.current === localProfileId) {
      setActiveProfile(updated);
    }
  }

  async function handleAddRemoteProfileToDevice(remote: RemoteHouseholdProfile) {
    await waitForInit();
    const added = await addRemoteProfileToDevice(
      {
        id: remote.id,
        householdId: remote.householdId,
        name: remote.name,
        avatarId: remote.avatarId,
        accentColor: remote.accentColor,
        isChild: remote.isChild,
        friendsVisible: remote.friendsVisible,
      },
      settings.mode,
    );
    if (added.created) {
      setProfiles((prev) => [...prev, added.profile]);
    } else {
      setProfiles((prev) => prev.map((p) => (p.id === added.profile.id ? added.profile : p)));
    }
    applyActiveProfileState(added.profile, added.settings);
    syncManager.setActiveProfileId(added.profile.id);
    await syncManager.syncNow(added.profile.id);
  }

  async function handleSyncNow() {
    await syncManager.syncNow(activeProfile.id);
    await prefetchDailyAndBank(activeProfile.id);
    await refreshCachedCounts();
  }

  const startRoomClient = useCallback(
    (code: string, remoteProfileId: string, initialRoom?: RoomSnapshot) => {
      saveActiveH2HRoom(code, remoteProfileId);
      roomClientRef.current?.dispose();
      const client = new RoomClient({
        code,
        profileId: remoteProfileId,
        ...(initialRoom ? { initialRoom } : {}),
      });
      roomClientRef.current = client;
      client.subscribe((nextState) => {
        if (roomClientRef.current === client) {
          if (nextState.terminalError) {
            clearActiveH2HRoom();
          }
          setRoomClientState(nextState);
        }
      });
      client.connect();
    },
    [],
  );

  const handleLeaveRoom = useCallback(() => {
    clearActiveH2HRoom();
    const client = roomClientRef.current;
    roomClientRef.current = null;
    if (client) {
      client.leave();
      client.dispose();
    }
    setRoomClientState(null);
    setActiveTab('play');
  }, []);

  const handleCreateRoom = useCallback(
    async (options: {
      readonly gameId?:
        'sudoku' | 'wordtiles' | 'wordsearch' | 'lettergrid' | 'nonograms' | 'clearings' | 'crowns';
      readonly difficulty: RoomDifficulty;
      readonly hintsAllowed: boolean;
      readonly wordtilesMode?: '4-letter' | '5-letter' | '6-letter' | 'quordle';
      readonly hardMode?: boolean;
      readonly wordsearchTheme?: string;
    }): Promise<string | null> => {
      const remoteProfileId = activeProfile.remoteProfileId;
      if (!sessionRef.current || !remoteProfileId) {
        return 'Sign in and link a household profile before hosting a race.';
      }
      if (!isNavigatorOnline()) {
        return 'You appear offline. Reconnect to host a Head-to-Head race.';
      }
      const res = await createRoom({
        profileId: remoteProfileId,
        gameId: options.gameId ?? 'sudoku',
        difficulty: options.difficulty,
        hintsAllowed: options.hintsAllowed,
        ...(options.wordtilesMode ? { wordtilesMode: options.wordtilesMode } : {}),
        ...(options.hardMode !== undefined ? { hardMode: options.hardMode } : {}),
        ...(options.gameId === 'wordsearch' && options.wordsearchTheme
          ? { wordsearchTheme: options.wordsearchTheme }
          : {}),
      });
      if (res.status === 'unauthorized') {
        return 'Session expired. Please sign in again.';
      }
      if (res.status === 'offline' || res.status === 'unavailable') {
        return 'Unable to reach the Hearthside server right now.';
      }
      if (res.status === 'error') {
        return res.message;
      }
      setActiveLaunch(null);
      setPendingCloudUpdate(null);
      setPendingRoomError(null);
      startRoomClient(res.data.code, remoteProfileId, res.data);
      return null;
    },
    [activeProfile.remoteProfileId, startRoomClient],
  );

  const handleJoinRoom = useCallback(
    async (rawCode: string): Promise<string | null> => {
      const code = normalizeRoomCode(rawCode);
      if (!code) {
        return 'Enter a valid 6-character room code (for example K7M-4P2).';
      }
      const remoteProfileId = activeProfile.remoteProfileId;
      if (!sessionRef.current || !remoteProfileId) {
        return 'Sign in and link a household profile before joining a race.';
      }
      if (!isNavigatorOnline()) {
        return 'You appear offline. Reconnect to join a Head-to-Head race.';
      }
      const summaryRes = await getRoom(code, remoteProfileId);
      if (summaryRes.status === 'unauthorized') {
        return 'Session expired. Please sign in again.';
      }
      if (summaryRes.status === 'offline' || summaryRes.status === 'unavailable') {
        return 'Unable to reach the Hearthside server right now.';
      }
      if (summaryRes.status === 'error') {
        if (summaryRes.httpStatus === 404) {
          return 'No active race room matches that code.';
        }
        return summaryRes.message;
      }
      if (!summaryRes.data.joinable) {
        return summaryRes.data.state === 'lobby'
          ? 'This room already has 4 players.'
          : 'This race has already started.';
      }
      setActiveLaunch(null);
      setPendingCloudUpdate(null);
      setPendingRoomError(null);
      startRoomClient(summaryRes.data.code, remoteProfileId);
      return null;
    },
    [activeProfile.remoteProfileId, startRoomClient],
  );

  // Auto-handle pending /?room=<CODE> deep link once signed in, linked, and online.
  useEffect(() => {
    if (!pendingRoomCode || !storageReady || needsOnboarding || !isOnline) {
      return;
    }
    if (!session) {
      if (backendState === 'ready' && !hasSessionHint()) {
        setActiveTab('settings');
      }
      return;
    }
    if (!activeProfile.remoteProfileId) {
      setActiveTab('family');
      return;
    }
    const targetCode = pendingRoomCode;
    setPendingRoomCode(null);
    void handleJoinRoom(targetCode).then((errMsg) => {
      if (errMsg) {
        setPendingRoomError(errMsg);
        setActiveTab('play');
      }
    });
  }, [
    pendingRoomCode,
    storageReady,
    needsOnboarding,
    isOnline,
    session,
    backendState,
    activeProfile.remoteProfileId,
    handleJoinRoom,
  ]);

  // Auto-rejoin active H2H room after a page refresh if the seat is still valid.
  const attemptedAutoRejoinRef = useRef(false);
  useEffect(() => {
    if (
      attemptedAutoRejoinRef.current ||
      !storageReady ||
      needsOnboarding ||
      !isOnline ||
      !session ||
      !activeProfile.remoteProfileId ||
      pendingRoomCode ||
      roomClientState
    ) {
      return;
    }
    attemptedAutoRejoinRef.current = true;
    const stored = readActiveH2HRoom();
    if (!stored || stored.remoteProfileId !== activeProfile.remoteProfileId) {
      return;
    }
    const remoteProfileId = activeProfile.remoteProfileId;
    void getRoom(stored.code, remoteProfileId).then((res) => {
      if (res.status === 'ok' && res.data.joinable) {
        startRoomClient(res.data.code, remoteProfileId);
      } else if (res.status === 'error') {
        clearActiveH2HRoom();
      }
    });
  }, [
    storageReady,
    needsOnboarding,
    isOnline,
    session,
    activeProfile.remoteProfileId,
    pendingRoomCode,
    roomClientState,
    startRoomClient,
  ]);

  const activeHeadToHeadService = useMemo<HeadToHeadMatchService | undefined>(() => {
    if (!roomClientState?.room || roomClientState.room.state === 'lobby') {
      return undefined;
    }
    const client = roomClientRef.current;
    if (!client) {
      return undefined;
    }
    return {
      roomCode: roomClientState.roomCode,
      localRemoteProfileId: roomClientState.profileId,
      room: roomClientState.room,
      connectionStatus: roomClientState.connectionStatus,
      lastError: roomClientState.lastError,
      reportProgress: (filledCount) => client.sendProgress(filledCount),
      submitSolution: (solutionGrid) => client.submitSolution(solutionGrid),
      submitGuess: (word) => client.submitGuess(word),
      submitFoundSelections: (selections) => client.submitFoundSelections(selections),
      submitNonogramsGrid: (grid) => client.submitNonogramsGrid(grid),
      submitCrownsGrid: (crowns) => client.submitCrownsGrid(crowns),
      revealClearingsCell: (row, col, flagged) => client.revealClearingsCell(row, col, flagged),
      chordClearingsCell: (row, col, flagged) => client.chordClearingsCell(row, col, flagged),
      submitWord: (path) => client.submitWord(path),
      finishEarly: () => client.finishEarly(),
      requestRematch: () => client.requestRematch(),
      leaveMatch: handleLeaveRoom,
    };
  }, [roomClientState, handleLeaveRoom]);

  const activeGameSyncService = useMemo(
    () =>
      activeLaunch
        ? syncManager.createGameCloudSyncService(activeProfile.id, activeLaunch.gameId)
        : undefined,
    [syncManager, activeProfile.id, activeLaunch],
  );

  const activeGameLeaderboardService = useMemo(
    () =>
      activeLaunch && activeProfile.remoteProfileId
        ? syncManager.createGameLeaderboardService(
            activeProfile.id,
            activeLaunch.gameId,
            (target) => {
              setActiveLaunch(null);
              setPendingCloudUpdate(null);
              setLeaderboardTarget(target);
              setActiveTab('leaderboards');
              void refreshProfileProgress(activeProfile.id);
            },
          )
        : undefined,
    [
      syncManager,
      activeProfile.id,
      activeProfile.remoteProfileId,
      activeLaunch,
      refreshProfileProgress,
    ],
  );

  const activeGameChallengeService = useMemo<FamilyWordChallengeService | undefined>(() => {
    const remoteId = activeProfile.remoteProfileId;
    if (!activeLaunch || activeLaunch.gameId !== 'wordtiles' || !remoteId) {
      return undefined;
    }
    return {
      async getChallenge(challengeId: string) {
        const res = await getFamilyChallenge(challengeId, remoteId);
        if (res.status !== 'ok') {
          throw new Error(
            res.status === 'error' ? res.message : 'Unable to load Family Word Challenge.',
          );
        }
        return res.data;
      },
      async submitGuess(challengeId: string, word: string, elapsedMs: number) {
        const res = await submitFamilyChallengeGuess(challengeId, {
          profileId: remoteId,
          word,
          elapsedMs,
        });
        if (res.status === 'ok') {
          return { ok: true, detail: res.data };
        }
        return {
          ok: false,
          ...(res.status === 'error' && res.code ? { code: res.code } : {}),
          message:
            res.status === 'error' ? res.message : 'Offline — connect to submit challenge guess.',
        };
      },
    };
  }, [activeLaunch, activeProfile.remoteProfileId]);

  function handleLaunchGame(gameId: string, modeId?: string) {
    audioService.playSfx('tap');
    const slot = shellGameRegistry.get(gameId)?.resolveSlot?.(modeId) ?? modeId ?? 'easy';
    const hasConflict = syncState.conflicts.some(
      (c) => c.profileId === activeProfile.id && c.gameId === gameId && c.slot === slot,
    );
    if (hasConflict) {
      setPendingLaunchAfterConflict({ gameId, modeId });
      setConflictTargetSlot({ gameId, slot });
      setConflictModalOpen(true);
      return;
    }
    setPendingCloudUpdate(null);
    setActiveLaunch({ gameId, modeId });
  }

  function handleExitToLibrary() {
    setActiveLaunch(null);
    setPendingCloudUpdate(null);
    void refreshProfileProgress(activeProfile.id);
  }

  async function finishConflictResolution(
    conflict: SaveSyncConflict,
    resolution: 'local' | 'cloud',
  ) {
    if (resolution === 'local') {
      await syncManager.resolveConflictKeepLocal(
        conflict.profileId,
        conflict.gameId,
        conflict.slot,
      );
    } else {
      await syncManager.resolveConflictKeepCloud(
        conflict.profileId,
        conflict.gameId,
        conflict.slot,
      );
    }

    const remaining = await listSyncConflicts(activeProfile.id);
    if (remaining.length === 0) {
      setConflictModalOpen(false);
      setConflictTargetSlot(null);
    }

    if (
      pendingLaunchAfterConflict &&
      pendingLaunchAfterConflict.gameId === conflict.gameId &&
      (shellGameRegistry.get(conflict.gameId)?.resolveSlot?.(pendingLaunchAfterConflict.modeId) ??
        pendingLaunchAfterConflict.modeId ??
        'easy') === conflict.slot
    ) {
      const nextLaunch = pendingLaunchAfterConflict;
      setPendingLaunchAfterConflict(null);
      setPendingCloudUpdate(null);
      setActiveLaunch(nextLaunch);
      return;
    }

    if (resolution === 'cloud' && activeLaunch && activeLaunch.gameId === conflict.gameId) {
      const activeSlot =
        shellGameRegistry.get(activeLaunch.gameId)?.resolveSlot?.(activeLaunch.modeId) ??
        activeLaunch.modeId ??
        'easy';
      if (activeSlot === conflict.slot) {
        setPendingCloudUpdate(null);
        setGameReloadNonce((n) => n + 1);
      }
    }
  }

  const showHeaderSyncStatus = session !== null && Boolean(activeProfile.remoteProfileId);
  const primaryGameSummary = playerSummaryByGame[games[0]?.id ?? 'sudoku'];
  const primaryDailyStreak = Math.max(
    0,
    ...Object.values(playerSummaryByGame).map((summary) => summary.currentDailyStreak),
  );

  const navigateToDestination = useCallback(
    (destination: ShellDestination) => {
      audioService.playSfx('tap');
      if (destination === 'leaderboards') {
        setLeaderboardTarget({
          kind: 'daily',
          date: todayDateYYYYMMDD,
          difficulty: 'easy',
        });
      }
      setActiveTab(destination);
    },
    [todayDateYYYYMMDD],
  );

  const isInGameView = activeLaunch !== null || activeHeadToHeadService !== undefined;
  const isInRoomView = roomClientState !== null;

  const shellContent = (
    <div className="hs-shell" data-view={isInGameView ? 'game' : 'shell'}>
      <ShellHeader
        activeProfile={activeProfile}
        activeGameName={activeGameName}
        dailyStreak={primaryDailyStreak}
        showSyncStatus={showHeaderSyncStatus}
        syncState={syncState}
        conflictButtonRef={conflictButtonRef}
        onOpenFamily={() => navigateToDestination('family')}
        onOpenSettings={() => navigateToDestination('settings')}
        onOpenConflicts={() => {
          audioService.playSfx('tap');
          setConflictTargetSlot(null);
          setPendingLaunchAfterConflict(null);
          setConflictModalOpen(true);
        }}
        onNavigateHome={() => {
          audioService.playSfx('tap');
          if (activeHeadToHeadService) {
            handleLeaveRoom();
          } else if (activeLaunch !== null) {
            handleExitToLibrary();
          } else if (isInRoomView) {
            handleLeaveRoom();
          } else {
            setActiveTab('play');
          }
        }}
      />

      <main
        className="hs-main"
        aria-label={isInGameView ? (activeGameName ?? APP_DISPLAY_NAME) : undefined}
      >
        {pendingRoomCode && !isInRoomView ? (
          <div className="hs-banner-notice" role="status">
            <p className="hs-card-desc">
              {session
                ? `Link ${activeProfile.name} to a household profile to join room ${formatRoomCodeDisplay(pendingRoomCode)}.`
                : `Sign in to join Head-to-Head room ${formatRoomCodeDisplay(pendingRoomCode)}.`}
            </p>
            <button
              type="button"
              className="hs-btn hs-btn-secondary"
              onClick={() => setPendingRoomCode(null)}
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {pendingRoomError && !isInRoomView ? (
          <div className="hs-auth-error" role="alert">
            <span>{pendingRoomError}</span>
            <button
              type="button"
              className="hs-btn hs-btn-secondary"
              onClick={() => setPendingRoomError(null)}
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {activeHeadToHeadService ? (
          <GameHost
            gameId={activeHeadToHeadService.room.gameId ?? 'sudoku'}
            initialMode={
              activeHeadToHeadService.room.gameId === 'wordtiles'
                ? (activeHeadToHeadService.room.wordtilesMode ?? '5-letter')
                : activeHeadToHeadService.room.difficulty
            }
            activeProfile={activeProfile}
            settings={settings}
            audio={audioService}
            isSignedIn={session !== null}
            reloadKey={gameReloadNonce}
            headToHeadService={activeHeadToHeadService}
            onExitToLibrary={handleLeaveRoom}
          />
        ) : roomClientState ? (
          <H2HLobbyView
            roomCode={roomClientState.roomCode}
            room={roomClientState.room}
            localRemoteProfileId={roomClientState.profileId}
            connectionStatus={roomClientState.connectionStatus}
            lastError={roomClientState.lastError}
            terminalError={roomClientState.terminalError}
            onSetReady={(ready) => roomClientRef.current?.setReady(ready)}
            onUpdateSettings={(updates) => roomClientRef.current?.updateSettings(updates)}
            onStartMatch={() => roomClientRef.current?.startMatch(false)}
            onLeave={handleLeaveRoom}
          />
        ) : activeLaunch ? (
          <GameHost
            gameId={activeLaunch.gameId}
            initialMode={activeLaunch.modeId}
            activeProfile={activeProfile}
            settings={settings}
            audio={audioService}
            isSignedIn={session !== null}
            reloadKey={gameReloadNonce}
            syncService={activeGameSyncService}
            leaderboardService={activeGameLeaderboardService}
            challengeService={activeGameChallengeService}
            onExitToLibrary={handleExitToLibrary}
          />
        ) : activeTab === 'play' ? (
          <PlayView
            games={games}
            activeProfile={activeProfile}
            savedSlotsByGame={savedSlotsByGame}
            recentSaves={recentSaves}
            playerSummaryByGame={playerSummaryByGame}
            todayDateYYYYMMDD={todayDateYYYYMMDD}
            headToHead={{
              signedIn: session !== null,
              linked: Boolean(activeProfile.remoteProfileId),
              online: isOnline,
              onCreateRoom: handleCreateRoom,
              onJoinRoom: handleJoinRoom,
              onOpenAccountSettings: () => navigateToDestination('settings'),
              onOpenFamily: () => navigateToDestination('family'),
            }}
            familyChallenges={{
              signedIn: session !== null,
              linked: Boolean(activeProfile.remoteProfileId),
              online: isOnline,
              refreshVersion: leaderboardRefreshVersion,
              onPlayChallenge: (challengeId) =>
                handleLaunchGame('wordtiles', `challenge:${challengeId}`),
              onOpenAccountSettings: () => navigateToDestination('settings'),
              onOpenFamily: () => navigateToDestination('family'),
            }}
            onLaunchGame={handleLaunchGame}
          />
        ) : activeTab === 'leaderboards' ? (
          <LeaderboardsView
            signedIn={session !== null}
            activeRemoteProfileId={activeProfile.remoteProfileId}
            initialTarget={leaderboardTarget}
            todayDateYYYYMMDD={todayDateYYYYMMDD}
            refreshVersion={leaderboardRefreshVersion}
            onOpenAccountSettings={() => navigateToDestination('settings')}
          />
        ) : activeTab === 'family' ? (
          <FamilyView
            profiles={profiles}
            activeProfile={activeProfile}
            activePlayerSummary={primaryGameSummary}
            onSelectProfile={(id) => void handleSelectProfile(id)}
            onCreateProfile={handleCreateProfile}
            onUpdateProfile={handleUpdateProfile}
            onDeleteProfile={handleDeleteProfile}
            session={session}
            providers={providers}
            backendState={backendState}
            cachedBankCount={cachedBankCount}
            syncState={syncState}
            pendingInviteToken={pendingInviteToken}
            onRefreshAccountStatus={() => refreshAccountStatus({ forceProviders: true })}
            onSessionChanged={handleSessionChanged}
            onLinkLocalProfile={handleLinkLocalProfile}
            onUnlinkLocalProfile={handleUnlinkLocalProfile}
            onAddRemoteProfileToDevice={handleAddRemoteProfileToDevice}
            onRemoteProfileUpdated={handleRemoteProfileUpdated}
            onSyncNow={handleSyncNow}
            onOpenConflicts={() => {
              setConflictTargetSlot(null);
              setPendingLaunchAfterConflict(null);
              setConflictModalOpen(true);
            }}
            onClearPendingInvite={() => setPendingInviteToken(null)}
            onOpenAccountSettings={() => navigateToDestination('settings')}
          />
        ) : (
          <SettingsView
            profiles={profiles}
            activeProfile={activeProfile}
            settings={settings}
            audio={audioService}
            onUpdateSettings={handleUpdateSettings}
            onDataImported={handleDataImported}
            session={session}
            providers={providers}
            backendState={backendState}
            cachedBankCount={cachedBankCount}
            syncState={syncState}
            pendingInviteToken={pendingInviteToken}
            onRefreshAccountStatus={() => refreshAccountStatus({ forceProviders: true })}
            onSessionChanged={handleSessionChanged}
            onLinkLocalProfile={handleLinkLocalProfile}
            onUnlinkLocalProfile={handleUnlinkLocalProfile}
            onAddRemoteProfileToDevice={handleAddRemoteProfileToDevice}
            onSyncNow={handleSyncNow}
            onOpenConflicts={() => {
              setConflictTargetSlot(null);
              setPendingLaunchAfterConflict(null);
              setConflictModalOpen(true);
            }}
            onClearPendingInvite={() => setPendingInviteToken(null)}
          />
        )}
      </main>

      <SyncConflictModal
        open={conflictModalOpen}
        conflicts={syncState.conflicts}
        initialTarget={conflictTargetSlot}
        returnFocusRef={conflictButtonRef}
        onResolveKeepLocal={(conflict) => finishConflictResolution(conflict, 'local')}
        onResolveKeepCloud={(conflict) => finishConflictResolution(conflict, 'cloud')}
        onClose={() => {
          setConflictModalOpen(false);
          setConflictTargetSlot(null);
          setPendingLaunchAfterConflict(null);
        }}
      />

      {pendingCloudUpdate && activeLaunch ? (
        <aside className="hs-cloud-update-banner" role="status" aria-live="polite">
          <p className="hs-pwa-banner-text">
            {pendingCloudUpdate.deleted
              ? 'This puzzle was finished or cleared on another device.'
              : 'A newer save for this puzzle arrived from another device.'}
          </p>
          <div className="hs-btn-group">
            {pendingCloudUpdate.deleted ? (
              <button
                type="button"
                className="hs-btn hs-btn-primary"
                onClick={() => handleExitToLibrary()}
              >
                Return to Library
              </button>
            ) : (
              <button
                type="button"
                className="hs-btn hs-btn-primary"
                onClick={() => {
                  setPendingCloudUpdate(null);
                  setGameReloadNonce((n) => n + 1);
                }}
              >
                Load Cloud Update
              </button>
            )}
            <button
              type="button"
              className="hs-btn hs-btn-secondary"
              onClick={() => setPendingCloudUpdate(null)}
            >
              Keep Current View
            </button>
          </div>
        </aside>
      ) : null}

      <PwaUpdateBanner />
    </div>
  );

  if (!storageReady) {
    return <div className="hs-welcome-shell" data-view="loading" aria-busy="true" />;
  }

  if (needsOnboarding) {
    return (
      <>
        <WelcomeView
          themeMode={settings.mode}
          onToggleMode={(mode) => handleUpdateSettings({ ...settings, mode })}
          onCreateLocalProfile={handleOnboardingCreateLocal}
          session={session}
          providers={providers}
          backendState={backendState}
          pendingInviteToken={pendingInviteToken}
          onRefreshAccountStatus={() => refreshAccountStatus({ forceProviders: true })}
          onSessionChanged={handleSessionChanged}
          onClearPendingInvite={() => setPendingInviteToken(null)}
        />
        <PwaUpdateBanner />
      </>
    );
  }

  if (isInGameView || isInRoomView) {
    return shellContent;
  }

  return (
    <div className="hs-app-frame" data-view="shell">
      <ShellNav
        activeDestination={activeTab}
        activeProfile={activeProfile}
        dailyStreak={primaryDailyStreak}
        conflictCount={syncState.conflicts.length}
        onSelectDestination={navigateToDestination}
      />
      {shellContent}
    </div>
  );
}
