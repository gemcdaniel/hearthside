import {
  clearPendingCardStats,
  clearPendingSolitaireRuns,
  flushPendingCardStats,
  flushPendingFreeCellRuns,
  flushPendingSolitaireRuns,
} from '@hearthside/card-table';
import {
  APP_DISPLAY_NAME,
  createDefaultProfileSettings,
  haveSyncedProfilePreferencesChanged,
  normalizeRoomCode,
  type FamilyWordChallengeService,
  type GamePlayerSummary,
  type HeadToHeadMatchService,
  type LeaderboardOpenTarget,
  type Profile,
  type ProfileSettings,
  type RoomDifficulty,
  type RoomSnapshot,
  type SaveEnvelope,
  type SaveSlotSummary,
  type SaveSyncConflict,
  type SyncStatusState,
} from '@hearthside/game-core';
import { getCardGamesSettings } from '@hearthside/card-table';
import {
  applyTabletopThemeToDocument,
  applyThemeToDocument,
  resolveActiveHoliday,
  type ThemeMode,
} from '@hearthside/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createRoom,
  getAuthProviders,
  getFamilyChallenge,
  getMe,
  getRoom,
  isNavigatorOnline,
  logout,
  submitFamilyChallengeGuess,
} from './api/client';
import type { AuthProvidersInfo, RemoteUser } from './api/types';
import { attachAudioUnlockListeners, audioService } from './audio/audioService';
import { GameHost } from './components/GameHost';
import { H2HLobbyView } from './components/H2HLobbyView';
import { LeaderboardsView } from './components/LeaderboardsView';
import {
  PlayView,
  type LibraryCategoryId,
  type RecentSaveCardInfo,
  type SavedSlotsByGame,
} from './components/PlayView';
import { PrivacyView } from './components/PrivacyView';
import { PwaUpdateBanner } from './components/PwaUpdateBanner';
import { SettingsView } from './components/SettingsView';
import { ShellHeader } from './components/ShellHeader';
import { ShellNav, type ShellDestination } from './components/ShellNav';
import { SyncConflictModal } from './components/SyncConflictModal';
import { WelcomeView } from './components/WelcomeView';
import { shellGameRegistry } from './games/shellRegistry';
import { RoomClient, type RoomClientState } from './rooms/roomClient';
import {
  GUEST_PROFILE,
  GUEST_PROFILE_ID,
  clearCachedMe,
  createGameStorageService,
  ensureUserProfile,
  flushPendingSaves,
  isDeviceLocalSlot,
  isGuestModeEnabled,
  listSavesForProfileGame,
  listSyncConflicts,
  loadCachedMe,
  profileFromRemoteUser,
  requestStoragePersistence,
  saveCachedMe,
  saveProfileSettings,
  setGuestModeEnabled,
  subscribeSaveChanges,
} from './storage/hearthsideDb';
import { loadInitialThemePreference, saveThemePreference } from './storage/themeStorage';
import { prefetchDailyAndBank } from './sync/puzzleSync';
import { SyncManager } from './sync/syncManager';

interface ActiveGameLaunch {
  readonly gameId: string;
  readonly modeId?: string;
}

const ACTIVE_H2H_ROOM_STORAGE_KEY = 'hearthside:active-h2h-room';
const ACTIVE_H2H_ROOM_MAX_AGE_MS = 30 * 60 * 1000;

