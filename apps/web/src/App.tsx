import {
  APP_DISPLAY_NAME,
  createDefaultProfileSettings,
  type AvatarId,
  type GamePlayerSummary,
  type LeaderboardOpenTarget,
  type Profile,
  type ProfileAccentId,
  type ProfileSettings,
  type SaveEnvelope,
  type SaveSlotSummary,
  type SaveSyncConflict,
  type SyncStatusState,
} from '@hearthside/game-core';
import { applyThemeToDocument, type ThemeMode } from '@hearthside/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getAuthProviders,
  getMe,
  hasSessionHint,
  isNavigatorOnline,
  listHouseholdProfiles,
  updateHouseholdProfile,
} from './api/client';
import type { AuthProvidersInfo, AuthSessionPayload, RemoteHouseholdProfile } from './api/types';
import { attachAudioUnlockListeners, audioService } from './audio/audioService';
import type { AccountBackendState } from './components/AccountHouseholdSection';
import { FamilyView } from './components/FamilyView';
import { GameHost } from './components/GameHost';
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
  const [recentSave, setRecentSave] = useState<RecentSaveCardInfo | null>(null);
  const [playerSummaryByGame, setPlayerSummaryByGame] = useState<
    Readonly<Record<string, GamePlayerSummary>>
  >({});
  const [todayDateYYYYMMDD] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const [leaderboardTarget, setLeaderboardTarget] = useState<LeaderboardOpenTarget>(() => ({
    kind: 'daily',
    date: todayDateYYYYMMDD,
    difficulty: 'easy',
  }));
  const [leaderboardRefreshVersion, setLeaderboardRefreshVersion] = useState(0);
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(null);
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
      : null;

  const refreshProfileProgress = useCallback(
    async (profileId: string) => {
      const entries = shellGameRegistry.listMetadata();
      const slotMapByGame: Record<string, Record<string, SaveSlotSummary>> = {};
      const summaryMap: Record<string, GamePlayerSummary> = {};
      let latestSaveCandidate: {
        readonly envelope: SaveEnvelope;
        readonly gameName: string;
        readonly modeLabel: string;
        readonly totalCells?: number;
      } | null = null;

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
              const summary = save.summary ?? {};
              gameSlotMap[save.slot] = summary;

              if (save.deleted !== true && summary.completed !== true) {
                const candidateTime = Date.parse(save.updatedAt);
                const latestTime = latestSaveCandidate
                  ? Date.parse(latestSaveCandidate.envelope.updatedAt)
                  : -1;
                if (
                  !latestSaveCandidate ||
                  (Number.isFinite(candidateTime) && candidateTime > latestTime)
                ) {
                  latestSaveCandidate = {
                    envelope: save,
                    gameName: game.name,
                    modeLabel:
                      summary.label ?? pluginEntry?.formatSlotLabel?.(save.slot) ?? save.slot,
                  };
                }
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

      if (latestSaveCandidate) {
        const picked: {
          readonly envelope: SaveEnvelope;
          readonly gameName: string;
          readonly modeLabel: string;
        } = latestSaveCandidate;
        const summary = picked.envelope.summary;
        const gameSummary = summaryMap[picked.envelope.gameId];
        setRecentSave({
          gameId: picked.envelope.gameId,
          gameName: picked.gameName,
          slot: picked.envelope.slot,
          modeLabel: picked.modeLabel,
          elapsedMs: summary?.elapsedMs ?? 0,
          filledCells: summary?.filledCells,
          totalCells: gameSummary?.totalCells,
          updatedAt: picked.envelope.updatedAt,
        });
      } else {
        setRecentSave(null);
      }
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
    const url = new URL(window.location.href);
    const invite = url.searchParams.get('invite')?.trim();
    if (invite) {
      url.searchParams.delete('invite');
      const cleaned = `${url.pathname}${url.searchParams.toString() ? `?${url.searchParams.toString()}` : ''}${url.hash}`;
      window.history.replaceState({}, '', cleaned);
      setPendingInviteToken(invite);
      setActiveTab('settings');
    }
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
        (hasSessionHint() && sessionRef.current === null);
      if (needsRefresh) {
        void refreshAccountStatus();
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
    const syncedChanged =
      prev.theme !== next.theme ||
      prev.mode !== next.mode ||
      prev.sudoku.flagDuplicateConflicts !== next.sudoku.flagDuplicateConflicts ||
      prev.sudoku.flagWrongValues !== next.sudoku.flagWrongValues ||
      prev.sudoku.highlightMatchingNotes !== next.sudoku.highlightMatchingNotes;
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
  const primaryDailyStreak = primaryGameSummary?.currentDailyStreak ?? 0;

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

  const shellContent = (
    <div className="hs-shell" data-view={activeLaunch ? 'game' : 'shell'}>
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
          if (activeLaunch !== null) {
            handleExitToLibrary();
          } else {
            setActiveTab('play');
          }
        }}
      />

      <main
        className="hs-main"
        aria-label={activeLaunch ? (activeGameName ?? APP_DISPLAY_NAME) : undefined}
      >
        {activeLaunch ? (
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
            onExitToLibrary={handleExitToLibrary}
          />
        ) : activeTab === 'play' ? (
          <PlayView
            games={games}
            activeProfile={activeProfile}
            savedSlotsByGame={savedSlotsByGame}
            recentSave={recentSave}
            playerSummaryByGame={playerSummaryByGame}
            todayDateYYYYMMDD={todayDateYYYYMMDD}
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
            onRefreshAccountStatus={() => refreshAccountStatus()}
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
            onRefreshAccountStatus={() => refreshAccountStatus()}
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

  if (activeLaunch) {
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
