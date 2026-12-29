import {
  APP_DISPLAY_NAME,
  createDefaultProfileSettings,
  haveSyncedProfilePreferencesChanged,
  isAvatarId,
  isColorMode,
  isProfileAccentId,
  isThemeId,
  mergePuzzleRecord,
  type AvatarId,
  type CachedPuzzleEntry,
  type CloudSaveRecord,
  type CompletedPuzzleRecord,
  type GameStatsRecord,
  type GameStorageService,
  type LeaderboardSubmissionPayload,
  type Profile,
  type ProfileAccentId,
  type ProfileSettings,
  type PuzzleRecordLogEntry,
  type SaveEnvelope,
  type SaveSyncConflict,
} from '@hearthside/game-core';
import { getSystemThemeMode } from '@hearthside/ui';
import type { RemoteUser } from '../api/types';

export { getStoragePersistenceStatus, requestStoragePersistence } from '../diagnostics/indexedDb';

export const HEARTHSIDE_DB_NAME = 'hearthside-db';
export const HEARTHSIDE_DB_VERSION = 6;
export const EXPORT_SCHEMA_VERSION = 1;
export const DEFAULT_PROFILE_ID = 'profile-default-1';
export const DEFAULT_PROFILE_NAME = 'Player 1';
export const GUEST_PROFILE_ID = 'guest';
export const GUEST_PROFILE_NAME = 'Guest';
export const GUEST_MODE_STORAGE_KEY = 'hearthside:guest-mode';
export const ACTIVE_PROFILE_STORAGE_KEY = 'hearthside:active-profile-id';

export const GUEST_PROFILE: Profile = {
  id: GUEST_PROFILE_ID,
  name: GUEST_PROFILE_NAME,
  avatarId: 'fox',
  accentColor: 'terracotta',
  createdAt: '2026-12-20T00:00:00.000Z',
  isGuest: true,
};

const STORE_PROFILES = 'profiles';
const STORE_SETTINGS = 'settings';
const STORE_SAVES = 'saves';
const STORE_STATS = 'stats';
const STORE_COMPLETED = 'completedPuzzles';
const STORE_DAILY_PUZZLES = 'dailyPuzzles';
const STORE_SERVER_PUZZLE_BANK = 'serverPuzzleBank';
const STORE_SERVER_SYNC_META = 'serverSyncMeta';
const STORE_PUZZLE_RECORDS = 'puzzleRecords';
const STORE_SYNC_CONFLICTS = 'syncConflicts';
const STORE_PROFILE_SYNC_STATE = 'profileSyncState';
const STORE_LEADERBOARD_OUTBOX = 'leaderboardOutbox';
const STORE_CACHED_AUTH = 'cachedAuth';
const CACHED_ME_KEY = 'me';

export interface PendingLeaderboardSubmission {
  readonly localProfileId: string;
  readonly gameId: string;
  readonly puzzleId: string;
  readonly remoteProfileId: string;
  readonly payload: LeaderboardSubmissionPayload;
  readonly queuedAt: string;
}

export interface ProfileSyncStateRecord {
  readonly profileId: string;
  readonly lastSyncedAt?: string;
  readonly preferencesDirty: boolean;
  readonly preferencesUpdatedAt?: string;
}

interface StoredPuzzleRecordRow extends PuzzleRecordLogEntry {
  /** Numeric flag (0 | 1) instead of boolean because IndexedDB rejects boolean index keys. */
  readonly dirty: 0 | 1;
}

export interface ServerBankPuzzleRecord {
  readonly id: string;
  readonly seed: number;
  readonly engineVersion: string;
  readonly difficulty: 'easy' | 'medium' | 'hard';
  readonly techniquesRequired: readonly string[];
  readonly clues: string;
  readonly solution: string;
  readonly seq: number;
  readonly cachedAt?: string;
}

export interface ServerSyncMetaRecord {
  readonly difficulty: 'easy' | 'medium' | 'hard';
  readonly lastSeq: number;
  readonly lastSyncedAt: string;
}

const ALL_STORES = [
  STORE_PROFILES,
  STORE_SETTINGS,
  STORE_SAVES,
  STORE_STATS,
  STORE_COMPLETED,
] as const;

export interface StoredProfileSettingsRecord {
  readonly profileId: string;
  readonly settings: ProfileSettings;
}

export interface HearthsideExportData {
  readonly profiles: readonly Profile[];
  readonly settings: readonly StoredProfileSettingsRecord[];
  readonly saves: readonly SaveEnvelope[];
  readonly stats: readonly GameStatsRecord[];
  readonly completedPuzzles: readonly CompletedPuzzleRecord[];
}

export interface HearthsideExportBundle {
  readonly app: typeof APP_DISPLAY_NAME;
  readonly schemaVersion: number;
  readonly exportedAt: string;
  readonly data: HearthsideExportData;
}

export interface InitializedStorageState {
  readonly profiles: readonly Profile[];
  readonly activeProfile: Profile;
  readonly settings: ProfileSettings;
}

function getIndexedDbFactory(): IDBFactory {
  if (typeof globalThis.indexedDB === 'undefined') {
    throw new Error('IndexedDB is unavailable in this browser context.');
  }
  return globalThis.indexedDB;
}

const openDbConnections = new Set<IDBDatabase>();
let pendingSettingsWrite: Promise<void> = Promise.resolve();
let activeInitPromise: Promise<InitializedStorageState> | null = null;
let settingsWriteSeq = 0;
const latestPendingSettings = new Map<
  string,
  { readonly seq: number; readonly settings: ProfileSettings }
>();

export function openHearthsideDb(): Promise<IDBDatabase> {
  const factory = getIndexedDbFactory();

  return new Promise((resolve, reject) => {
    const request = factory.open(HEARTHSIDE_DB_NAME, HEARTHSIDE_DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE_PROFILES)) {
        db.createObjectStore(STORE_PROFILES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'profileId' });
      }
      if (!db.objectStoreNames.contains(STORE_SAVES)) {
        const saves = db.createObjectStore(STORE_SAVES, {
          keyPath: ['profileId', 'gameId', 'slot'],
        });
        saves.createIndex('by_profile', 'profileId', { unique: false });
        saves.createIndex('by_profile_game', ['profileId', 'gameId'], { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_STATS)) {
        const stats = db.createObjectStore(STORE_STATS, {
          keyPath: ['profileId', 'gameId'],
        });
        stats.createIndex('by_profile', 'profileId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_COMPLETED)) {
        const completed = db.createObjectStore(STORE_COMPLETED, {
          keyPath: ['profileId', 'gameId', 'puzzleId'],
        });
        completed.createIndex('by_profile', 'profileId', { unique: false });
        completed.createIndex('by_profile_game', ['profileId', 'gameId'], { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_DAILY_PUZZLES)) {
        db.createObjectStore(STORE_DAILY_PUZZLES, {
          keyPath: ['gameId', 'cacheKey'],
        });
      }
      if (!db.objectStoreNames.contains(STORE_SERVER_PUZZLE_BANK)) {
        const bank = db.createObjectStore(STORE_SERVER_PUZZLE_BANK, { keyPath: 'id' });
        bank.createIndex('by_difficulty', 'difficulty', { unique: false });
        bank.createIndex('by_difficulty_seq', ['difficulty', 'seq'], { unique: false });
        bank.createIndex('by_seq', 'seq', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SERVER_SYNC_META)) {
        db.createObjectStore(STORE_SERVER_SYNC_META, { keyPath: 'difficulty' });
      }
      if (!db.objectStoreNames.contains(STORE_PUZZLE_RECORDS)) {
        const records = db.createObjectStore(STORE_PUZZLE_RECORDS, {
          keyPath: ['profileId', 'gameId', 'puzzleId'],
        });
        records.createIndex('by_profile', 'profileId', { unique: false });
        records.createIndex('by_profile_game', ['profileId', 'gameId'], { unique: false });
        records.createIndex('by_profile_dirty', ['profileId', 'dirty'], { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SYNC_CONFLICTS)) {
        const conflicts = db.createObjectStore(STORE_SYNC_CONFLICTS, {
          keyPath: ['profileId', 'gameId', 'slot'],
        });
        conflicts.createIndex('by_profile', 'profileId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PROFILE_SYNC_STATE)) {
        db.createObjectStore(STORE_PROFILE_SYNC_STATE, { keyPath: 'profileId' });
      }
      if (!db.objectStoreNames.contains(STORE_LEADERBOARD_OUTBOX)) {
        const outbox = db.createObjectStore(STORE_LEADERBOARD_OUTBOX, {
          keyPath: ['localProfileId', 'gameId', 'puzzleId'],
        });
        outbox.createIndex('by_local_profile', 'localProfileId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CACHED_AUTH)) {
        db.createObjectStore(STORE_CACHED_AUTH, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      openDbConnections.add(db);
      db.onversionchange = () => {
        db.close();
        openDbConnections.delete(db);
      };
      resolve(db);
    };
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open hearthside-db IndexedDB database.'));
  });
}

function requestToPromise<T>(req: IDBRequest<T>, errorMessage: string): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error(errorMessage));
  });
}

function transactionDone(tx: IDBTransaction, label: string): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(`${label} transaction failed.`));
    tx.onabort = () => reject(tx.error ?? new Error(`${label} transaction aborted.`));
  });
}

async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openHearthsideDb();
  try {
    return await fn(db);
  } finally {
    db.close();
    openDbConnections.delete(db);
  }
}

function deleteIndexMatches(index: IDBIndex, range: IDBKeyRange): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = index.openCursor(range);
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve();
        return;
      }
      cursor.delete();
      cursor.continue();
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to iterate IndexedDB cursor.'));
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isUnitVolume(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isProfile(value: unknown): value is Profile {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.name) &&
    isAvatarId(value.avatarId) &&
    isProfileAccentId(value.accentColor) &&
    isNonEmptyString(value.createdAt) &&
    (value.remoteProfileId === undefined || typeof value.remoteProfileId === 'string') &&
    (value.householdId === undefined || typeof value.householdId === 'string') &&
    (value.isChild === undefined || typeof value.isChild === 'boolean') &&
    (value.friendsVisible === undefined || typeof value.friendsVisible === 'boolean')
  );
}

