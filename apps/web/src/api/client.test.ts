import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_KEEPALIVE_BYTES,
  MAX_RECORDS_BATCH_SIZE,
  adminUpdateUser,
  buildOidcStartUrl,
  clearSessionHint,
  deletePreapprovedEmail,
  getAuthProviders,
  getDailyLeaderboard,
  getDailySummary,
  getMe,
  getPuzzleBank,
  getPuzzleById,
  hasSessionHint,
  listAdminUsers,
  logout,
  preapproveEmail,
  pullSync,
  pushPreferences,
  pushRecordsBatch,
  pushSaveSlot,
  updateMe,
} from './client';

describe('Hearthside same-origin v3 API client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearSessionHint();
  });

  it('short-circuits cleanly to offline without calling fetch when navigator.onLine is false', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('navigator', { onLine: false });

    const res = await getAuthProviders();
    expect(res).toEqual({ status: 'offline' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('treats HTML fallback or 404/502 on auth routes as unavailable without throwing', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<!doctype html><html></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
      ),
    );

    const htmlFallback = await getAuthProviders();
    expect(htmlFallback).toEqual({ status: 'unavailable' });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'not_found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    expect(await getAuthProviders()).toEqual({ status: 'unavailable' });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await getPuzzleBank('easy', 0, 20)).toEqual({ status: 'unavailable' });
  });

  it('handles 401 unauthorized, /api/v1/me, PATCH /api/v1/me, and session hint lifecycle', async () => {
    vi.stubGlobal('navigator', { onLine: true });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'unauthorized', message: 'sign in' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const unauth = await getMe();
    expect(unauth).toEqual({ status: 'unauthorized' });
    expect(hasSessionHint()).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/me',
      expect.objectContaining({ credentials: 'same-origin' }),
    );

    const userPayload = {
      id: 'u1',
      email: 'a@example.com',
      nickname: 'Alex',
      role: 'admin',
      status: 'approved',
      isChild: false,
      avatarSource: 'google',
      avatarUrl: '/api/v1/users/u1/avatar',
      presetAvatarId: 'fox',
      accent: 'terracotta',
      createdAt: '2026-11-27T00:00:00.000Z',
      updatedAt: '2026-11-27T00:00:00.000Z',
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ user: userPayload }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const meRes = await getMe();
    expect(meRes).toEqual({ status: 'ok', data: userPayload });
    expect(hasSessionHint()).toBe(true);

    const patchFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ user: { ...userPayload, nickname: 'Robin' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', patchFetch);
    const updated = await updateMe({ nickname: 'Robin', avatarSource: 'preset' });
    expect(updated.status).toBe('ok');
    expect(patchFetch).toHaveBeenCalledWith(
      '/api/v1/me',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ nickname: 'Robin', avatarSource: 'preset' }),
      }),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    await logout();
    expect(hasSessionHint()).toBe(false);

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ error: { code: 'not_found', message: 'puzzle not found' } }),
            { status: 404, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
    );
    expect(await getPuzzleById('missing')).toEqual({
      status: 'error',
      httpStatus: 404,
      code: 'not_found',
      message: 'puzzle not found',
    });
  });

  it('builds safe same-origin OIDC start URLs', () => {
    expect(buildOidcStartUrl()).toBe('/api/v1/auth/oidc/start');
    expect(buildOidcStartUrl('/?room=K7M4P2')).toBe(
      '/api/v1/auth/oidc/start?redirect=%2F%3Froom%3DK7M4P2',
    );
    expect(buildOidcStartUrl('//evil.example.com')).toBe('/api/v1/auth/oidc/start');
  });

  it('calls admin user and preapproval endpoints cleanly', async () => {
    vi.stubGlobal('navigator', { onLine: true });

    const listFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ users: [], preapproved: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', listFetch);
    expect(await listAdminUsers()).toEqual({
      status: 'ok',
      data: { users: [], preapproved: [] },
    });
    expect(listFetch).toHaveBeenCalledWith(
      '/api/v1/admin/users',
      expect.objectContaining({ method: 'GET' }),
    );

    const preFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          preapproved: {
            email: 'kid@example.com',
            isChild: true,
            addedBy: 'u1',
            createdAt: '2026-12-20T00:00:00Z',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', preFetch);
    const preRes = await preapproveEmail({ email: 'kid@example.com', isChild: true });
    expect(preRes.status).toBe('ok');
    expect(preFetch).toHaveBeenCalledWith(
      '/api/v1/admin/preapprove',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'kid@example.com', isChild: true }),
      }),
    );

    const delFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', delFetch);
    await deletePreapprovedEmail('kid@example.com');
    expect(delFetch).toHaveBeenCalledWith(
      '/api/v1/admin/preapprove/kid%40example.com',
      expect.objectContaining({ method: 'DELETE' }),
    );

    const updateFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          user: {
            id: 'u2',
            email: 'kid@example.com',
            nickname: 'Kid',
            role: 'member',
            status: 'approved',
            isChild: true,
            avatarSource: 'preset',
            presetAvatarId: 'fox',
            accent: 'sage',
            createdAt: '2026-12-20T00:00:00Z',
            updatedAt: '2026-12-20T00:00:00Z',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', updateFetch);
    await adminUpdateUser('u2', { status: 'approved', isChild: true });
    expect(updateFetch).toHaveBeenCalledWith(
      '/api/v1/admin/users/u2',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ status: 'approved', isChild: true }),
      }),
    );
  });

  it('calls unified family leaderboard endpoints without scope param', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ entries: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await getDailyLeaderboard({ gameId: 'sudoku', difficulty: 'easy', noHintsOnly: true });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/leaderboards/daily?difficulty=easy&gameId=sudoku&noHintsOnly=true',
      expect.anything(),
    );

    await getDailySummary('2026-12-20', 'sudoku');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/leaderboards/daily-summary?date=2026-12-20&gameId=sudoku',
      expect.anything(),
    );
  });

  it('handles sync pull, save conflict/too_large, chunked record batches, preferences, and 60 KiB keepalive guard', async () => {
    vi.stubGlobal('navigator', { onLine: true });

    const pullFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          userId: 'u1',
          saves: [],
          records: [],
          preferences: null,
          serverTime: '2026-11-27T16:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', pullFetch);

    const pullRes = await pullSync({
      gameId: 'sudoku',
      since: '2026-11-27T15:00:00Z',
    });
    expect(pullRes.status).toBe('ok');
    expect(pullFetch).toHaveBeenCalledWith(
      '/api/v1/sync/me?gameId=sudoku&since=2026-11-27T15%3A00%3A00Z',
      expect.objectContaining({ credentials: 'same-origin' }),
    );

    const conflictFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'sync_conflict', message: 'diverged' },
          serverSave: {
            profileId: 'u1',
            gameId: 'sudoku',
            slot: 'easy',
            schemaVersion: 1,
            revision: 3,
            puzzleId: 'p1',
            completed: false,
            deleted: false,
            elapsedMs: 4000,
            filledCells: 22,
            payload: '{}',
            clientUpdatedAt: '2026-11-27T15:59:00Z',
            updatedAt: '2026-11-27T15:59:01Z',
          },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', conflictFetch);

    const conflictRes = await pushSaveSlot(
      'sudoku',
      'easy',
      {
        schemaVersion: 1,
        baseRevision: 1,
        puzzleId: 'p1',
        completed: false,
        deleted: false,
        elapsedMs: 3000,
        filledCells: 20,
        payload: { board: 'small' },
        clientUpdatedAt: '2026-11-27T16:00:00Z',
      },
      { keepalive: true },
    );
    expect(conflictRes).toMatchObject({ ok: false, kind: 'conflict', serverSave: { revision: 3 } });
    expect(conflictFetch).toHaveBeenCalledWith(
      '/api/v1/sync/me/saves/sudoku/easy',
      expect.objectContaining({ method: 'PUT', keepalive: true }),
    );

    const bigFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'payload_too_large', message: 'too big' } }), {
        status: 413,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', bigFetch);

    const bigRes = await pushSaveSlot(
      'sudoku',
      'easy',
      {
        schemaVersion: 1,
        baseRevision: 0,
        puzzleId: 'p1',
        completed: false,
        deleted: false,
        elapsedMs: 100,
        filledCells: 1,
        payload: 'x'.repeat(MAX_KEEPALIVE_BYTES + 100),
        clientUpdatedAt: '2026-11-27T16:00:00Z',
      },
      { keepalive: true },
    );
    expect(bigRes).toEqual({ ok: false, kind: 'too_large', message: 'too big' });
    const bigInit = bigFetch.mock.calls[0]?.[1] as RequestInit;
    expect(bigInit.keepalive).toBeUndefined();

    const items = Array.from({ length: MAX_RECORDS_BATCH_SIZE + 5 }, (_, idx) => ({
      gameId: 'sudoku',
      puzzleId: `puz-${idx}`,
      difficulty: 'easy',
      mode: 'standard' as const,
      status: 'completed' as const,
      elapsedMs: 10_000,
      hintsUsed: 0,
      startedAt: '2026-11-27T15:00:00Z',
      completedAt: '2026-11-27T15:01:00Z',
    }));
    const batchFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ appliedCount: 500, records: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ appliedCount: 5, records: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', batchFetch);

    const batchRes = await pushRecordsBatch(items);
    expect(batchRes).toEqual({ status: 'ok', data: { appliedCount: 505, records: [] } });
    expect(batchFetch).toHaveBeenCalledTimes(2);

    const prefFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          applied: true,
          preferences: {
            userId: 'u1',
            theme: 'warm-hearthside',
            mode: 'dark',
            gameplay: {
              sudoku: {
                flagDuplicateConflicts: true,
                flagWrongValues: false,
                highlightMatchingNotes: true,
              },
            },
            updatedAt: '2026-11-27T16:00:00Z',
            serverUpdatedAt: '2026-11-27T16:00:01Z',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', prefFetch);

    const prefRes = await pushPreferences({
      theme: 'warm-hearthside',
      mode: 'dark',
      gameplay: {
        sudoku: {
          flagDuplicateConflicts: true,
          flagWrongValues: false,
          highlightMatchingNotes: true,
        },
      },
      updatedAt: '2026-11-27T16:00:00Z',
    });
    expect(prefRes.status).toBe('ok');
    expect(prefFetch).toHaveBeenCalledWith(
      '/api/v1/sync/me/preferences',
      expect.objectContaining({ method: 'PUT' }),
    );
  });
});
