import 'fake-indexeddb/auto';
import { createDefaultProfileSettings } from '@hearthside/game-core';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PROFILE_NAME,
  HEARTHSIDE_DB_NAME,
  addRemoteProfileToDevice,
  countServerBankPuzzles,
  createGameStorageService,
  createProfile,
  deletePendingLeaderboardSubmission,
  deleteProfile,
  deleteSave,
  ensureInitialized,
  exportAllData,
  flushPendingSaves,
  getProfile,
  getProfileSettings,
  getProfileSyncState,
  getRawSave,
  getServerSyncMeta,
  importAllData,
  linkLocalProfileToHousehold,
  linkLocalProfileToRemote,
  listDirtyPuzzleRecords,
  listPendingLeaderboardSubmissions,
  listProfiles,
  listPuzzleRecords,
  listServerBankPuzzles,
  listSyncConflicts,
  putPendingLeaderboardSubmission,
  putServerBankPuzzles,
  putSyncConflict,
  resetHearthsideDbForTests,
  saveProfileSettings,
  subscribeSaveChanges,
  syncRemoteProfilesToLocal,
  unlinkLocalProfile,
  updateProfile,
} from './hearthsideDb';

describe('hearthsideDb storage layer', () => {
  afterEach(async () => {
    await resetHearthsideDbForTests();
  });

  it('seeds Player 1 on first launch with D21 defaults', async () => {
    const init = await ensureInitialized();
    expect(init.profiles).toHaveLength(1);
    expect(init.activeProfile.name).toBe(DEFAULT_PROFILE_NAME);
    expect(init.settings.sudoku).toEqual({
      flagDuplicateConflicts: true,
      flagWrongValues: false,
      highlightMatchingNotes: true,
    });
  });

  it('isolates settings, saves, stats, and completed puzzles per profile and cascades delete', async () => {
    const init = await ensureInitialized();
    const p1 = init.activeProfile;
    const p2 = await createProfile({
      name: 'Sam',
      avatarId: 'fox',
      accentColor: 'terracotta',
    });

    const p2Renamed = await updateProfile(p2.id, { name: 'Samantha' });
    expect(p2Renamed.name).toBe('Samantha');

    await saveProfileSettings(p2.id, {
      ...createDefaultProfileSettings('dark'),
      theme: 'warm-hearthside',
      sfxEnabled: false,
      sudoku: {
        flagDuplicateConflicts: true,
        flagWrongValues: true,
        highlightMatchingNotes: false,
      },
    });

    const p1Storage = createGameStorageService(p1.id, 'sudoku');
    const p2Storage = createGameStorageService(p2.id, 'sudoku');

    await p1Storage.saveGame({
      schemaVersion: 1,
      profileId: p1.id,
      gameId: 'sudoku',
      slot: 'easy',
      updatedAt: '2026-11-27T12:00:00.000Z',
      payload: { clues: 'p1-easy' },
    });
    await p2Storage.saveGame({
      schemaVersion: 1,
      profileId: p2.id,
      gameId: 'sudoku',
      slot: 'easy',
      updatedAt: '2026-11-27T12:01:00.000Z',
      payload: { clues: 'p2-easy' },
    });
    await p2Storage.saveStats({
      schemaVersion: 1,
      profileId: p2.id,
      gameId: 'sudoku',
      updatedAt: '2026-11-27T12:02:00.000Z',
      stats: { gamesWon: 3 },
    });
    await p2Storage.recordCompletedPuzzle({
      profileId: p2.id,
      gameId: 'sudoku',
      puzzleId: 'hs-easy-1',
      difficulty: 'easy',
      completedAt: '2026-11-27T12:03:00.000Z',
      elapsedMs: 42000,
      hintsUsed: 0,
    });

    expect((await p1Storage.loadSave<{ clues: string }>('easy'))?.payload.clues).toBe('p1-easy');
    expect((await p2Storage.loadSave<{ clues: string }>('easy'))?.payload.clues).toBe('p2-easy');
    expect((await p1Storage.loadStats()) ?? null).toBeNull();
    expect(await p2Storage.listCompletedPuzzles()).toHaveLength(1);

    await deleteProfile(p2.id);
    expect(await listProfiles()).toHaveLength(1);
    expect((await p2Storage.loadSave('easy')) ?? null).toBeNull();
    expect(await p2Storage.listCompletedPuzzles()).toHaveLength(0);

    // Deleting the last profile must fail cleanly.
    await expect(deleteProfile(p1.id)).rejects.toThrow(/last remaining/);
  });

  it('exports and imports all data losslessly while rejecting invalid backups safely', async () => {
    const init = await ensureInitialized();
    const p1 = init.activeProfile;
    const p2 = await createProfile({ name: 'Jamie', avatarId: 'owl', accentColor: 'forest' });

    const p2Settings = {
      ...createDefaultProfileSettings('dark'),
      theme: 'warm-hearthside' as const,
      sudoku: {
        flagDuplicateConflicts: false,
        flagWrongValues: true,
        highlightMatchingNotes: true,
      },
    };
    await saveProfileSettings(p2.id, p2Settings);

    const p2Storage = createGameStorageService(p2.id, 'sudoku');
    await p2Storage.saveGame({
      schemaVersion: 1,
      profileId: p2.id,
      gameId: 'sudoku',
      slot: 'daily',
      updatedAt: '2026-11-27T12:10:00.000Z',
      payload: { seed: 20261127 },
    });

    const exportedJson = await exportAllData();

    // Mutate local state, then ensure malformed imports do NOT overwrite existing data.
    await updateProfile(p1.id, { name: 'Player One Edited' });
    await expect(importAllData('{not json')).rejects.toThrow(/valid JSON/);
    await expect(
      importAllData(
        JSON.stringify({ app: 'OtherApp', schemaVersion: 1, exportedAt: 'x', data: {} }),
      ),
    ).rejects.toThrow(/Unsupported export app/);
    await expect(
      importAllData(
        JSON.stringify({
          app: 'Hearthside',
          schemaVersion: 1,
          exportedAt: '2026-11-27T12:00:00Z',
          data: { profiles: [], settings: [], saves: [], stats: [], completedPuzzles: [] },
        }),
      ),
    ).rejects.toThrow(/at least one profile/);

    const afterInvalidImport = await listProfiles();
    expect(afterInvalidImport.find((p) => p.id === p1.id)?.name).toBe('Player One Edited');

    // Now restore the valid exported backup.
    const imported = await importAllData(exportedJson);
    expect(imported.data.profiles).toHaveLength(2);
    expect((await listProfiles()).find((p) => p.id === p1.id)?.name).toBe(DEFAULT_PROFILE_NAME);
    expect(await getProfileSettings(p2.id)).toEqual(p2Settings);
    expect((await p2Storage.loadSave<{ seed: number }>('daily'))?.payload.seed).toBe(20261127);
  });

  it('caches and shares deterministic Daily puzzles across profiles in IndexedDB v2 store', async () => {
    const init = await ensureInitialized();
    const p1 = init.activeProfile;
    const p2 = await createProfile({ name: 'Sam', avatarId: 'fox', accentColor: 'terracotta' });

    const p1Storage = createGameStorageService(p1.id, 'sudoku');
    const p2Storage = createGameStorageService(p2.id, 'sudoku');

    const cacheKey = 'daily:2026-11-27:easy:0.1.0-dev';
    expect(await p1Storage.loadCachedPuzzle(cacheKey)).toBeNull();

    const record = { id: 'daily-1', seed: 123456, clues: '530...', solution: '534...' };
    await p1Storage.saveCachedPuzzle(cacheKey, record);

    expect(await p1Storage.loadCachedPuzzle(cacheKey)).toEqual(record);
    expect(await p2Storage.loadCachedPuzzle(cacheKey)).toEqual(record);
  });

  it('upgrades a v2 IndexedDB database to v3 non-destructively while adding server bank stores', async () => {
    // Seed a v2 database manually before calling v3 helpers.
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(HEARTHSIDE_DB_NAME, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('profiles', { keyPath: 'id' });
        db.createObjectStore('settings', { keyPath: 'profileId' });
        const saves = db.createObjectStore('saves', { keyPath: ['profileId', 'gameId', 'slot'] });
        saves.createIndex('by_profile', 'profileId', { unique: false });
        saves.createIndex('by_profile_game', ['profileId', 'gameId'], { unique: false });
        const stats = db.createObjectStore('stats', { keyPath: ['profileId', 'gameId'] });
        stats.createIndex('by_profile', 'profileId', { unique: false });
        const completed = db.createObjectStore('completedPuzzles', {
          keyPath: ['profileId', 'gameId', 'puzzleId'],
        });
        completed.createIndex('by_profile', 'profileId', { unique: false });
        completed.createIndex('by_profile_game', ['profileId', 'gameId'], { unique: false });
        db.createObjectStore('dailyPuzzles', { keyPath: ['gameId', 'cacheKey'] });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['profiles', 'settings', 'saves'], 'readwrite');
        tx.objectStore('profiles').put({
          id: 'legacy-p1',
          name: 'Legacy Player',
          avatarId: 'hearth',
          accentColor: 'cobalt',
          createdAt: '2026-11-27T00:00:00.000Z',
        });
        tx.objectStore('settings').put({
          profileId: 'legacy-p1',
          settings: createDefaultProfileSettings('light'),
        });
        tx.objectStore('saves').put({
          schemaVersion: 1,
          profileId: 'legacy-p1',
          gameId: 'sudoku',
          slot: 'easy',
          updatedAt: '2026-11-27T00:01:00.000Z',
          payload: { board: 'kept-save' },
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const profiles = await listProfiles();
    expect(profiles).toHaveLength(1);
    expect(profiles[0]?.name).toBe('Legacy Player');

    const storage = createGameStorageService('legacy-p1', 'sudoku');
    expect((await storage.loadSave<{ board: string }>('easy'))?.payload.board).toBe('kept-save');

    await putServerBankPuzzles(
      'easy',
      [
        {
          seq: 11,
          id: 'srv-easy-11',
          seed: 1000011,
          engineVersion: '0.1.0-dev',
          difficulty: 'easy',
          techniquesRequired: ['naked_single'],
          clues: '0'.repeat(81),
          solution: '1'.repeat(81),
        },
        {
          seq: 10,
          id: 'srv-easy-10',
          seed: 1000010,
          engineVersion: '0.1.0-dev',
          difficulty: 'easy',
          techniquesRequired: ['hidden_single'],
          clues: '0'.repeat(81),
          solution: '2'.repeat(81),
        },
      ],
      11,
    );

    const listed = await listServerBankPuzzles('easy');
    expect(listed.map((p) => p.seq)).toEqual([10, 11]);
    expect(await getServerSyncMeta('easy')).toMatchObject({ difficulty: 'easy', lastSeq: 11 });
    expect(await countServerBankPuzzles()).toMatchObject({ total: 2, easy: 2, medium: 0, hard: 0 });
  });

  it('links/unlinks local profiles non-destructively and sets kid-friendly defaults for child profiles', async () => {
    const init = await ensureInitialized();
    const localP = init.activeProfile;
    const storage = createGameStorageService(localP.id, 'sudoku');
    await storage.saveGame({
      schemaVersion: 1,
      profileId: localP.id,
      gameId: 'sudoku',
      slot: 'easy',
      updatedAt: '2026-11-27T12:00:00.000Z',
      payload: { marker: 'intact' },
    });

    const linked = await linkLocalProfileToRemote(localP.id, {
      id: 'remote-owner-1',
      householdId: 'hh-1',
      isChild: false,
    });
    expect(linked.remoteProfileId).toBe('remote-owner-1');
    expect(linked.householdId).toBe('hh-1');
    expect((await storage.loadSave<{ marker: string }>('easy'))?.payload.marker).toBe('intact');

    const childAdded = await addRemoteProfileToDevice(
      {
        id: 'remote-child-1',
        householdId: 'hh-1',
        name: 'Kiddo',
        avatarId: 'fox',
        accentColor: 'amber',
        isChild: true,
      },
      'light',
    );
    expect(childAdded.created).toBe(true);
    expect(childAdded.profile.remoteProfileId).toBe('remote-child-1');
    expect(childAdded.profile.isChild).toBe(true);
    expect(childAdded.settings.sudoku.flagWrongValues).toBe(true);

    // Adding the same remote profile again is idempotent.
    const childRepeat = await addRemoteProfileToDevice(
      {
        id: 'remote-child-1',
        householdId: 'hh-1',
        name: 'Kiddo',
        avatarId: 'fox',
        accentColor: 'amber',
        isChild: true,
      },
      'light',
    );
    expect(childRepeat.created).toBe(false);
    expect(childRepeat.profile.id).toBe(childAdded.profile.id);

    const unlinked = await unlinkLocalProfile(localP.id);
    expect(unlinked.remoteProfileId).toBeUndefined();
    expect((await getProfile(localP.id))?.remoteProfileId).toBeUndefined();
    expect((await storage.loadSave<{ marker: string }>('easy'))?.payload.marker).toBe('intact');
  });

  it('upgrades v3 to v4 non-destructively, backfills on first link (D34), tombstones linked deletes, and ignores audio-only setting edits', async () => {
    // Seed a v3 database manually with legacy v1.0 saves, completed puzzles, and settings
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(HEARTHSIDE_DB_NAME, 3);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('profiles', { keyPath: 'id' });
        db.createObjectStore('settings', { keyPath: 'profileId' });
        const saves = db.createObjectStore('saves', { keyPath: ['profileId', 'gameId', 'slot'] });
        saves.createIndex('by_profile', 'profileId', { unique: false });
        saves.createIndex('by_profile_game', ['profileId', 'gameId'], { unique: false });
        const stats = db.createObjectStore('stats', { keyPath: ['profileId', 'gameId'] });
        stats.createIndex('by_profile', 'profileId', { unique: false });
        const completed = db.createObjectStore('completedPuzzles', {
          keyPath: ['profileId', 'gameId', 'puzzleId'],
        });
        completed.createIndex('by_profile', 'profileId', { unique: false });
        completed.createIndex('by_profile_game', ['profileId', 'gameId'], { unique: false });
        db.createObjectStore('dailyPuzzles', { keyPath: ['gameId', 'cacheKey'] });
        const bank = db.createObjectStore('serverPuzzleBank', { keyPath: 'id' });
        bank.createIndex('by_difficulty', 'difficulty', { unique: false });
        bank.createIndex('by_difficulty_seq', ['difficulty', 'seq'], { unique: false });
        bank.createIndex('by_seq', 'seq', { unique: false });
        db.createObjectStore('serverSyncMeta', { keyPath: 'difficulty' });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(
          ['profiles', 'settings', 'saves', 'completedPuzzles'],
          'readwrite',
        );
        tx.objectStore('profiles').put({
          id: 'p-v3',
          name: 'Offline Player',
          avatarId: 'star',
          accentColor: 'teal',
          createdAt: '2026-11-27T00:00:00.000Z',
        });
        tx.objectStore('settings').put({
          profileId: 'p-v3',
          settings: {
            ...createDefaultProfileSettings('dark'),
            sudoku: {
              flagDuplicateConflicts: true,
              flagWrongValues: true,
            },
          },
        });
        tx.objectStore('saves').put({
          schemaVersion: 1,
          profileId: 'p-v3',
          gameId: 'sudoku',
          slot: 'medium',
          updatedAt: '2026-11-27T09:00:00.000Z',
          payload: { board: 'v3-save' },
        });
        tx.objectStore('completedPuzzles').put({
          profileId: 'p-v3',
          gameId: 'sudoku',
          puzzleId: 'offline-win-1',
          difficulty: 'easy',
          mode: 'standard',
          completedAt: '2026-11-27T08:00:00.000Z',
          elapsedMs: 55_000,
          hintsUsed: 1,
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const storage = createGameStorageService('p-v3', 'sudoku');
    const migratedSettings = await getProfileSettings('p-v3');
    expect(migratedSettings.sudoku).toEqual({
      flagDuplicateConflicts: true,
      flagWrongValues: true,
      highlightMatchingNotes: true,
    });
    const preLinkSave = await storage.loadSave<{ board: string }>('medium');
    expect(preLinkSave).toMatchObject({
      baseRevision: 0,
      dirty: false,
      deleted: false,
      payload: { board: 'v3-save' },
    });

    // Link local profile -> triggers D34 backfill of saves, completedPuzzles, and preferences
    await linkLocalProfileToHousehold('p-v3', {
      id: 'remote-p-v3',
      householdId: 'hh-1',
      isChild: false,
    });

    const backfilledSave = await storage.loadSave<{ board: string }>('medium');
    expect(backfilledSave?.dirty).toBe(true);
    expect(backfilledSave?.baseRevision).toBe(0);

    const dirtyRecs = await listDirtyPuzzleRecords('p-v3');
    expect(dirtyRecs).toHaveLength(1);
    expect(dirtyRecs[0]).toMatchObject({
      puzzleId: 'offline-win-1',
      status: 'completed',
      elapsedMs: 55_000,
    });
    expect(await listPuzzleRecords('p-v3', 'sudoku')).toHaveLength(1);

    const syncStateAfterLink = await getProfileSyncState('p-v3');
    expect(syncStateAfterLink?.preferencesDirty).toBe(true);

    // Clear preferencesDirty, then change only audio settings -> MUST NOT mark preferencesDirty
    const currentSettings = await getProfileSettings('p-v3');
    await saveProfileSettings('p-v3', currentSettings, {
      markPreferencesDirty: false,
      preferencesUpdatedAt: '2026-11-27T10:00:00.000Z',
    });
    expect((await getProfileSyncState('p-v3'))?.preferencesDirty).toBe(false);

    await saveProfileSettings('p-v3', {
      ...currentSettings,
      sfxEnabled: false,
      sfxVolume: 0.1,
      musicEnabled: true,
      musicVolume: 0.2,
    });
    expect((await getProfileSyncState('p-v3'))?.preferencesDirty).toBe(false);

    // Changing mode or gameplay rule marks preferencesDirty = true
    await saveProfileSettings('p-v3', {
      ...currentSettings,
      mode: currentSettings.mode === 'dark' ? 'light' : 'dark',
    });
    expect((await getProfileSyncState('p-v3'))?.preferencesDirty).toBe(true);

    // Linked deleteSave writes a tombstone rather than removing immediately
    await deleteSave('p-v3', 'sudoku', 'medium');
    expect(await storage.loadSave('medium')).toBeNull();
    expect(await getRawSave('p-v3', 'sudoku', 'medium')).toMatchObject({
      deleted: true,
      dirty: true,
      baseRevision: 0,
    });

    // Unresolved conflicts persist across reads
    await putSyncConflict({
      profileId: 'p-v3',
      gameId: 'sudoku',
      slot: 'hard',
      localSave: backfilledSave!,
      serverSave: {
        profileId: 'remote-p-v3',
        gameId: 'sudoku',
        slot: 'hard',
        schemaVersion: 1,
        revision: 2,
        puzzleId: 'p-srv',
        completed: false,
        deleted: false,
        elapsedMs: 9000,
        filledCells: 18,
        payload: '{}',
        clientUpdatedAt: '2026-11-27T10:00:00Z',
        updatedAt: '2026-11-27T10:00:01Z',
      },
      detectedAt: '2026-11-27T10:01:00Z',
    });
    expect(await listSyncConflicts('p-v3')).toHaveLength(1);
  });

  it('stores, lists, deletes, and cleans up leaderboardOutbox entries across unlink and profile delete', async () => {
    await ensureInitialized();
    const p1 = await createProfile({ name: 'Cozy Fox', avatarId: 'owl', accentColor: 'cobalt' });
    const p2 = await createProfile({
      name: 'Sunny Otter',
      avatarId: 'hearth',
      accentColor: 'amber',
    });
    await linkLocalProfileToHousehold(p1.id, {
      id: 'remote-p1',
      householdId: 'hh-1',
      isChild: false,
      friendsVisible: true,
    });
    expect((await getProfile(p1.id))?.friendsVisible).toBe(true);

    await putPendingLeaderboardSubmission({
      localProfileId: p1.id,
      remoteProfileId: 'remote-p1',
      gameId: 'sudoku',
      puzzleId: 'daily-2026-11-28-easy',
      payload: {
        profileId: 'remote-p1',
        gameId: 'sudoku',
        puzzleId: 'daily-2026-11-28-easy',
        mode: 'daily',
        dailyDate: '2026-11-28',
        difficulty: 'easy',
        solutionGrid: '7'.repeat(81),
        elapsedMs: 32_000,
        hintsUsed: 0,
        completedAt: '2026-11-28T10:00:00.000Z',
      },
      queuedAt: '2026-11-28T10:00:00.000Z',
    });
    await putPendingLeaderboardSubmission({
      localProfileId: p2.id,
      remoteProfileId: 'remote-p2',
      gameId: 'sudoku',
      puzzleId: 'bank-easy-01',
      payload: {
        profileId: 'remote-p2',
        gameId: 'sudoku',
        puzzleId: 'bank-easy-01',
        mode: 'standard',
        difficulty: 'easy',
        solutionGrid: '5'.repeat(81),
        elapsedMs: 41_000,
        hintsUsed: 1,
        completedAt: '2026-11-28T10:05:00.000Z',
      },
      queuedAt: '2026-11-28T10:05:00.000Z',
    });

    expect(await listPendingLeaderboardSubmissions(p1.id)).toHaveLength(1);
    expect(await listPendingLeaderboardSubmissions(p2.id)).toHaveLength(1);

    await unlinkLocalProfile(p1.id);
    expect(await listPendingLeaderboardSubmissions(p1.id)).toHaveLength(0);
    expect(await listPendingLeaderboardSubmissions(p2.id)).toHaveLength(1);

    await deleteProfile(p2.id);
    expect(await listPendingLeaderboardSubmissions(p2.id)).toHaveLength(0);

    await putPendingLeaderboardSubmission({
      localProfileId: p1.id,
      remoteProfileId: 'remote-p1',
      gameId: 'sudoku',
      puzzleId: 'manual-delete',
      payload: {
        profileId: 'remote-p1',
        gameId: 'sudoku',
        puzzleId: 'manual-delete',
        mode: 'standard',
        difficulty: 'medium',
        solutionGrid: '1'.repeat(81),
        elapsedMs: 50_000,
        hintsUsed: 0,
        completedAt: '2026-11-28T10:10:00.000Z',
      },
      queuedAt: '2026-11-28T10:10:00.000Z',
    });
    await deletePendingLeaderboardSubmission(p1.id, 'sudoku', 'manual-delete');
    expect(await listPendingLeaderboardSubmissions(p1.id)).toHaveLength(0);
  });

  it('reconciles authoritative remote profile metadata into linked local profiles without touching unlinked ones', async () => {
    const localToLink = await createProfile({
      name: 'Local Player',
      avatarId: 'fox',
      accentColor: 'terracotta',
      settings: createDefaultProfileSettings('light'),
    });
    const unlinkedLocal = await createProfile({
      name: 'Guest Local',
      avatarId: 'bunny',
      accentColor: 'plum',
      settings: createDefaultProfileSettings('light'),
    });

    const linked = await linkLocalProfileToHousehold(localToLink.id, {
      id: 'remote-alex',
      householdId: 'hh-1',
      name: 'Alex',
      avatarId: 'owl',
      accentColor: 'forest',
      isChild: false,
      friendsVisible: true,
    });
    expect(linked.name).toBe('Alex');
    expect(linked.avatarId).toBe('owl');
    expect(linked.accentColor).toBe('forest');

    const changed = await syncRemoteProfilesToLocal([
      {
        id: 'remote-alex',
        householdId: 'hh-1',
        name: 'Alex Prime',
        avatarId: 'panda',
        accentColor: 'cobalt',
        isChild: false,
        friendsVisible: false,
      },
      {
        id: 'remote-other',
        householdId: 'hh-1',
        name: 'Other',
        avatarId: 'bear',
        accentColor: 'amber',
        isChild: true,
        friendsVisible: false,
      },
    ]);

    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({
      id: localToLink.id,
      remoteProfileId: 'remote-alex',
      name: 'Alex Prime',
      avatarId: 'panda',
      accentColor: 'cobalt',
      friendsVisible: false,
    });

    const reloadedLinked = await getProfile(localToLink.id);
    expect(reloadedLinked?.avatarId).toBe('panda');
    expect(reloadedLinked?.name).toBe('Alex Prime');

    // Unlinked local profile must remain untouched.
    const reloadedGuest = await getProfile(unlinkedLocal.id);
    expect(reloadedGuest).toMatchObject({
      name: 'Guest Local',
      avatarId: 'bunny',
      accentColor: 'plum',
    });

    // Idempotent second call returns no changes.
    const idempotent = await syncRemoteProfilesToLocal([
      {
        id: 'remote-alex',
        householdId: 'hh-1',
        name: 'Alex Prime',
        avatarId: 'panda',
        accentColor: 'cobalt',
        isChild: false,
        friendsVisible: false,
      },
    ]);
    expect(idempotent).toHaveLength(0);

    // addRemoteProfileToDevice reconciles drifted metadata for an already-linked profile.
    const reAdded = await addRemoteProfileToDevice(
      {
        id: 'remote-alex',
        householdId: 'hh-1',
        name: 'Alex Updated',
        avatarId: 'otter',
        accentColor: 'amber',
        isChild: false,
        friendsVisible: true,
      },
      'light',
    );
    expect(reAdded.created).toBe(false);
    expect(reAdded.profile).toMatchObject({
      id: localToLink.id,
      name: 'Alex Updated',
      avatarId: 'otter',
      accentColor: 'amber',
      friendsVisible: true,
    });
  });

  it('tracks in-flight save mutations via flushPendingSaves and notifies subscribeSaveChanges', async () => {
    const init = await ensureInitialized();
    const p1 = init.activeProfile;
    const storage = createGameStorageService(p1.id, 'dominoes');

    let notified = 0;
    const unsubscribe = subscribeSaveChanges(() => {
      notified += 1;
    });

    const savePromise = storage.saveGame({
      schemaVersion: 1,
      profileId: p1.id,
      gameId: 'dominoes',
      slot: 'solo',
      updatedAt: '2026-12-29T12:00:00.000Z',
      payload: JSON.stringify({ phase: 'playing', seed: 42 }),
    });

    await flushPendingSaves();
    await savePromise;

    const loaded = await storage.loadSave<string>('solo');
    expect(loaded?.payload).toBe(JSON.stringify({ phase: 'playing', seed: 42 }));
    expect(notified).toBeGreaterThanOrEqual(1);

    const deletePromise = storage.deleteSave('solo');
    await flushPendingSaves();
    await deletePromise;

    expect((await storage.loadSave<string>('solo')) ?? null).toBeNull();
    expect(notified).toBeGreaterThanOrEqual(2);

    unsubscribe();
  });
});