function isProfileSettings(value: unknown): value is ProfileSettings {
  if (!isRecord(value) || !isRecord(value.sudoku)) {
    return false;
  }
  return (
    (isThemeId(value.theme) || value.theme === 'clean-minimal') &&
    isColorMode(value.mode) &&
    (value.reducedMotion === undefined || typeof value.reducedMotion === 'boolean') &&
    typeof value.sfxEnabled === 'boolean' &&
    isUnitVolume(value.sfxVolume) &&
    typeof value.musicEnabled === 'boolean' &&
    isUnitVolume(value.musicVolume) &&
    typeof value.sudoku.flagDuplicateConflicts === 'boolean' &&
    typeof value.sudoku.flagWrongValues === 'boolean' &&
    (value.sudoku.highlightMatchingNotes === undefined ||
      typeof value.sudoku.highlightMatchingNotes === 'boolean') &&
    (value.gameSettings === undefined || isRecord(value.gameSettings))
  );
}

function normalizeProfileSettings(settings: ProfileSettings): ProfileSettings {
  return {
    ...settings,
    theme: 'warm-hearthside',
    reducedMotion: settings.reducedMotion ?? false,
    sudoku: {
      flagDuplicateConflicts: settings.sudoku.flagDuplicateConflicts,
      flagWrongValues: settings.sudoku.flagWrongValues,
      highlightMatchingNotes: settings.sudoku.highlightMatchingNotes ?? true,
    },
    ...(settings.gameSettings && Object.keys(settings.gameSettings).length > 0
      ? { gameSettings: settings.gameSettings }
      : {}),
  };
}

function isStoredProfileSettingsRecord(value: unknown): value is StoredProfileSettingsRecord {
  if (!isRecord(value)) {
    return false;
  }
  return isNonEmptyString(value.profileId) && isProfileSettings(value.settings);
}

function isSaveSlotSummary(value: unknown): boolean {
  if (value === undefined) {
    return true;
  }
  if (!isRecord(value)) {
    return false;
  }
  return (
    (value.elapsedMs === undefined ||
      (typeof value.elapsedMs === 'number' &&
        Number.isFinite(value.elapsedMs) &&
        value.elapsedMs >= 0)) &&
    (value.label === undefined || typeof value.label === 'string') &&
    (value.puzzleId === undefined || typeof value.puzzleId === 'string') &&
    (value.completed === undefined || typeof value.completed === 'boolean') &&
    (value.filledCells === undefined ||
      (typeof value.filledCells === 'number' &&
        Number.isFinite(value.filledCells) &&
        value.filledCells >= 0)) &&
    (value.progressLabel === undefined || typeof value.progressLabel === 'string')
  );
}

function isPuzzleRecordRow(value: unknown): value is StoredPuzzleRecordRow {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isNonEmptyString(value.profileId) &&
    isNonEmptyString(value.gameId) &&
    isNonEmptyString(value.puzzleId) &&
    isNonEmptyString(value.difficulty) &&
    (value.mode === 'standard' || value.mode === 'daily') &&
    (value.dailyDate === undefined || typeof value.dailyDate === 'string') &&
    (value.status === 'started' || value.status === 'completed') &&
    typeof value.elapsedMs === 'number' &&
    Number.isFinite(value.elapsedMs) &&
    value.elapsedMs >= 0 &&
    typeof value.hintsUsed === 'number' &&
    Number.isFinite(value.hintsUsed) &&
    value.hintsUsed >= 0 &&
    isNonEmptyString(value.startedAt) &&
    (value.completedAt === undefined || typeof value.completedAt === 'string') &&
    isNonEmptyString(value.updatedAt) &&
    (value.dirty === 0 || value.dirty === 1)
  );
}

function stripPuzzleRecordDirty(row: StoredPuzzleRecordRow): PuzzleRecordLogEntry {
  const { dirty: _dirty, ...entry } = row;
  void _dirty;
  return entry;
}

function isSaveSyncConflict(value: unknown): value is SaveSyncConflict {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isNonEmptyString(value.profileId) &&
    isNonEmptyString(value.gameId) &&
    isNonEmptyString(value.slot) &&
    isSaveEnvelope(value.localSave) &&
    isRecord(value.serverSave) &&
    isNonEmptyString(value.detectedAt)
  );
}

function isSaveEnvelope(value: unknown): value is SaveEnvelope {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.schemaVersion === 'number' &&
    Number.isInteger(value.schemaVersion) &&
    value.schemaVersion >= 1 &&
    isNonEmptyString(value.profileId) &&
    isNonEmptyString(value.gameId) &&
    isNonEmptyString(value.slot) &&
    isNonEmptyString(value.updatedAt) &&
    isSaveSlotSummary(value.summary) &&
    'payload' in value
  );
}

function isGameStatsRecord(value: unknown): value is GameStatsRecord {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.schemaVersion === 'number' &&
    Number.isInteger(value.schemaVersion) &&
    value.schemaVersion >= 1 &&
    isNonEmptyString(value.profileId) &&
    isNonEmptyString(value.gameId) &&
    isNonEmptyString(value.updatedAt) &&
    'stats' in value
  );
}

function isCompletedPuzzleRecord(value: unknown): value is CompletedPuzzleRecord {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isNonEmptyString(value.profileId) &&
    isNonEmptyString(value.gameId) &&
    isNonEmptyString(value.puzzleId) &&
    (value.difficulty === undefined || typeof value.difficulty === 'string') &&
    (value.mode === undefined || value.mode === 'standard' || value.mode === 'daily') &&
    (value.dailyDate === undefined || typeof value.dailyDate === 'string') &&
    isNonEmptyString(value.completedAt) &&
    typeof value.elapsedMs === 'number' &&
    Number.isFinite(value.elapsedMs) &&
    value.elapsedMs >= 0 &&
    typeof value.hintsUsed === 'number' &&
    Number.isFinite(value.hintsUsed) &&
    value.hintsUsed >= 0
  );
}

function isCachedPuzzleEntry(value: unknown): value is CachedPuzzleEntry {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isNonEmptyString(value.gameId) &&
    isNonEmptyString(value.cacheKey) &&
    isNonEmptyString(value.cachedAt) &&
    'puzzle' in value
  );
}

export function getStoredActiveProfileId(): string | null {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return null;
  }
  try {
    const id = window.localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY);
    return id && id.trim().length > 0 ? id : null;
  } catch {
    return null;
  }
}

export function setStoredActiveProfileId(profileId: string): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, profileId);
  } catch {
    // Ignore storage restriction errors.
  }
}