function saveActiveH2HRoom(code: string, userId: string): void {
  try {
    window.sessionStorage.setItem(
      ACTIVE_H2H_ROOM_STORAGE_KEY,
      JSON.stringify({ code, remoteProfileId: userId, savedAt: Date.now() }),
    );
  } catch {
    // Ignore storage errors.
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

function syncAudioFromSettings(settings: ProfileSettings, suppressMusic = false) {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.reducedMotion = settings.reducedMotion ? 'true' : 'false';
  }
  const cardSettings = getCardGamesSettings(settings);
  const holiday =
    cardSettings.holidayMusicMode === 'auto'
      ? resolveActiveHoliday(new Date(), cardSettings.holidayThemeMode)
      : null;
  const activeTrack = holiday ?? cardSettings.ambientTrack;

  audioService.setSfxEnabled(settings.sfxEnabled);
  audioService.setSfxVolume(settings.sfxVolume);
  audioService.playMusicTrack(activeTrack);
  audioService.setMusicVolume(settings.musicVolume);
  audioService.setMusicEnabled(suppressMusic ? false : settings.musicEnabled);
}

type AuthGate = 'loading' | 'sign_in' | 'pending' | 'denied' | 'guest' | 'approved';

export function App() {
  const [authGate, setAuthGate] = useState<AuthGate>('loading');
  const [remoteUser, setRemoteUser] = useState<RemoteUser | null>(null);
  const [providers, setProviders] = useState<AuthProvidersInfo | null>(null);
  const [backendOnline, setBackendOnline] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [inviteOnlyNotice, setInviteOnlyNotice] = useState<string | null>(null);

  const [activeProfile, setActiveProfile] = useState<Profile>(GUEST_PROFILE);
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
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(null);
  const [pendingRoomError, setPendingRoomError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() => isNavigatorOnline());
  const [roomClientState, setRoomClientState] = useState<RoomClientState | null>(null);
  const roomClientRef = useRef<RoomClient | null>(null);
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
  const [libraryCategory, setLibraryCategory] = useState<LibraryCategoryId>('cards');

  const conflictButtonRef = useRef<HTMLButtonElement>(null);
  const activeProfileIdRef = useRef<string>(activeProfile.id);
  activeProfileIdRef.current = activeProfile.id;
  const activeLaunchRef = useRef<ActiveGameLaunch | null>(null);
  activeLaunchRef.current = activeLaunch;
  const isGuest = authGate === 'guest';
  const isApproved = authGate === 'approved' && remoteUser !== null;

  const games = shellGameRegistry.listMetadata();
  const activeCategory =
    activeLaunch !== null
      ? shellGameRegistry.get(activeLaunch.gameId)?.metadata.category
      : undefined;
  const isTabletopGameActive =
    activeCategory === 'card' || activeCategory === 'board' || activeCategory === 'dice';
  useEffect(() => {
    syncAudioFromSettings(settings, isTabletopGameActive);
  }, [settings, isTabletopGameActive]);
  const activeGameName =
    activeLaunch !== null
      ? (shellGameRegistry.get(activeLaunch.gameId)?.metadata.name ?? null)
      : roomClientState?.room && roomClientState.room.state !== 'lobby'
        ? (shellGameRegistry.get('sudoku')?.metadata.name ?? 'Sudoku')
        : null;

  const refreshProfileProgress = useCallback(
    async (profileId: string) => {
      const registeredGames = shellGameRegistry.listMetadata();
      const slotMapByGame: Record<string, Readonly<Record<string, SaveSlotSummary>>> = {};
      const summaryMap: Record<string, GamePlayerSummary> = {};
      const activeCandidates: {
        readonly envelope: SaveEnvelope;
        readonly gameName: string;
        readonly modeLabel: string;
      }[] = [];

      await Promise.all(
        registeredGames.map(async (game) => {
          const pluginEntry = shellGameRegistry.get(game.id);
          const gameSlotMap: Record<string, SaveSlotSummary> = {};
          let rawStats: unknown = null;

          try {
            const storage = createGameStorageService(profileId, game.id);
            const [saves, stats] = await Promise.all([
              listSavesForProfileGame(profileId, game.id),
              storage.loadStats(),
            ]);
            rawStats = stats?.stats ?? null;

            for (const save of saves) {
              if (isDeviceLocalSlot(save.slot) || save.deleted) {
                continue;
              }
              const summary = save.summary ?? pluginEntry?.extractSaveSummary?.(save.payload);
              if (!summary) {
                continue;
              }
              gameSlotMap[save.slot] = summary;
              if (summary.completed !== true) {
                activeCandidates.push({
                  envelope: save,
                  gameName: game.name,
                  modeLabel: pluginEntry?.formatSlotLabel?.(save.slot) ?? save.slot,
                });
              }
            }
          } catch {
            // Ignore IndexedDB errors in restricted environments.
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
      activeCandidates.sort(
        (a, b) => Date.parse(b.envelope.updatedAt) - Date.parse(a.envelope.updatedAt),
      );
      setRecentSaves(
        activeCandidates.map((picked) => {
          const pluginEntry = shellGameRegistry.get(picked.envelope.gameId);
          const summary =
            picked.envelope.summary ?? pluginEntry?.extractSaveSummary?.(picked.envelope.payload);
          const gameSummary = summaryMap[picked.envelope.gameId];
          const summaryProgressLabel =
            summary && 'progressLabel' in summary ? summary.progressLabel : undefined;
          const progressLabel =
            summaryProgressLabel ??
            (summary?.filledCells !== undefined
              ? pluginEntry?.formatProgressLabel?.(summary.filledCells, Boolean(summary.completed))
              : undefined);
          return {
            gameId: picked.envelope.gameId,
            gameName: picked.gameName,
            slot: picked.envelope.slot,
            modeLabel: picked.modeLabel,
            elapsedMs: summary?.elapsedMs ?? 0,
            filledCells: summary?.filledCells,
            totalCells: gameSummary?.totalCells,
            progressLabel,
            updatedAt: picked.envelope.updatedAt,
          };
        }),
      );
    },
    [todayDateYYYYMMDD],
  );

  const syncManagerRef = useRef<SyncManager | null>(null);
  if (syncManagerRef.current === null) {
    syncManagerRef.current = new SyncManager({
      onRemoteSettingsApplied: (profileId, nextSettings) => {
        if (activeProfileIdRef.current === profileId) {
          setSettings(nextSettings);
          const themePref = { theme: nextSettings.theme, mode: nextSettings.mode };
          applyThemeToDocument(themePref);
          applyTabletopThemeToDocument(getCardGamesSettings(nextSettings));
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
      onLeaderboardSubmitted: (profileId) => {
        if (activeProfileIdRef.current === profileId) {
          setLeaderboardRefreshVersion((v) => v + 1);
        }
      },
      onUnauthorized: () => {
        setRemoteUser(null);
        setAuthGate(isGuestModeEnabled() ? 'guest' : 'sign_in');
      },
    });
  }
  const syncManager = syncManagerRef.current;

  useEffect(() => {
    const unsubscribe = syncManager.subscribe(setSyncState);
    return unsubscribe;
  }, [syncManager]);

  const applyProfileAndSettings = useCallback(
    async (profile: Profile, nextSettings: ProfileSettings) => {
      setActiveProfile(profile);
      activeProfileIdRef.current = profile.id;
      setSettings(nextSettings);
      const themePref = { theme: nextSettings.theme, mode: nextSettings.mode };
      applyThemeToDocument(themePref);
      applyTabletopThemeToDocument(getCardGamesSettings(nextSettings));
      void saveThemePreference(themePref);
      syncAudioFromSettings(nextSettings);
      await refreshProfileProgress(profile.id);
    },
    [refreshProfileProgress],
  );

  const enterApprovedUser = useCallback(
    async (user: RemoteUser, triggerSync: boolean) => {
      setGuestModeEnabled(false);
      await saveCachedMe(user).catch(() => {});
      const profile = profileFromRemoteUser(user);
      const userSettings = await ensureUserProfile(profile);
      await applyProfileAndSettings(profile, userSettings);
      if (triggerSync) {
        void flushPendingCardStats(profile.id);
        void flushPendingSolitaireRuns(profile.id);
        void flushPendingFreeCellRuns(profile.id);
      }
      setRemoteUser(user);
      setAuthGate('approved');
      syncManager.setActiveProfileId(profile.id);
      syncManager.setSessionActive(true);
      if (triggerSync && isNavigatorOnline()) {
        void syncManager.syncNow(profile.id);
        void prefetchDailyAndBank(profile.id);
      }
    },
    [applyProfileAndSettings, syncManager],
  );

  const enterGuestMode = useCallback(async () => {
    setGuestModeEnabled(true);
    const guestSettings = await ensureUserProfile(GUEST_PROFILE);
    setRemoteUser(null);
    setActiveTab((prev) => (prev === 'leaderboards' ? 'play' : prev));
    await applyProfileAndSettings(GUEST_PROFILE, guestSettings);
    syncManager.setActiveProfileId(GUEST_PROFILE_ID);
    syncManager.setSessionActive(false);
    setAuthGate('guest');
  }, [applyProfileAndSettings, syncManager]);

  const checkAuthState = useCallback(async () => {
    setAuthError(null);
    if (!isNavigatorOnline()) {
      setBackendOnline(false);
      const cached = await loadCachedMe().catch(() => null);
      if (cached && cached.status === 'approved') {
        await enterApprovedUser(cached, false);
        return;
      }
      if (isGuestModeEnabled()) {
        await enterGuestMode();
        return;
      }
      setAuthGate('sign_in');
      return;
    }

    const [provRes, meRes] = await Promise.all([getAuthProviders(), getMe()]);
    if (provRes.status === 'ok') {
      setProviders(provRes.data);
      setBackendOnline(true);
    } else if (provRes.status === 'offline' || provRes.status === 'unavailable') {
      setBackendOnline(false);
    }

    if (meRes.status === 'ok') {
      setBackendOnline(true);
      setRemoteUser(meRes.data);
      await saveCachedMe(meRes.data).catch(() => {});
      if (meRes.data.status === 'approved') {
        await enterApprovedUser(meRes.data, true);
      } else if (meRes.data.status === 'denied') {
        setAuthGate('denied');
      } else {
        setAuthGate('pending');
      }
      return;
    }

    if (meRes.status === 'offline' || meRes.status === 'unavailable') {
      setBackendOnline(false);
      const cached = await loadCachedMe().catch(() => null);
      if (cached && cached.status === 'approved') {
        await enterApprovedUser(cached, false);
        return;
      }
    }

    if (isGuestModeEnabled()) {
      await enterGuestMode();
      return;
    }

    setRemoteUser(null);
    setAuthGate('sign_in');
  }, [enterApprovedUser, enterGuestMode]);

  useEffect(() => {
    document.title = APP_DISPLAY_NAME;
    applyThemeToDocument(loadInitialThemePreference());
    const detachAudio = attachAudioUnlockListeners();
    void requestStoragePersistence().catch(() => {});
    void checkAuthState();
    return () => {
      detachAudio();
    };
  }, [checkAuthState]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleOnline = () => {
      setIsOnline(true);
      setBackendOnline(true);
      if (authGate === 'approved' && remoteUser) {
        void syncManager.syncNow(remoteUser.id);
        void flushPendingCardStats(remoteUser.id);
        void flushPendingSolitaireRuns(remoteUser.id);
        void flushPendingFreeCellRuns(remoteUser.id);
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      setBackendOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [authGate, remoteUser, syncManager]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const url = new URL(window.location.href);
    let urlChanged = false;
    const roomParam = url.searchParams.get('room');
    if (roomParam !== null) {
      url.searchParams.delete('room');
      urlChanged = true;
      const normalized = normalizeRoomCode(roomParam);
      if (normalized) {
        setPendingRoomCode(normalized);
        setPendingRoomError(null);
      }
    }
    const authErrorParam = url.searchParams.get('auth_error');
    if (authErrorParam !== null) {
      url.searchParams.delete('auth_error');
      urlChanged = true;
      if (authErrorParam === 'invite_only') {
        setInviteOnlyNotice(
          'Sign-in on this Hearthside server is invite-only. You can still play all games locally as a Guest, or ask the host to add your Google email.',
        );
      }
    }
    if (urlChanged) {
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  const handleCheckAgain = useCallback(async () => {
    setAuthBusy(true);
    try {
      await checkAuthState();
    } finally {
      setAuthBusy(false);
    }
  }, [checkAuthState]);

  const handleSignOut = useCallback(async () => {
    setAuthBusy(true);
    try {
      await logout().catch(() => {});
      await clearCachedMe().catch(() => {});
      clearPendingCardStats(activeProfileIdRef.current);
      clearPendingSolitaireRuns(activeProfileIdRef.current);
      if (remoteUser?.id && remoteUser.id !== activeProfileIdRef.current) {
        clearPendingCardStats(remoteUser.id);
        clearPendingSolitaireRuns(remoteUser.id);
      }
      if (typeof window !== 'undefined' && 'caches' in window) {
        await window.caches.delete('hearthside-user-avatars').catch(() => {});
      }
      setGuestModeEnabled(false);
      syncManager.setSessionActive(false);
      setRemoteUser(null);
      setActiveLaunch(null);
      if (roomClientRef.current) {
        roomClientRef.current.dispose();
        roomClientRef.current = null;
      }
      setRoomClientState(null);
      clearActiveH2HRoom();
      setAuthGate('sign_in');
    } finally {
      setAuthBusy(false);
    }
  }, [remoteUser, syncManager]);

  const handleUserUpdated = useCallback(async (updated: RemoteUser) => {
    setRemoteUser(updated);
    await saveCachedMe(updated).catch(() => {});
    const profile = profileFromRemoteUser(updated);
    await ensureUserProfile(profile);
    setActiveProfile(profile);
  }, []);

  function handleUpdateSettings(next: ProfileSettings) {
    const prev = settings;
    setSettings(next);
    const themePref = { theme: next.theme, mode: next.mode };
    applyThemeToDocument(themePref);
    applyTabletopThemeToDocument(getCardGamesSettings(next));
    void saveThemePreference(themePref);
    syncAudioFromSettings(next);
    void saveProfileSettings(activeProfile.id, next).catch(() => {});
    if (isApproved && haveSyncedProfilePreferencesChanged(prev, next)) {
      syncManager.notifyPreferencesChanged(activeProfile.id);
    }
  }

  async function handleDataImported() {
    await refreshProfileProgress(activeProfile.id);
  }

  const handleSyncNow = useCallback(async () => {
    if (isApproved) {
      await syncManager.syncNow(activeProfile.id);
    }
  }, [isApproved, activeProfile.id, syncManager]);

  const startRoomClient = useCallback(
    (code: string, userId: string, initialRoom?: RoomSnapshot) => {
      if (roomClientRef.current) {
        roomClientRef.current.dispose();
      }
      const client = new RoomClient({
        code,
        profileId: userId,
        initialRoom,
      });
      roomClientRef.current = client;
      saveActiveH2HRoom(code, userId);
      setRoomClientState(client.getState());
      client.subscribe((nextState) => {
        setRoomClientState(nextState);
        if (nextState.terminalError) {
          clearActiveH2HRoom();
        }
      });
      client.connect();
    },
    [],
  );

  const handleLeaveRoom = useCallback(() => {
    if (roomClientRef.current) {
      roomClientRef.current.leave();
      roomClientRef.current = null;
    }
    setRoomClientState(null);
    clearActiveH2HRoom();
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
      if (!isApproved || !remoteUser) {
        return 'Sign in with Google to host a Head-to-Head race.';
      }
      if (!isNavigatorOnline()) {
        return 'You appear offline. Reconnect to host a Head-to-Head race.';
      }
      const res = await createRoom({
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
      startRoomClient(res.data.code, remoteUser.id, res.data);
      return null;
    },
    [isApproved, remoteUser, startRoomClient],
  );

  const handleJoinRoom = useCallback(
    async (rawCode: string): Promise<string | null> => {
      const code = normalizeRoomCode(rawCode);
      if (!code) {
        return 'Enter a valid 6-character room code (for example K7M-4P2).';
      }
      if (!isApproved || !remoteUser) {
        return 'Sign in with Google to join a Head-to-Head race.';
      }
      if (!isNavigatorOnline()) {
        return 'You appear offline. Reconnect to join a Head-to-Head race.';
      }
      const summaryRes = await getRoom(code);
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
      startRoomClient(summaryRes.data.code, remoteUser.id);
      return null;
    },
    [isApproved, remoteUser, startRoomClient],
  );

  useEffect(() => {
    if (!pendingRoomCode || !isApproved || !remoteUser || !isOnline) {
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
  }, [pendingRoomCode, isApproved, remoteUser, isOnline, handleJoinRoom]);

  const attemptedAutoRejoinRef = useRef(false);
  useEffect(() => {
    if (
      attemptedAutoRejoinRef.current ||
      !isApproved ||
      !remoteUser ||
      !isOnline ||
      pendingRoomCode ||
      roomClientState
    ) {
      return;
    }
    attemptedAutoRejoinRef.current = true;
    const stored = readActiveH2HRoom();
    if (!stored || stored.remoteProfileId !== remoteUser.id) {
      return;
    }
    void getRoom(stored.code).then((res) => {
      if (res.status === 'ok' && (res.data.joinable || res.data.seated)) {
        startRoomClient(res.data.code, remoteUser.id);
      } else if (res.status === 'error') {
        clearActiveH2HRoom();
      }
    });
  }, [isApproved, remoteUser, isOnline, pendingRoomCode, roomClientState, startRoomClient]);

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
      activeLaunch && isApproved
        ? syncManager.createGameCloudSyncService(activeProfile.id, activeLaunch.gameId)
        : undefined,
    [syncManager, activeProfile.id, activeLaunch, isApproved],
  );

  const activeGameLeaderboardService = useMemo(
    () =>
      activeLaunch && isApproved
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
    [syncManager, activeProfile.id, activeLaunch, isApproved, refreshProfileProgress],
  );

  const activeGameChallengeService = useMemo<FamilyWordChallengeService | undefined>(() => {
    if (!activeLaunch || activeLaunch.gameId !== 'wordtiles' || !isApproved) {
      return undefined;
    }
    return {
      async getChallenge(challengeId: string) {
        const res = await getFamilyChallenge(challengeId);
        if (res.status !== 'ok') {
          throw new Error(
            res.status === 'error' ? res.message : 'Unable to load Family Word Challenge.',
          );
        }
        return res.data;
      },
      async submitGuess(challengeId: string, word: string, elapsedMs: number) {
        const res = await submitFamilyChallengeGuess(challengeId, { word, elapsedMs });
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
  }, [activeLaunch, isApproved]);

  function handleLaunchGame(gameId: string, modeId?: string) {
    audioService.playSfx('tap');
    const slot = shellGameRegistry.get(gameId)?.resolveSlot?.(modeId) ?? modeId ?? 'easy';
    if (isApproved && !isDeviceLocalSlot(slot)) {
      const existing = syncState.conflicts.find((c) => c.gameId === gameId && c.slot === slot);
      if (existing) {
        setConflictTargetSlot({ gameId, slot });
        setPendingLaunchAfterConflict({ gameId, modeId });
        setConflictModalOpen(true);
        return;
      }
    }
    setPendingCloudUpdate(null);
    setActiveLaunch({ gameId, modeId });
  }

  useEffect(() => {
    return subscribeSaveChanges((profileId) => {
      if (activeLaunchRef.current === null && profileId === activeProfile.id) {
        void refreshProfileProgress(activeProfile.id);
      }
    });
  }, [activeProfile.id, refreshProfileProgress]);

  function handleExitToLibrary() {
    setPendingCloudUpdate(null);
    setActiveLaunch(null);
    void flushPendingSaves().then(() => refreshProfileProgress(activeProfile.id));
    if (isApproved) {
      void flushPendingSaves().then(() => syncManager.syncNow(activeProfile.id));
    }
  }

  function navigateToDestination(destination: ShellDestination) {
    audioService.playSfx('tap');
    if (isGuest && destination === 'leaderboards') {
      return;
    }
    if (destination === 'play' && pendingRoomCode === null) {
      setPendingRoomError(null);
    }
    const wasInGame = activeLaunch !== null;
    setActiveTab(destination);
    setActiveLaunch(null);
    setPendingCloudUpdate(null);
    if (wasInGame || destination === 'play') {
      void flushPendingSaves().then(() => refreshProfileProgress(activeProfile.id));
      if (wasInGame && isApproved) {
        void flushPendingSaves().then(() => syncManager.syncNow(activeProfile.id));
      }
    }
  }

  async function finishConflictResolution(conflict: SaveSyncConflict, choice: 'local' | 'cloud') {
    if (choice === 'local') {
      await syncManager.resolveConflictKeepLocal(activeProfile.id, conflict.gameId, conflict.slot);
    } else {
      await syncManager.resolveConflictKeepCloud(activeProfile.id, conflict.gameId, conflict.slot);
    }
    await refreshProfileProgress(activeProfile.id);
    const remaining = await listSyncConflicts(activeProfile.id);
    if (pendingLaunchAfterConflict && remaining.length === 0) {
      const next = pendingLaunchAfterConflict;
      setPendingLaunchAfterConflict(null);
      setConflictModalOpen(false);
      setConflictTargetSlot(null);
      setActiveLaunch(next);
    } else if (remaining.length === 0) {
      setConflictModalOpen(false);
      setConflictTargetSlot(null);
    }
  }

  const primaryDailyStreak = useMemo(() => {
    const first = games[0];
    if (!first) {
      return 0;
    }
    return playerSummaryByGame[first.id]?.currentDailyStreak ?? 0;
  }, [games, playerSummaryByGame]);

  const isInGameView = activeLaunch !== null;
  const isInRoomView = roomClientState !== null;

  const isPrivacyPath =
    typeof window !== 'undefined' &&
    (window.location.pathname === '/privacy' || window.location.pathname === '/privacy/');

  const [viewingPrivacy, setViewingPrivacy] = useState(isPrivacyPath);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const onPopState = () => {
      setViewingPrivacy(
        window.location.pathname === '/privacy' || window.location.pathname === '/privacy/',
      );
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  if (viewingPrivacy) {
    return (
      <PrivacyView
        publicBaseUrl={providers?.publicBaseUrl}
        privacyContactEmail={providers?.privacyContactEmail}
        onBack={() => {
          if (typeof window !== 'undefined') {
            window.history.pushState({}, '', '/');
          }
          setViewingPrivacy(false);
        }}
      />
    );
  }

  if (authGate === 'loading') {
    return <div className="hs-welcome-shell" data-view="loading" aria-busy="true" />;
  }

  const inviteOnlyBanner = inviteOnlyNotice ? (
    <aside
      className="hs-auth-notice-banner"
      role="alert"
      aria-live="assertive"
      data-testid="invite-only-banner"
    >
      <p className="hs-pwa-banner-text">{inviteOnlyNotice}</p>
      <button
        type="button"
        className="hs-btn hs-btn-secondary hs-invite-touch-btn"
        onClick={() => setInviteOnlyNotice(null)}
      >
        Dismiss
      </button>
    </aside>
  ) : null;

  if (authGate === 'sign_in' || authGate === 'pending' || authGate === 'denied') {
    return (
      <>
        <WelcomeView
          themeMode={settings.mode}
          onToggleMode={(mode: ThemeMode) => handleUpdateSettings({ ...settings, mode })}
          providers={providers}
          backendOnline={backendOnline}
          pendingUser={authGate === 'sign_in' ? null : remoteUser}
          busy={authBusy}
          error={authError}
          onJustPlayOffline={() => void enterGuestMode()}
          onCheckAgain={handleCheckAgain}
          onSignOut={handleSignOut}
        />
        {inviteOnlyBanner}
        <PwaUpdateBanner />
      </>
    );
  }

  const shellContent = (
    <div className="hs-shell" data-view={isInGameView || isInRoomView ? 'game' : 'shell'}>
      <ShellHeader
        activeProfile={activeProfile}
        activeGameName={activeGameName}
        isGuest={isGuest}
        dailyStreak={primaryDailyStreak}
        showSyncStatus={isApproved}
        syncState={syncState}
        conflictButtonRef={conflictButtonRef}
        onOpenSettings={() => navigateToDestination('settings')}
        onOpenConflicts={() => {
          setConflictTargetSlot(null);
          setPendingLaunchAfterConflict(null);
          setConflictModalOpen(true);
        }}
        onNavigateHome={() => navigateToDestination('play')}
      />

      <main className="hs-main">
        {pendingRoomError ? (
          <div className="hs-card" role="alert">
            <p className="hs-diag-output">{pendingRoomError}</p>
            <button
              type="button"
              className="hs-btn hs-btn-secondary"
              onClick={() => setPendingRoomError(null)}
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {isInRoomView && roomClientState ? (
          roomClientState.room && roomClientState.room.state !== 'lobby' ? (
            <GameHost
              key={`room:${roomClientState.roomCode}:${roomClientState.room.gameId ?? 'sudoku'}`}
              gameId={roomClientState.room.gameId ?? 'sudoku'}
              initialMode="race"
              activeProfile={activeProfile}
              settings={settings}
              audio={audioService}
              isSignedIn={isApproved}
              headToHeadService={activeHeadToHeadService}
              onUpdateSettings={handleUpdateSettings}
              onExitToLibrary={handleLeaveRoom}
            />
          ) : (
            <H2HLobbyView
              roomCode={roomClientState.roomCode}
              localRemoteProfileId={roomClientState.profileId}
              room={roomClientState.room}
              connectionStatus={roomClientState.connectionStatus}
              lastError={roomClientState.lastError}
              terminalError={roomClientState.terminalError}
              onSetReady={(ready) => roomClientRef.current?.setReady(ready)}
              onUpdateSettings={(next) => roomClientRef.current?.updateSettings(next)}
              onStartMatch={() => roomClientRef.current?.startMatch(false)}
              onLeave={handleLeaveRoom}
            />
          )
        ) : isInGameView && activeLaunch ? (
          <GameHost
            key={`${activeProfile.id}:${activeLaunch.gameId}:${activeLaunch.modeId ?? 'default'}:${gameReloadNonce}`}
            gameId={activeLaunch.gameId}
            initialMode={activeLaunch.modeId}
            activeProfile={activeProfile}
            settings={settings}
            audio={audioService}
            isSignedIn={isApproved}
            reloadKey={gameReloadNonce}
            syncService={activeGameSyncService}
            leaderboardService={activeGameLeaderboardService}
            challengeService={activeGameChallengeService}
            onUpdateSettings={handleUpdateSettings}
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
            libraryCategory={libraryCategory}
            onSelectLibraryCategory={setLibraryCategory}
            headToHead={
              isGuest
                ? undefined
                : {
                    signedIn: isApproved,
                    linked: isApproved,
                    online: isOnline,
                    onCreateRoom: handleCreateRoom,
                    onJoinRoom: handleJoinRoom,
                    onOpenAccountSettings: () => navigateToDestination('settings'),
                    onOpenFamily: () => navigateToDestination('settings'),
                  }
            }
            familyChallenges={
              isGuest
                ? undefined
                : {
                    signedIn: isApproved,
                    linked: isApproved,
                    online: isOnline,
                    refreshVersion: leaderboardRefreshVersion,
                    onPlayChallenge: (challengeId) =>
                      handleLaunchGame('wordtiles', `challenge:${challengeId}`),
                    onOpenAccountSettings: () => navigateToDestination('settings'),
                    onOpenFamily: () => navigateToDestination('settings'),
                  }
            }
            onDiscardSave={(gameId, slot) => {
              void createGameStorageService(activeProfile.id, gameId)
                .deleteSave(slot)
                .then(() => refreshProfileProgress(activeProfile.id))
                .catch(() => {});
            }}
            onLaunchGame={handleLaunchGame}
          />
        ) : activeTab === 'leaderboards' && !isGuest ? (
          <LeaderboardsView
            signedIn={isApproved}
            activeRemoteProfileId={remoteUser?.id}
            initialTarget={leaderboardTarget}
            todayDateYYYYMMDD={todayDateYYYYMMDD}
            refreshVersion={leaderboardRefreshVersion}
            onOpenAccountSettings={() => navigateToDestination('settings')}
          />
        ) : (
          <SettingsView
            activeProfile={activeProfile}
            isGuest={isGuest}
            remoteUser={remoteUser}
            providers={providers}
            backendOnline={backendOnline}
            settings={settings}
            audio={audioService}
            syncState={syncState}
            onUpdateSettings={handleUpdateSettings}
            onDataImported={handleDataImported}
            onUserUpdated={handleUserUpdated}
            onSyncNow={handleSyncNow}
            onSignOut={handleSignOut}
            onOpenConflicts={() => {
              setConflictTargetSlot(null);
              setPendingLaunchAfterConflict(null);
              setConflictModalOpen(true);
            }}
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

      {inviteOnlyBanner}
      <PwaUpdateBanner />
    </div>
  );

  if (isInGameView || isInRoomView) {
    return shellContent;
  }

  return (
    <div className="hs-app-frame" data-view="shell">
      <ShellNav
        activeDestination={activeTab}
        activeProfile={activeProfile}
        isGuest={isGuest}
        dailyStreak={primaryDailyStreak}
        conflictCount={isGuest ? 0 : syncState.conflicts.length}
        onSelectDestination={navigateToDestination}
      />
      {shellContent}
    </div>
  );
}