function generateProfileId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `profile-${globalThis.crypto.randomUUID()}`;
  }
  return `profile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function isDeviceLocalSlot(slot: string): boolean {
  return slot.startsWith('h2h:');
}

export async function listProfiles(): Promise<Profile[]> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_PROFILES, 'readonly');
    const store = tx.objectStore(STORE_PROFILES);
    const raw = (await requestToPromise(store.getAll(), 'Failed to list profiles.')) as unknown[];
    return raw.filter(isProfile).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  });
}

export async function getProfile(profileId: string): Promise<Profile | null> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_PROFILES, 'readonly');
    const raw: unknown = await requestToPromise(
      tx.objectStore(STORE_PROFILES).get(profileId),
      'Failed to read profile.',
    );
    return isProfile(raw) ? raw : null;
  });
}

async function readProfileSettingsFromDb(profileId: string): Promise<ProfileSettings> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_SETTINGS, 'readonly');
    const raw: unknown = await requestToPromise(
      tx.objectStore(STORE_SETTINGS).get(profileId),
      'Failed to read profile settings.',
    );
    if (isStoredProfileSettingsRecord(raw)) {
      return normalizeProfileSettings(raw.settings);
    }
    return createDefaultProfileSettings(getSystemThemeMode());
  });
}

export async function getProfileSettings(profileId: string): Promise<ProfileSettings> {
  await pendingSettingsWrite.catch(() => {});
  return readProfileSettingsFromDb(profileId);
}

export interface SaveProfileSettingsOptions {
  readonly markPreferencesDirty?: boolean;
  readonly preferencesUpdatedAt?: string;
}

// Synced-preference diffing lives in @hearthside/game-core (haveSyncedProfilePreferencesChanged).

export async function saveProfileSettings(
  profileId: string,
  settings: ProfileSettings,
  options?: SaveProfileSettingsOptions,
): Promise<void> {
  if (!isProfileSettings(settings)) {
    throw new Error('Invalid profile settings payload.');
  }
  settingsWriteSeq += 1;
  const seq = settingsWriteSeq;
  latestPendingSettings.set(profileId, { seq, settings });

  const initBarrier = activeInitPromise ?? Promise.resolve();
  const writeOp = pendingSettingsWrite
    .catch(() => {})
    .then(() => initBarrier.catch(() => {}))
    .then(() =>
      withDb(async (db) => {
        const tx = db.transaction(
          [STORE_SETTINGS, STORE_PROFILES, STORE_PROFILE_SYNC_STATE],
          'readwrite',
        );
        const settingsStore = tx.objectStore(STORE_SETTINGS);
        const [prevRaw, profileRaw, syncStateRaw] = await Promise.all([
          requestToPromise(settingsStore.get(profileId), 'Read previous settings.'),
          requestToPromise(
            tx.objectStore(STORE_PROFILES).get(profileId),
            'Read profile for settings sync.',
          ),
          requestToPromise(
            tx.objectStore(STORE_PROFILE_SYNC_STATE).get(profileId),
            'Read profile sync state.',
          ),
        ]);

        const prevSettings = isStoredProfileSettingsRecord(prevRaw) ? prevRaw.settings : null;
        const syncedChanged = haveSyncedProfilePreferencesChanged(prevSettings, settings);
        const record: StoredProfileSettingsRecord = { profileId, settings };
        settingsStore.put(record);

        const prevSyncState = isRecord(syncStateRaw)
          ? (syncStateRaw as unknown as ProfileSyncStateRecord)
          : undefined;
        const isLinked = isProfile(profileRaw) && Boolean(profileRaw.remoteProfileId);
        const nowIso = options?.preferencesUpdatedAt ?? new Date().toISOString();

        if (options?.markPreferencesDirty === false) {
          tx.objectStore(STORE_PROFILE_SYNC_STATE).put({
            profileId,
            ...(prevSyncState?.lastSyncedAt ? { lastSyncedAt: prevSyncState.lastSyncedAt } : {}),
            preferencesDirty: false,
            preferencesUpdatedAt:
              options.preferencesUpdatedAt ?? prevSyncState?.preferencesUpdatedAt,
          } satisfies ProfileSyncStateRecord);
        } else if (options?.markPreferencesDirty === true || syncedChanged) {
          tx.objectStore(STORE_PROFILE_SYNC_STATE).put({
            profileId,
            ...(prevSyncState?.lastSyncedAt ? { lastSyncedAt: prevSyncState.lastSyncedAt } : {}),
            preferencesDirty: options?.markPreferencesDirty ?? isLinked,
            preferencesUpdatedAt: nowIso,
          } satisfies ProfileSyncStateRecord);
        }

        await transactionDone(tx, 'Save profile settings');
      }),
    )
    .finally(() => {
      if (latestPendingSettings.get(profileId)?.seq === seq) {
        latestPendingSettings.delete(profileId);
      }
    });
  pendingSettingsWrite = writeOp;
  await writeOp;
}

export interface CreateProfileInput {
  readonly id?: string;
  readonly name: string;
  readonly avatarId?: AvatarId;
  readonly accentColor?: ProfileAccentId;
  readonly settings?: ProfileSettings;
  readonly remoteProfileId?: string;
  readonly householdId?: string;
  readonly isChild?: boolean;
  readonly friendsVisible?: boolean;
}

export async function createProfile(input: CreateProfileInput): Promise<Profile> {
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new Error('Profile name must not be empty.');
  }

  const profile: Profile = {
    id: input.id?.trim() || generateProfileId(),
    name: trimmedName,
    avatarId: input.avatarId ?? 'hearth',
    accentColor: input.accentColor ?? 'cobalt',
    createdAt: new Date().toISOString(),
    ...(input.remoteProfileId ? { remoteProfileId: input.remoteProfileId } : {}),
    ...(input.householdId ? { householdId: input.householdId } : {}),
    ...(input.isChild !== undefined ? { isChild: input.isChild } : {}),
    ...(input.friendsVisible !== undefined ? { friendsVisible: input.friendsVisible } : {}),
  };
  const settings = input.settings ?? createDefaultProfileSettings(getSystemThemeMode());

  await withDb(async (db) => {
    const tx = db.transaction([STORE_PROFILES, STORE_SETTINGS], 'readwrite');
    tx.objectStore(STORE_PROFILES).put(profile);
    tx.objectStore(STORE_SETTINGS).put({ profileId: profile.id, settings });
    await transactionDone(tx, 'Create profile');
  });

  return profile;
}

export interface RemoteProfileLinkTarget {
  readonly id: string;
  readonly householdId: string;
  readonly name: string;
  readonly avatarId: string;
  readonly accentColor: string;
  readonly isChild: boolean;
  readonly friendsVisible?: boolean;
}

/**
 * Links an existing local profile to a remote household profile without deleting
 * local saves, settings, stats, or completed puzzles (D29), and backfills
 * existing saves, completion records, and preferences into the sync queue (D34).
 */
export async function linkLocalProfileToHousehold(
  localProfileId: string,
  remote: Pick<RemoteProfileLinkTarget, 'id' | 'householdId' | 'isChild' | 'friendsVisible'> &
    Partial<Pick<RemoteProfileLinkTarget, 'name' | 'avatarId' | 'accentColor'>>,
): Promise<Profile> {
  const nowIso = new Date().toISOString();
  return withDb(async (db) => {
    const tx = db.transaction(
      [
        STORE_PROFILES,
        STORE_SAVES,
        STORE_COMPLETED,
        STORE_PUZZLE_RECORDS,
        STORE_PROFILE_SYNC_STATE,
      ],
      'readwrite',
    );
    const profilesStore = tx.objectStore(STORE_PROFILES);
    const existing: unknown = await requestToPromise(
      profilesStore.get(localProfileId),
      'Failed to load profile for linking.',
    );
    if (!isProfile(existing)) {
      throw new Error(`Profile "${localProfileId}" does not exist.`);
    }

    const remoteName = remote.name?.trim();
    const updated: Profile = {
      ...existing,
      ...(remoteName ? { name: remoteName } : {}),
      ...(remote.avatarId && isAvatarId(remote.avatarId) ? { avatarId: remote.avatarId } : {}),
      ...(remote.accentColor && isProfileAccentId(remote.accentColor)
        ? { accentColor: remote.accentColor }
        : {}),
      remoteProfileId: remote.id,
      householdId: remote.householdId,
      isChild: remote.isChild,
      ...(remote.friendsVisible !== undefined
        ? { friendsVisible: remote.friendsVisible }
        : { friendsVisible: !remote.isChild }),
    };
    profilesStore.put(updated);

    // 1. Mark all existing non-deleted local saves dirty for first-link upload.
    const savesStore = tx.objectStore(STORE_SAVES);
    const existingSavesRaw = (await requestToPromise(
      savesStore.index('by_profile').getAll(localProfileId),
      'Failed to load saves for first-link backfill.',
    )) as unknown[];
    for (const rawSave of existingSavesRaw) {
      if (!isSaveEnvelope(rawSave) || rawSave.deleted || isDeviceLocalSlot(rawSave.slot)) {
        continue;
      }
      savesStore.put({
        ...rawSave,
        baseRevision: rawSave.baseRevision ?? 0,
        dirty: true,
        deleted: false,
        clientUpdatedAt: rawSave.clientUpdatedAt ?? rawSave.updatedAt,
      } satisfies SaveEnvelope);
    }

    // 2. Backfill existing completedPuzzles + puzzleRecords as dirty=1 for batch upload.
    const recordsStore = tx.objectStore(STORE_PUZZLE_RECORDS);
    const existingRecordsRaw = (await requestToPromise(
      recordsStore.index('by_profile').getAll(localProfileId),
      'Failed to load puzzle records for backfill.',
    )) as unknown[];
    const recordsByKey = new Map<string, StoredPuzzleRecordRow>();
    for (const rawRec of existingRecordsRaw) {
      if (isPuzzleRecordRow(rawRec)) {
        const key = `${rawRec.gameId}\u0000${rawRec.puzzleId}`;
        recordsByKey.set(key, { ...rawRec, dirty: 1 });
      }
    }

    const completedRaw = (await requestToPromise(
      tx.objectStore(STORE_COMPLETED).index('by_profile').getAll(localProfileId),
      'Failed to load completed puzzles for backfill.',
    )) as unknown[];
    for (const rawComp of completedRaw) {
      if (!isCompletedPuzzleRecord(rawComp)) {
        continue;
      }
      const key = `${rawComp.gameId}\u0000${rawComp.puzzleId}`;
      const backfilledEntry: PuzzleRecordLogEntry = {
        profileId: localProfileId,
        gameId: rawComp.gameId,
        puzzleId: rawComp.puzzleId,
        difficulty: rawComp.difficulty ?? 'easy',
        mode: rawComp.mode ?? 'standard',
        ...(rawComp.dailyDate ? { dailyDate: rawComp.dailyDate } : {}),
        status: 'completed',
        elapsedMs: rawComp.elapsedMs,
        hintsUsed: rawComp.hintsUsed,
        startedAt: rawComp.completedAt,
        completedAt: rawComp.completedAt,
        updatedAt: nowIso,
      };
      const existingRec = recordsByKey.get(key);
      const merged = existingRec
        ? mergePuzzleRecord(stripPuzzleRecordDirty(existingRec), backfilledEntry)
        : backfilledEntry;
      recordsByKey.set(key, { ...merged, dirty: 1 });
    }

    for (const row of recordsByKey.values()) {
      recordsStore.put(row);
    }

    // 3. Mark preferences dirty so theme/gameplay rules backfill via LWW.
    const syncStateStore = tx.objectStore(STORE_PROFILE_SYNC_STATE);
    const prevSyncStateRaw: unknown = await requestToPromise(
      syncStateStore.get(localProfileId),
      'Failed to load profile sync state.',
    );
    const prevSyncState = isRecord(prevSyncStateRaw)
      ? (prevSyncStateRaw as unknown as ProfileSyncStateRecord)
      : undefined;
    syncStateStore.put({
      profileId: localProfileId,
      ...(prevSyncState?.lastSyncedAt ? { lastSyncedAt: prevSyncState.lastSyncedAt } : {}),
      preferencesDirty: true,
      preferencesUpdatedAt: prevSyncState?.preferencesUpdatedAt ?? '1970-01-01T00:00:00.000Z',
    } satisfies ProfileSyncStateRecord);

    await transactionDone(tx, 'Link local profile with backfill');
    return updated;
  });
}

export function linkLocalProfileToRemote(
  localProfileId: string,
  remote: Pick<RemoteProfileLinkTarget, 'id' | 'householdId' | 'isChild'>,
): Promise<Profile> {
  return linkLocalProfileToHousehold(localProfileId, remote);
}

/**
 * Clears remote household link metadata from a local profile while keeping all
 * local saves, settings, and stats untouched (D29).
 */
export async function unlinkLocalProfile(localProfileId: string): Promise<Profile> {
  return withDb(async (db) => {
    const tx = db.transaction([STORE_PROFILES, STORE_LEADERBOARD_OUTBOX], 'readwrite');
    const store = tx.objectStore(STORE_PROFILES);
    const existing: unknown = await requestToPromise(
      store.get(localProfileId),
      'Failed to load profile for unlinking.',
    );
    if (!isProfile(existing)) {
      throw new Error(`Profile "${localProfileId}" does not exist.`);
    }

    const updated: Profile = {
      id: existing.id,
      name: existing.name,
      avatarId: existing.avatarId,
      accentColor: existing.accentColor,
      createdAt: existing.createdAt,
    };
    store.put(updated);
    await deleteIndexMatches(
      tx.objectStore(STORE_LEADERBOARD_OUTBOX).index('by_local_profile'),
      IDBKeyRange.only(localProfileId),
    );
    await transactionDone(tx, 'Unlink local profile');
    return updated;
  });
}

/**
 * Reconciles authoritative remote household profile metadata (name, avatar, accent,
 * child & friends-visibility flags) into any linked local profiles on this device.
 */
export async function syncRemoteProfilesToLocal(
  remotes: readonly RemoteProfileLinkTarget[],
): Promise<readonly Profile[]> {
  if (remotes.length === 0) {
    return [];
  }

  const remoteById = new Map<string, RemoteProfileLinkTarget>();
  for (const remote of remotes) {
    remoteById.set(remote.id, remote);
  }

  return withDb(async (db) => {
    const tx = db.transaction(STORE_PROFILES, 'readwrite');
    const store = tx.objectStore(STORE_PROFILES);
    const allRaw = (await requestToPromise(
      store.getAll(),
      'Failed to load profiles for remote reconciliation.',
    )) as unknown[];

    const updatedProfiles: Profile[] = [];
    for (const raw of allRaw) {
      if (!isProfile(raw) || !raw.remoteProfileId) {
        continue;
      }
      const remote = remoteById.get(raw.remoteProfileId);
      if (!remote) {
        continue;
      }

      const nextName = remote.name.trim() || raw.name;
      const nextAvatarId: AvatarId = isAvatarId(remote.avatarId) ? remote.avatarId : raw.avatarId;
      const nextAccent: ProfileAccentId = isProfileAccentId(remote.accentColor)
        ? remote.accentColor
        : raw.accentColor;
      const nextIsChild = remote.isChild;
      const nextFriendsVisible =
        remote.friendsVisible !== undefined
          ? remote.friendsVisible
          : (raw.friendsVisible ?? !remote.isChild);

      if (
        nextName === raw.name &&
        nextAvatarId === raw.avatarId &&
        nextAccent === raw.accentColor &&
        nextIsChild === raw.isChild &&
        nextFriendsVisible === raw.friendsVisible
      ) {
        continue;
      }

      const nextProfile: Profile = {
        ...raw,
        name: nextName,
        avatarId: nextAvatarId,
        accentColor: nextAccent,
        isChild: nextIsChild,
        friendsVisible: nextFriendsVisible,
      };
      store.put(nextProfile);
      updatedProfiles.push(nextProfile);
    }

    await transactionDone(tx, 'Reconcile remote household profiles');
    return updatedProfiles;
  });
}

/**
 * Adds a household profile to this device as a new pre-linked local profile.
 * Child profiles default `flagWrongValues` to ON for kid-friendly play (D9/D21).
 */
export async function addRemoteProfileToDevice(
  remote: RemoteProfileLinkTarget,
  defaultMode: 'light' | 'dark' = getSystemThemeMode(),
): Promise<{
  readonly profile: Profile;
  readonly settings: ProfileSettings;
  readonly created: boolean;
}> {
  const existingProfiles = await listProfiles();
  const alreadyLinked = existingProfiles.find((p) => p.remoteProfileId === remote.id);
  if (alreadyLinked) {
    const reconciled = await syncRemoteProfilesToLocal([remote]);
    const current = reconciled[0] ?? alreadyLinked;
    const existingSettings = await getProfileSettings(current.id);
    return { profile: current, settings: existingSettings, created: false };
  }

  const avatarId: AvatarId = isAvatarId(remote.avatarId) ? remote.avatarId : 'fox';
  const accentColor: ProfileAccentId = isProfileAccentId(remote.accentColor)
    ? remote.accentColor
    : 'cobalt';
  const baseSettings = createDefaultProfileSettings(defaultMode);
  const settings: ProfileSettings = {
    ...baseSettings,
    sudoku: {
      ...baseSettings.sudoku,
      flagWrongValues: remote.isChild ? true : baseSettings.sudoku.flagWrongValues,
    },
  };

  const profile = await createProfile({
    name: remote.name,
    avatarId,
    accentColor,
    settings,
    remoteProfileId: remote.id,
    householdId: remote.householdId,
    isChild: remote.isChild,
    friendsVisible: remote.friendsVisible ?? !remote.isChild,
  });

  return { profile, settings, created: true };
}

export interface UpdateProfileInput {
  readonly name?: string;
  readonly avatarId?: AvatarId;
  readonly accentColor?: ProfileAccentId;
  readonly friendsVisible?: boolean;
}

export async function updateProfile(
  profileId: string,
  updates: UpdateProfileInput,
): Promise<Profile> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_PROFILES, 'readwrite');
    const store = tx.objectStore(STORE_PROFILES);
    const existing: unknown = await requestToPromise(
      store.get(profileId),
      'Failed to load profile for update.',
    );
    if (!isProfile(existing)) {
      throw new Error(`Profile "${profileId}" does not exist.`);
    }

    const nextName = updates.name !== undefined ? updates.name.trim() : existing.name;
    if (!nextName) {
      throw new Error('Profile name must not be empty.');
    }

    const updated: Profile = {
      ...existing,
      name: nextName,
      avatarId: updates.avatarId ?? existing.avatarId,
      accentColor: updates.accentColor ?? existing.accentColor,
      ...(updates.friendsVisible !== undefined ? { friendsVisible: updates.friendsVisible } : {}),
    };
    store.put(updated);
    await transactionDone(tx, 'Update profile');
    return updated;
  });
}

export async function deleteProfile(profileId: string): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction(
      [
        ...ALL_STORES,
        STORE_PUZZLE_RECORDS,
        STORE_SYNC_CONFLICTS,
        STORE_PROFILE_SYNC_STATE,
        STORE_LEADERBOARD_OUTBOX,
      ],
      'readwrite',
    );
    const profilesStore = tx.objectStore(STORE_PROFILES);
    const allProfiles = (await requestToPromise(
      profilesStore.getAll(),
      'Failed to check remaining profiles.',
    )) as unknown[];
    const validProfiles = allProfiles.filter(isProfile);
    if (!validProfiles.some((p) => p.id === profileId)) {
      throw new Error(`Profile "${profileId}" does not exist.`);
    }
    if (validProfiles.length <= 1) {
      throw new Error('Cannot delete the last remaining profile.');
    }

    profilesStore.delete(profileId);
    tx.objectStore(STORE_SETTINGS).delete(profileId);
    tx.objectStore(STORE_PROFILE_SYNC_STATE).delete(profileId);

    const range = IDBKeyRange.only(profileId);
    await deleteIndexMatches(tx.objectStore(STORE_SAVES).index('by_profile'), range);
    await deleteIndexMatches(tx.objectStore(STORE_STATS).index('by_profile'), range);
    await deleteIndexMatches(tx.objectStore(STORE_COMPLETED).index('by_profile'), range);
    await deleteIndexMatches(tx.objectStore(STORE_PUZZLE_RECORDS).index('by_profile'), range);
    await deleteIndexMatches(tx.objectStore(STORE_SYNC_CONFLICTS).index('by_profile'), range);
    await deleteIndexMatches(
      tx.objectStore(STORE_LEADERBOARD_OUTBOX).index('by_local_profile'),
      range,
    );

    await transactionDone(tx, 'Delete profile');
  });
}

export async function ensureInitialized(): Promise<InitializedStorageState> {
  if (activeInitPromise) {
    return activeInitPromise;
  }

  const runInit = async (): Promise<InitializedStorageState> => {
    await pendingSettingsWrite.catch(() => {});
    const defaultMode = getSystemThemeMode();

    const existing = await listProfiles();
    if (existing.length === 0) {
      const seedProfile: Profile = {
        id: DEFAULT_PROFILE_ID,
        name: DEFAULT_PROFILE_NAME,
        avatarId: 'fox',
        accentColor: 'terracotta',
        createdAt: new Date().toISOString(),
      };
      const seedSettings = createDefaultProfileSettings(defaultMode);

      await withDb(async (db) => {
        const tx = db.transaction([STORE_PROFILES, STORE_SETTINGS], 'readwrite');
        tx.objectStore(STORE_PROFILES).put(seedProfile);
        tx.objectStore(STORE_SETTINGS).put({
          profileId: seedProfile.id,
          settings: seedSettings,
        });
        await transactionDone(tx, 'Seed default profile');
      });

      setStoredActiveProfileId(seedProfile.id);
      const pendingOverride = latestPendingSettings.get(seedProfile.id);
      return {
        profiles: [seedProfile],
        activeProfile: seedProfile,
        settings: pendingOverride ? pendingOverride.settings : seedSettings,
      };
    }

    const storedId = getStoredActiveProfileId();
    const firstProfile = existing[0];
    if (!firstProfile) {
      throw new Error('Unexpected empty profiles list after initialization.');
    }
    const activeProfile = existing.find((p) => p.id === storedId) ?? firstProfile;
    if (activeProfile.id !== storedId) {
      setStoredActiveProfileId(activeProfile.id);
    }
    const settings = await readProfileSettingsFromDb(activeProfile.id);
    const pendingOverride = latestPendingSettings.get(activeProfile.id);

    return {
      profiles: existing,
      activeProfile,
      settings: pendingOverride ? pendingOverride.settings : settings,
    };
  };

  activeInitPromise = runInit().finally(() => {
    activeInitPromise = null;
  });
  return activeInitPromise;
}

/**
 * Reads existing local profiles & active settings without seeding a default profile
 * on an empty database so first-run onboarding can offer Sign In vs. Create Profile.
 */
export async function loadInitialStorageState(): Promise<InitializedStorageState | null> {
  await pendingSettingsWrite.catch(() => {});
  const existing = await listProfiles();
  if (existing.length === 0) {
    return null;
  }

  const storedId = getStoredActiveProfileId();
  const firstProfile = existing[0];
  if (!firstProfile) {
    return null;
  }
  const activeProfile = existing.find((p) => p.id === storedId) ?? firstProfile;
  if (activeProfile.id !== storedId) {
    setStoredActiveProfileId(activeProfile.id);
  }
  const settings = await readProfileSettingsFromDb(activeProfile.id);
  const pendingOverride = latestPendingSettings.get(activeProfile.id);

  return {
    profiles: existing,
    activeProfile,
    settings: pendingOverride ? pendingOverride.settings : settings,
  };
}

function normalizeLoadedSave<TPayload = unknown>(
  envelope: SaveEnvelope<TPayload>,
): SaveEnvelope<TPayload> {
  return {
    ...envelope,
    baseRevision: envelope.baseRevision ?? 0,
    dirty: envelope.dirty ?? false,
    deleted: envelope.deleted ?? false,
    clientUpdatedAt: envelope.clientUpdatedAt ?? envelope.updatedAt,
  };
}

export async function getRawSave<TPayload = unknown>(
  profileId: string,
  gameId: string,
  slot: string,
): Promise<SaveEnvelope<TPayload> | null> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_SAVES, 'readonly');
    const raw: unknown = await requestToPromise(
      tx.objectStore(STORE_SAVES).get([profileId, gameId, slot]),
      'Failed to read raw save slot.',
    );
    return isSaveEnvelope(raw) ? normalizeLoadedSave(raw as SaveEnvelope<TPayload>) : null;
  });
}

export async function getSave<TPayload = unknown>(
  profileId: string,
  gameId: string,
  slot: string,
): Promise<SaveEnvelope<TPayload> | null> {
  const raw = await getRawSave<TPayload>(profileId, gameId, slot);
  if (!raw || raw.deleted) {
    return null;
  }
  return raw;
}

export async function putSave<TPayload = unknown>(envelope: SaveEnvelope<TPayload>): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction([STORE_PROFILES, STORE_SAVES], 'readwrite');
    const [profileRaw, existingRaw] = await Promise.all([
      requestToPromise(
        tx.objectStore(STORE_PROFILES).get(envelope.profileId),
        'Read profile for putSave.',
      ),
      requestToPromise(
        tx.objectStore(STORE_SAVES).get([envelope.profileId, envelope.gameId, envelope.slot]),
        'Read existing save for putSave.',
      ),
    ]);

    const isLinked =
      isProfile(profileRaw) &&
      Boolean(profileRaw.remoteProfileId) &&
      !isDeviceLocalSlot(envelope.slot);
    const existing = isSaveEnvelope(existingRaw) ? existingRaw : null;

    const enriched: SaveEnvelope<TPayload> = {
      ...envelope,
      baseRevision: envelope.baseRevision ?? existing?.baseRevision ?? 0,
      dirty:
        envelope.dirty ??
        (!isDeviceLocalSlot(envelope.slot) && (isLinked || existing?.dirty === true)),
      deleted: envelope.deleted ?? false,
      clientUpdatedAt: envelope.clientUpdatedAt ?? envelope.updatedAt,
    };

    tx.objectStore(STORE_SAVES).put(enriched);
    await transactionDone(tx, 'Save game');
  });
}

export async function putSyncedSave<TPayload = unknown>(
  envelope: SaveEnvelope<TPayload>,
): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction(STORE_SAVES, 'readwrite');
    tx.objectStore(STORE_SAVES).put({
      ...envelope,
      baseRevision: envelope.baseRevision ?? 0,
      dirty: envelope.dirty ?? false,
      deleted: envelope.deleted ?? false,
      clientUpdatedAt: envelope.clientUpdatedAt ?? envelope.updatedAt,
    });
    await transactionDone(tx, 'Store synced save');
  });
}

export interface PushedSaveSnapshot {
  readonly schemaVersion: number;
  readonly updatedAt: string;
  readonly clientUpdatedAt: string;
  readonly deleted: boolean;
  readonly payload: unknown;
  readonly summary?: SaveEnvelope['summary'];
}

/**
 * Atomically records a server-acknowledged save push while preserving any newer
 * local edit made while the HTTP request was in flight.
 */
export async function acknowledgePushedSave(
  profileId: string,
  gameId: string,
  slot: string,
  pushedSnapshot: PushedSaveSnapshot,
  serverSave: CloudSaveRecord,
): Promise<{ readonly preservedNewerLocalEdit: boolean }> {
  return withDb(async (db) => {
    const tx = db.transaction([STORE_SAVES, STORE_SYNC_CONFLICTS], 'readwrite');
    const savesStore = tx.objectStore(STORE_SAVES);
    const conflictsStore = tx.objectStore(STORE_SYNC_CONFLICTS);

    const existingRaw: unknown = await requestToPromise(
      savesStore.get([profileId, gameId, slot]),
      'Read current save for push acknowledgement.',
    );
    const existing = isSaveEnvelope(existingRaw) ? normalizeLoadedSave(existingRaw) : null;

    const existingClientUpdatedAt = existing
      ? (existing.clientUpdatedAt ?? existing.updatedAt)
      : null;
    const hasNewerLocalEdit =
      existing !== null &&
      (existingClientUpdatedAt !== pushedSnapshot.clientUpdatedAt ||
        Boolean(existing.deleted) !== Boolean(pushedSnapshot.deleted) ||
        (!existing.deleted && existing.payload !== pushedSnapshot.payload));

    if (hasNewerLocalEdit && existing) {
      savesStore.put({
        ...existing,
        baseRevision: Math.max(existing.baseRevision ?? 0, serverSave.revision),
        dirty: true,
      });
      conflictsStore.delete([profileId, gameId, slot]);
      await transactionDone(tx, 'Preserve newer local edit after push');
      return { preservedNewerLocalEdit: true };
    }

    const baseEnvelope = existing ?? {
      schemaVersion: pushedSnapshot.schemaVersion,
      profileId,
      gameId,
      slot,
      updatedAt: pushedSnapshot.updatedAt,
      summary: pushedSnapshot.summary,
      payload: pushedSnapshot.payload,
    };

    savesStore.put({
      ...baseEnvelope,
      baseRevision: serverSave.revision,
      dirty: false,
      deleted: serverSave.deleted,
      payload: serverSave.deleted ? null : baseEnvelope.payload,
      clientUpdatedAt: serverSave.clientUpdatedAt,
    });
    conflictsStore.delete([profileId, gameId, slot]);
    await transactionDone(tx, 'Acknowledge pushed save');
    return { preservedNewerLocalEdit: false };
  });
}

/**
 * Atomically applies a remote save snapshot only if no local unsynced edits exist
 * and the remote revision is strictly newer than the locally stored baseRevision.
 */
export async function applyRemoteSaveIfNewer(
  profileId: string,
  serverSave: CloudSaveRecord,
  labelFormatter: (slot: string, existingLabel?: string) => string | undefined,
): Promise<{ readonly applied: boolean; readonly deleted: boolean }> {
  return withDb(async (db) => {
    const tx = db.transaction([STORE_SAVES, STORE_SYNC_CONFLICTS], 'readwrite');
    const savesStore = tx.objectStore(STORE_SAVES);
    const conflictsStore = tx.objectStore(STORE_SYNC_CONFLICTS);

    const existingRaw: unknown = await requestToPromise(
      savesStore.get([profileId, serverSave.gameId, serverSave.slot]),
      'Read local save before applying remote snapshot.',
    );
    const localSave = isSaveEnvelope(existingRaw) ? normalizeLoadedSave(existingRaw) : null;

    if (localSave && localSave.dirty) {
      await transactionDone(tx, 'Skip remote save over dirty local save');
      return { applied: false, deleted: false };
    }
    if (localSave && (localSave.baseRevision ?? 0) >= serverSave.revision) {
      await transactionDone(tx, 'Skip already-applied remote save revision');
      return { applied: false, deleted: false };
    }

    const label = labelFormatter(serverSave.slot, localSave?.summary?.label);
    savesStore.put({
      schemaVersion: serverSave.schemaVersion,
      profileId,
      gameId: serverSave.gameId,
      slot: serverSave.slot,
      updatedAt: serverSave.updatedAt,
      clientUpdatedAt: serverSave.clientUpdatedAt,
      baseRevision: serverSave.revision,
      dirty: false,
      deleted: serverSave.deleted,
      summary: {
        elapsedMs: serverSave.deleted ? 0 : serverSave.elapsedMs,
        ...(label !== undefined ? { label } : {}),
        puzzleId: serverSave.puzzleId,
        completed: serverSave.deleted ? false : serverSave.completed,
        filledCells: serverSave.deleted ? 0 : serverSave.filledCells,
      },
      payload: serverSave.deleted ? null : serverSave.payload,
    });
    conflictsStore.delete([profileId, serverSave.gameId, serverSave.slot]);
    await transactionDone(tx, 'Apply newer remote save');

    if (serverSave.deleted) {
      return { applied: Boolean(localSave && !localSave.deleted), deleted: true };
    }
    return { applied: true, deleted: false };
  });
}

export async function purgeSaveSlot(
  profileId: string,
  gameId: string,
  slot: string,
): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction(STORE_SAVES, 'readwrite');
    tx.objectStore(STORE_SAVES).delete([profileId, gameId, slot]);
    await transactionDone(tx, 'Purge save slot');
  });
}

export async function deleteSave(profileId: string, gameId: string, slot: string): Promise<void> {
  const nowIso = new Date().toISOString();
  await withDb(async (db) => {
    const tx = db.transaction([STORE_PROFILES, STORE_SAVES], 'readwrite');
    const savesStore = tx.objectStore(STORE_SAVES);
    const [profileRaw, existingRaw] = await Promise.all([
      requestToPromise(
        tx.objectStore(STORE_PROFILES).get(profileId),
        'Read profile for deleteSave.',
      ),
      requestToPromise(savesStore.get([profileId, gameId, slot]), 'Read save for deleteSave.'),
    ]);

    const isLinked =
      isProfile(profileRaw) && Boolean(profileRaw.remoteProfileId) && !isDeviceLocalSlot(slot);
    if (isLinked && isSaveEnvelope(existingRaw)) {
      const existing = existingRaw;
      const tombstone: SaveEnvelope = {
        schemaVersion: existing.schemaVersion,
        profileId,
        gameId,
        slot,
        updatedAt: nowIso,
        clientUpdatedAt: nowIso,
        baseRevision: existing.baseRevision ?? 0,
        dirty: true,
        deleted: true,
        summary: {
          puzzleId: existing.summary?.puzzleId ?? '',
          completed: false,
          elapsedMs: 0,
          filledCells: 0,
        },
        payload: existing.payload,
      };
      savesStore.put(tombstone);
    } else {
      savesStore.delete([profileId, gameId, slot]);
    }

    await transactionDone(tx, 'Delete save slot');
  });
}

export async function listSavesForProfileGame(
  profileId: string,
  gameId: string,
): Promise<SaveEnvelope[]> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_SAVES, 'readonly');
    const index = tx.objectStore(STORE_SAVES).index('by_profile_game');
    const raw = (await requestToPromise(
      index.getAll([profileId, gameId]),
      'Failed to list save slots.',
    )) as unknown[];
    return raw
      .filter(isSaveEnvelope)
      .map((s) => normalizeLoadedSave(s))
      .filter((s) => !s.deleted);
  });
}

export async function listAllSavesForProfile(profileId: string): Promise<SaveEnvelope[]> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_SAVES, 'readonly');
    const raw = (await requestToPromise(
      tx.objectStore(STORE_SAVES).index('by_profile').getAll(profileId),
      'Failed to list all profile saves.',
    )) as unknown[];
    return raw.filter(isSaveEnvelope).map((s) => normalizeLoadedSave(s));
  });
}

export async function getStats<TStats = unknown>(
  profileId: string,
  gameId: string,
): Promise<GameStatsRecord<TStats> | null> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_STATS, 'readonly');
    const raw: unknown = await requestToPromise(
      tx.objectStore(STORE_STATS).get([profileId, gameId]),
      'Failed to read game stats.',
    );
    return isGameStatsRecord(raw) ? (raw as GameStatsRecord<TStats>) : null;
  });
}

export async function putStats<TStats = unknown>(record: GameStatsRecord<TStats>): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction(STORE_STATS, 'readwrite');
    tx.objectStore(STORE_STATS).put(record);
    await transactionDone(tx, 'Save game stats');
  });
}

export async function putCompletedPuzzle(record: CompletedPuzzleRecord): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction(STORE_COMPLETED, 'readwrite');
    tx.objectStore(STORE_COMPLETED).put(record);
    await transactionDone(tx, 'Record completed puzzle');
  });
}

export async function listCompletedPuzzles(
  profileId: string,
  gameId: string,
): Promise<CompletedPuzzleRecord[]> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_COMPLETED, 'readonly');
    const index = tx.objectStore(STORE_COMPLETED).index('by_profile_game');
    const raw = (await requestToPromise(
      index.getAll([profileId, gameId]),
      'Failed to list completed puzzles.',
    )) as unknown[];
    return raw.filter(isCompletedPuzzleRecord);
  });
}

export async function getCachedPuzzle<TPuzzle = unknown>(
  gameId: string,
  cacheKey: string,
): Promise<TPuzzle | null> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_DAILY_PUZZLES, 'readonly');
    const raw: unknown = await requestToPromise(
      tx.objectStore(STORE_DAILY_PUZZLES).get([gameId, cacheKey]),
      'Failed to read cached puzzle.',
    );
    return isCachedPuzzleEntry(raw) ? (raw.puzzle as TPuzzle) : null;
  });
}

export async function putCachedPuzzle<TPuzzle = unknown>(
  gameId: string,
  cacheKey: string,
  puzzle: TPuzzle,
): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction(STORE_DAILY_PUZZLES, 'readwrite');
    const entry: CachedPuzzleEntry<TPuzzle> = {
      gameId,
      cacheKey,
      cachedAt: new Date().toISOString(),
      puzzle,
    };
    tx.objectStore(STORE_DAILY_PUZZLES).put(entry);
    await transactionDone(tx, 'Cache puzzle record');
  });
}

export async function putServerBankPuzzles(
  difficulty: 'easy' | 'medium' | 'hard',
  items: readonly ServerBankPuzzleRecord[],
  nextSeq: number,
): Promise<void> {
  const now = new Date().toISOString();
  await withDb(async (db) => {
    const tx = db.transaction([STORE_SERVER_PUZZLE_BANK, STORE_SERVER_SYNC_META], 'readwrite');
    const bankStore = tx.objectStore(STORE_SERVER_PUZZLE_BANK);
    for (const item of items) {
      bankStore.put({
        ...item,
        difficulty,
        cachedAt: item.cachedAt ?? now,
      });
    }
    const meta: ServerSyncMetaRecord = {
      difficulty,
      lastSeq: nextSeq,
      lastSyncedAt: now,
    };
    tx.objectStore(STORE_SERVER_SYNC_META).put(meta);
    await transactionDone(tx, 'Store server puzzle bank batch');
  });
}

export async function listServerBankPuzzles<TPuzzle = ServerBankPuzzleRecord>(
  difficulty: 'easy' | 'medium' | 'hard',
): Promise<TPuzzle[]> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_SERVER_PUZZLE_BANK, 'readonly');
    const index = tx.objectStore(STORE_SERVER_PUZZLE_BANK).index('by_difficulty_seq');
    const range = IDBKeyRange.bound([difficulty, 0], [difficulty, Number.MAX_SAFE_INTEGER]);
    const raw = (await requestToPromise(
      index.getAll(range),
      'Failed to list cached server bank puzzles.',
    )) as unknown[];
    return raw.filter(isRecord) as unknown as TPuzzle[];
  });
}

export async function getServerSyncMeta(
  difficulty: 'easy' | 'medium' | 'hard',
): Promise<ServerSyncMetaRecord | null> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_SERVER_SYNC_META, 'readonly');
    const raw: unknown = await requestToPromise(
      tx.objectStore(STORE_SERVER_SYNC_META).get(difficulty),
      'Failed to read server sync metadata.',
    );
    if (
      isRecord(raw) &&
      typeof raw.lastSeq === 'number' &&
      isNonEmptyString(raw.lastSyncedAt) &&
      (raw.difficulty === 'easy' || raw.difficulty === 'medium' || raw.difficulty === 'hard')
    ) {
      return raw as unknown as ServerSyncMetaRecord;
    }
    return null;
  });
}

export async function countServerBankPuzzles(): Promise<{
  readonly total: number;
  readonly easy: number;
  readonly medium: number;
  readonly hard: number;
}> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_SERVER_PUZZLE_BANK, 'readonly');
    const index = tx.objectStore(STORE_SERVER_PUZZLE_BANK).index('by_difficulty');
    const [easy, medium, hard] = await Promise.all([
      requestToPromise(index.count('easy'), 'Count easy server puzzles'),
      requestToPromise(index.count('medium'), 'Count medium server puzzles'),
      requestToPromise(index.count('hard'), 'Count hard server puzzles'),
    ]);
    return {
      total: easy + medium + hard,
      easy,
      medium,
      hard,
    };
  });
}

export async function upsertPuzzleRecord(
  record: PuzzleRecordLogEntry,
  options?: { readonly dirty?: boolean },
): Promise<PuzzleRecordLogEntry> {
  return withDb(async (db) => {
    const tx = db.transaction([STORE_PROFILES, STORE_PUZZLE_RECORDS, STORE_COMPLETED], 'readwrite');
    const recordsStore = tx.objectStore(STORE_PUZZLE_RECORDS);
    const [profileRaw, existingRaw] = await Promise.all([
      requestToPromise(
        tx.objectStore(STORE_PROFILES).get(record.profileId),
        'Read profile for puzzle record.',
      ),
      requestToPromise(
        recordsStore.get([record.profileId, record.gameId, record.puzzleId]),
        'Read existing puzzle record.',
      ),
    ]);

    const existing = isPuzzleRecordRow(existingRaw) ? existingRaw : null;
    const merged = existing ? mergePuzzleRecord(stripPuzzleRecordDirty(existing), record) : record;
    const isLinked = isProfile(profileRaw) && Boolean(profileRaw.remoteProfileId);
    const dirtyBit: 0 | 1 =
      options?.dirty !== undefined
        ? options.dirty
          ? 1
          : 0
        : isLinked || existing?.dirty === 1
          ? 1
          : 0;

    recordsStore.put({ ...merged, dirty: dirtyBit } satisfies StoredPuzzleRecordRow);

    if (merged.status === 'completed' && merged.completedAt) {
      const completedEntry: CompletedPuzzleRecord = {
        profileId: merged.profileId,
        gameId: merged.gameId,
        puzzleId: merged.puzzleId,
        difficulty: merged.difficulty,
        mode: merged.mode,
        ...(merged.dailyDate ? { dailyDate: merged.dailyDate } : {}),
        completedAt: merged.completedAt,
        elapsedMs: merged.elapsedMs,
        hintsUsed: merged.hintsUsed,
      };
      tx.objectStore(STORE_COMPLETED).put(completedEntry);
    }

    await transactionDone(tx, 'Upsert puzzle record');
    return merged;
  });
}

export async function listPuzzleRecords(
  profileId: string,
  gameId?: string,
): Promise<PuzzleRecordLogEntry[]> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_PUZZLE_RECORDS, 'readonly');
    const store = tx.objectStore(STORE_PUZZLE_RECORDS);
    const raw = (await requestToPromise(
      gameId
        ? store.index('by_profile_game').getAll([profileId, gameId])
        : store.index('by_profile').getAll(profileId),
      'Failed to list puzzle records.',
    )) as unknown[];
    return raw.filter(isPuzzleRecordRow).map(stripPuzzleRecordDirty);
  });
}

export async function listDirtyPuzzleRecords(profileId: string): Promise<PuzzleRecordLogEntry[]> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_PUZZLE_RECORDS, 'readonly');
    const index = tx.objectStore(STORE_PUZZLE_RECORDS).index('by_profile_dirty');
    const raw = (await requestToPromise(
      index.getAll(IDBKeyRange.only([profileId, 1])),
      'Failed to list dirty puzzle records.',
    )) as unknown[];
    return raw.filter(isPuzzleRecordRow).map(stripPuzzleRecordDirty);
  });
}

export async function markPuzzleRecordsSynced(
  profileId: string,
  canonicalRecords: readonly PuzzleRecordLogEntry[],
): Promise<void> {
  if (canonicalRecords.length === 0) {
    return;
  }
  await withDb(async (db) => {
    const tx = db.transaction([STORE_PUZZLE_RECORDS, STORE_COMPLETED], 'readwrite');
    const recordsStore = tx.objectStore(STORE_PUZZLE_RECORDS);
    const completedStore = tx.objectStore(STORE_COMPLETED);

    for (const incoming of canonicalRecords) {
      const normalized: PuzzleRecordLogEntry = {
        ...incoming,
        profileId,
      };
      const existingRaw: unknown = await requestToPromise(
        recordsStore.get([profileId, normalized.gameId, normalized.puzzleId]),
        'Read existing puzzle record during markSynced.',
      );
      const existing = isPuzzleRecordRow(existingRaw) ? existingRaw : null;
      const merged = existing
        ? mergePuzzleRecord(stripPuzzleRecordDirty(existing), normalized)
        : normalized;

      recordsStore.put({ ...merged, dirty: 0 } satisfies StoredPuzzleRecordRow);

      if (merged.status === 'completed' && merged.completedAt) {
        completedStore.put({
          profileId,
          gameId: merged.gameId,
          puzzleId: merged.puzzleId,
          difficulty: merged.difficulty,
          mode: merged.mode,
          ...(merged.dailyDate ? { dailyDate: merged.dailyDate } : {}),
          completedAt: merged.completedAt,
          elapsedMs: merged.elapsedMs,
          hintsUsed: merged.hintsUsed,
        } satisfies CompletedPuzzleRecord);
      }
    }

    await transactionDone(tx, 'Mark puzzle records synced');
  });
}

export async function listSyncConflicts(profileId: string): Promise<SaveSyncConflict[]> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_SYNC_CONFLICTS, 'readonly');
    const raw = (await requestToPromise(
      tx.objectStore(STORE_SYNC_CONFLICTS).index('by_profile').getAll(profileId),
      'Failed to list sync conflicts.',
    )) as unknown[];
    return raw.filter(isSaveSyncConflict);
  });
}

export async function putSyncConflict(conflict: SaveSyncConflict): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction(STORE_SYNC_CONFLICTS, 'readwrite');
    tx.objectStore(STORE_SYNC_CONFLICTS).put(conflict);
    await transactionDone(tx, 'Store sync conflict');
  });
}

export async function deleteSyncConflict(
  profileId: string,
  gameId: string,
  slot: string,
): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction(STORE_SYNC_CONFLICTS, 'readwrite');
    tx.objectStore(STORE_SYNC_CONFLICTS).delete([profileId, gameId, slot]);
    await transactionDone(tx, 'Delete sync conflict');
  });
}

export async function getProfileSyncState(
  profileId: string,
): Promise<ProfileSyncStateRecord | null> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_PROFILE_SYNC_STATE, 'readonly');
    const raw: unknown = await requestToPromise(
      tx.objectStore(STORE_PROFILE_SYNC_STATE).get(profileId),
      'Failed to read profile sync state.',
    );
    if (
      isRecord(raw) &&
      isNonEmptyString(raw.profileId) &&
      typeof raw.preferencesDirty === 'boolean'
    ) {
      return raw as unknown as ProfileSyncStateRecord;
    }
    return null;
  });
}

export async function putProfileSyncState(state: ProfileSyncStateRecord): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction(STORE_PROFILE_SYNC_STATE, 'readwrite');
    tx.objectStore(STORE_PROFILE_SYNC_STATE).put(state);
    await transactionDone(tx, 'Save profile sync state');
  });
}

function isPendingLeaderboardSubmission(value: unknown): value is PendingLeaderboardSubmission {
  if (!isRecord(value) || !isRecord(value.payload)) {
    return false;
  }
  const p = value.payload;
  const hasPayloadData =
    isNonEmptyString(p.solutionGrid) ||
    (Array.isArray(p.guesses) && p.guesses.length > 0) ||
    (Array.isArray(p.foundSelections) && p.foundSelections.length > 0) ||
    (Array.isArray(p.submissions) && p.submissions.length > 0) ||
    (Array.isArray(p.grid) && p.grid.length > 0) ||
    (Array.isArray(p.revealed) && p.revealed.length > 0) ||
    (Array.isArray(p.crowns) && p.crowns.length > 0);
  return (
    isNonEmptyString(value.localProfileId) &&
    isNonEmptyString(value.gameId) &&
    isNonEmptyString(value.puzzleId) &&
    isNonEmptyString(value.remoteProfileId) &&
    isNonEmptyString(value.queuedAt) &&
    isNonEmptyString(p.puzzleId) &&
    hasPayloadData
  );
}

export async function putPendingLeaderboardSubmission(
  entry: PendingLeaderboardSubmission,
): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction(STORE_LEADERBOARD_OUTBOX, 'readwrite');
    tx.objectStore(STORE_LEADERBOARD_OUTBOX).put(entry);
    await transactionDone(tx, 'Queue leaderboard submission');
  });
}

export async function listPendingLeaderboardSubmissions(
  localProfileId: string,
): Promise<PendingLeaderboardSubmission[]> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_LEADERBOARD_OUTBOX, 'readonly');
    const raw = (await requestToPromise(
      tx.objectStore(STORE_LEADERBOARD_OUTBOX).index('by_local_profile').getAll(localProfileId),
      'Failed to list pending leaderboard submissions.',
    )) as unknown[];
    return raw.filter(isPendingLeaderboardSubmission);
  });
}

export async function deletePendingLeaderboardSubmission(
  localProfileId: string,
  gameId: string,
  puzzleId: string,
): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction(STORE_LEADERBOARD_OUTBOX, 'readwrite');
    tx.objectStore(STORE_LEADERBOARD_OUTBOX).delete([localProfileId, gameId, puzzleId]);
    await transactionDone(tx, 'Delete leaderboard submission');
  });
}

const pendingSaveOps = new Set<Promise<unknown>>();
const saveChangeListeners = new Set<(profileId: string, gameId: string, slot: string) => void>();

function trackSaveMutation<T>(
  profileId: string,
  gameId: string,
  slot: string,
  op: Promise<T>,
): Promise<T> {
  pendingSaveOps.add(op);
  void op
    .then(() => {
      for (const listener of saveChangeListeners) {
        try {
          listener(profileId, gameId, slot);
        } catch {
          // Listener errors must never disrupt persistence.
        }
      }
    })
    .catch(() => {})
    .finally(() => {
      pendingSaveOps.delete(op);
    });
  return op;
}

export async function flushPendingSaves(): Promise<void> {
  while (pendingSaveOps.size > 0) {
    await Promise.allSettled([...pendingSaveOps]);
  }
}

export function subscribeSaveChanges(
  listener: (profileId: string, gameId: string, slot: string) => void,
): () => void {
  saveChangeListeners.add(listener);
  return () => {
    saveChangeListeners.delete(listener);
  };
}

export function createGameStorageService(profileId: string, gameId: string): GameStorageService {
  return {
    loadSave: <TPayload = unknown>(slot: string) => getSave<TPayload>(profileId, gameId, slot),
    saveGame: <TPayload = unknown>(envelope: SaveEnvelope<TPayload>) =>
      trackSaveMutation(
        profileId,
        gameId,
        envelope.slot,
        putSave({
          ...envelope,
          profileId,
          gameId,
        }),
      ),
    deleteSave: (slot: string) =>
      trackSaveMutation(profileId, gameId, slot, deleteSave(profileId, gameId, slot)),
    listSaves: () => listSavesForProfileGame(profileId, gameId),
    loadStats: <TStats = unknown>() => getStats<TStats>(profileId, gameId),
    saveStats: <TStats = unknown>(record: GameStatsRecord<TStats>) =>
      putStats({
        ...record,
        profileId,
        gameId,
      }),
    recordCompletedPuzzle: (record: CompletedPuzzleRecord) =>
      putCompletedPuzzle({
        ...record,
        profileId,
        gameId,
      }),
    listCompletedPuzzles: () => listCompletedPuzzles(profileId, gameId),
    loadCachedPuzzle: <TPuzzle = unknown>(cacheKey: string) =>
      getCachedPuzzle<TPuzzle>(gameId, cacheKey),
    saveCachedPuzzle: <TPuzzle = unknown>(cacheKey: string, puzzle: TPuzzle) =>
      putCachedPuzzle<TPuzzle>(gameId, cacheKey, puzzle),
  };
}

export async function exportAllData(): Promise<string> {
  const data = await withDb(async (db) => {
    const tx = db.transaction([...ALL_STORES], 'readonly');
    const [profilesRaw, settingsRaw, savesRaw, statsRaw, completedRaw] = await Promise.all([
      requestToPromise(tx.objectStore(STORE_PROFILES).getAll(), 'Export profiles'),
      requestToPromise(tx.objectStore(STORE_SETTINGS).getAll(), 'Export settings'),
      requestToPromise(tx.objectStore(STORE_SAVES).getAll(), 'Export saves'),
      requestToPromise(tx.objectStore(STORE_STATS).getAll(), 'Export stats'),
      requestToPromise(tx.objectStore(STORE_COMPLETED).getAll(), 'Export completed puzzles'),
    ]);

    return {
      profiles: (profilesRaw as unknown[]).filter(isProfile),
      settings: (settingsRaw as unknown[]).filter(isStoredProfileSettingsRecord),
      saves: (savesRaw as unknown[]).filter(isSaveEnvelope).filter((s) => !s.deleted),
      stats: (statsRaw as unknown[]).filter(isGameStatsRecord),
      completedPuzzles: (completedRaw as unknown[]).filter(isCompletedPuzzleRecord),
    };
  });

  const bundle: HearthsideExportBundle = {
    app: APP_DISPLAY_NAME,
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data,
  };
  return JSON.stringify(bundle, null, 2);
}

export function validateImportBundle(raw: unknown): HearthsideExportBundle {
  if (!isRecord(raw)) {
    throw new Error('Import file must be a JSON object.');
  }
  if (raw.app !== APP_DISPLAY_NAME) {
    throw new Error(`Unsupported export app identifier; expected "${APP_DISPLAY_NAME}".`);
  }
  if (raw.schemaVersion !== EXPORT_SCHEMA_VERSION) {
    throw new Error(`Unsupported backup schemaVersion "${String(raw.schemaVersion)}".`);
  }
  if (!isNonEmptyString(raw.exportedAt)) {
    throw new Error('Import bundle is missing exportedAt timestamp.');
  }
  if (!isRecord(raw.data)) {
    throw new Error('Import bundle is missing data payload.');
  }

  const { profiles, settings, saves, stats, completedPuzzles } = raw.data;
  if (
    !Array.isArray(profiles) ||
    !Array.isArray(settings) ||
    !Array.isArray(saves) ||
    !Array.isArray(stats) ||
    !Array.isArray(completedPuzzles)
  ) {
    throw new Error('Import data must include array collections for all stores.');
  }
  if (profiles.length === 0) {
    throw new Error('Import backup must include at least one profile.');
  }

  const profileIds = new Set<string>();
  const validatedProfiles: Profile[] = [];
  for (const item of profiles) {
    if (!isProfile(item)) {
      throw new Error('Import backup contains an invalid profile record.');
    }
    if (profileIds.has(item.id)) {
      throw new Error(`Import backup contains duplicate profile id "${item.id}".`);
    }
    profileIds.add(item.id);
    validatedProfiles.push(item);
  }

  const seenSettings = new Set<string>();
  const validatedSettings: StoredProfileSettingsRecord[] = [];
  for (const item of settings) {
    if (!isStoredProfileSettingsRecord(item) || !profileIds.has(item.profileId)) {
      throw new Error('Import backup contains an invalid settings record.');
    }
    if (seenSettings.has(item.profileId)) {
      throw new Error(`Duplicate settings entry for profile "${item.profileId}".`);
    }
    seenSettings.add(item.profileId);
    validatedSettings.push({
      profileId: item.profileId,
      settings: normalizeProfileSettings(item.settings),
    });
  }

  const validatedSaves: SaveEnvelope[] = [];
  for (const item of saves) {
    if (!isSaveEnvelope(item) || !profileIds.has(item.profileId)) {
      throw new Error('Import backup contains an invalid game save record.');
    }
    validatedSaves.push(item);
  }

  const validatedStats: GameStatsRecord[] = [];
  for (const item of stats) {
    if (!isGameStatsRecord(item) || !profileIds.has(item.profileId)) {
      throw new Error('Import backup contains an invalid stats record.');
    }
    validatedStats.push(item);
  }

  const validatedCompleted: CompletedPuzzleRecord[] = [];
  for (const item of completedPuzzles) {
    if (!isCompletedPuzzleRecord(item) || !profileIds.has(item.profileId)) {
      throw new Error('Import backup contains an invalid completed puzzle record.');
    }
    validatedCompleted.push(item);
  }

  return {
    app: APP_DISPLAY_NAME,
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: raw.exportedAt,
    data: {
      profiles: validatedProfiles,
      settings: validatedSettings,
      saves: validatedSaves,
      stats: validatedStats,
      completedPuzzles: validatedCompleted,
    },
  };
}

export async function importAllData(json: string): Promise<HearthsideExportBundle> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch {
    throw new Error('Selected file is not valid JSON.');
  }

  const bundle = validateImportBundle(parsed);

  await withDb(async (db) => {
    const tx = db.transaction([...ALL_STORES], 'readwrite');
    for (const storeName of ALL_STORES) {
      tx.objectStore(storeName).clear();
    }

    const profilesStore = tx.objectStore(STORE_PROFILES);
    for (const profile of bundle.data.profiles) {
      profilesStore.put(profile);
    }

    const settingsStore = tx.objectStore(STORE_SETTINGS);
    for (const setting of bundle.data.settings) {
      settingsStore.put(setting);
    }

    const savesStore = tx.objectStore(STORE_SAVES);
    for (const save of bundle.data.saves) {
      savesStore.put(save);
    }

    const statsStore = tx.objectStore(STORE_STATS);
    for (const stat of bundle.data.stats) {
      statsStore.put(stat);
    }

    const completedStore = tx.objectStore(STORE_COMPLETED);
    for (const completed of bundle.data.completedPuzzles) {
      completedStore.put(completed);
    }

    await transactionDone(tx, 'Import Hearthside backup');
  });

  const currentActive = getStoredActiveProfileId();
  const firstImported = bundle.data.profiles[0];
  if (firstImported && !bundle.data.profiles.some((p) => p.id === currentActive)) {
    setStoredActiveProfileId(firstImported.id);
  }

  return bundle;
}

export function isGuestModeEnabled(): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return false;
  }
  try {
    return window.localStorage.getItem(GUEST_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setGuestModeEnabled(enabled: boolean): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return;
  }
  try {
    if (enabled) {
      window.localStorage.setItem(GUEST_MODE_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(GUEST_MODE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage restrictions.
  }
}

export function profileFromRemoteUser(user: RemoteUser): Profile {
  const avatarId: AvatarId = isAvatarId(user.presetAvatarId) ? user.presetAvatarId : 'fox';
  const accentColor: ProfileAccentId = isProfileAccentId(user.accent) ? user.accent : 'terracotta';
  return {
    id: user.id,
    name: user.nickname,
    avatarId,
    accentColor,
    createdAt: user.createdAt,
    email: user.email,
    role: user.role,
    status: user.status,
    isChild: user.isChild,
    avatarSource: user.avatarSource,
    ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    remoteProfileId: user.id,
  };
}

export async function saveCachedMe(user: RemoteUser): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction([STORE_CACHED_AUTH], 'readwrite');
    tx.objectStore(STORE_CACHED_AUTH).put({
      key: CACHED_ME_KEY,
      user,
      cachedAt: new Date().toISOString(),
    });
    await transactionDone(tx, 'saveCachedMe');
  });
}

export async function loadCachedMe(): Promise<RemoteUser | null> {
  return withDb(async (db) => {
    const tx = db.transaction([STORE_CACHED_AUTH], 'readonly');
    const row = (await requestToPromise(
      tx.objectStore(STORE_CACHED_AUTH).get(CACHED_ME_KEY),
      'Failed to read cached auth profile.',
    )) as { readonly key: string; readonly user?: RemoteUser } | undefined;
    await transactionDone(tx, 'loadCachedMe');
    return row?.user ?? null;
  });
}

export async function clearCachedMe(): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction([STORE_CACHED_AUTH], 'readwrite');
    tx.objectStore(STORE_CACHED_AUTH).delete(CACHED_ME_KEY);
    await transactionDone(tx, 'clearCachedMe');
  });
}

export async function ensureUserProfile(profile: Profile): Promise<ProfileSettings> {
  const settings = await withDb(async (db) => {
    const tx = db.transaction([STORE_PROFILES, STORE_SETTINGS], 'readwrite');
    const profilesStore = tx.objectStore(STORE_PROFILES);
    const settingsStore = tx.objectStore(STORE_SETTINGS);

    profilesStore.put(profile);
    const existingSettings = (await requestToPromise(
      settingsStore.get(profile.id),
      'Failed to load user settings.',
    )) as StoredProfileSettingsRecord | undefined;

    const resolvedSettings = existingSettings?.settings
      ? existingSettings.settings
      : createDefaultProfileSettings(getSystemThemeMode());
    if (!existingSettings) {
      settingsStore.put({ profileId: profile.id, settings: resolvedSettings });
    }
    await transactionDone(tx, 'ensureUserProfile');
    return resolvedSettings;
  });
  setStoredActiveProfileId(profile.id);
  return settings;
}

export async function resetHearthsideDbForTests(): Promise<void> {
  await activeInitPromise?.catch(() => {});
  activeInitPromise = null;
  await pendingSettingsWrite.catch(() => {});
  pendingSettingsWrite = Promise.resolve();
  latestPendingSettings.clear();
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      window.localStorage.removeItem(ACTIVE_PROFILE_STORAGE_KEY);
    } catch {
      // Ignore cleanup errors.
    }
  }
  if (typeof globalThis.indexedDB === 'undefined') {
    return;
  }
  for (const db of openDbConnections) {
    db.close();
    openDbConnections.delete(db);
  }
  await new Promise<void>((resolve, reject) => {
    const req = globalThis.indexedDB.deleteDatabase(HEARTHSIDE_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Failed to delete hearthside-db.'));
    req.onblocked = () => resolve();
  });
}
