import type {
  AnyLeaderboardDifficulty,
  CloudSaveRecord,
  DailyLeaderboardResponse,
  DailySummaryResponse,
  FamilyWordChallengeDetail,
  FamilyWordChallengeMode,
  FamilyWordChallengeSummary,
  LeaderboardSubmissionPayload,
  LeaderboardSubmissionResult,
  PuzzleLeaderboardResponse,
  PuzzleRecordLogEntry,
  RoomSnapshot,
  RoomSummary,
  SyncedProfilePreferences,
} from '@hearthside/game-core';
import type {
  AdminInvitesResponse,
  AdminUpdateUserRequest,
  AdminUsersResponse,
  ApiResult,
  AuthProvidersInfo,
  BankPageResponse,
  CreateRoomRequest,
  DailyAllResponse,
  DailySingleResponse,
  InvitedEmailRecord,
  PreapprovedEmail,
  PullSyncResponse,
  PushPreferencesResponse,
  PushRecordsBatchItem,
  PushRecordsBatchResponse,
  PushSaveSlotRequest,
  PushSaveSlotResult,
  RemotePuzzleRecord,
  RemoteUser,
  RoomEnvelopeResponse,
  RoomSummaryResponse,
  SavePushResolution,
  SelfUpdateRequest,
  SubmitLeaderboardResultOutcome,
  SyncApiClient,
} from './types';

const DEFAULT_REQUEST_TIMEOUT_MS = 8000;
export const MAX_KEEPALIVE_BYTES = 60_000;
export const MAX_RECORDS_BATCH_SIZE = 500;
const SESSION_HINT_KEY = 'hearthside:has-session';

export function hasSessionHint(): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return false;
  }
  try {
    return window.localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSessionHint(): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(SESSION_HINT_KEY, '1');
  } catch {
    // Ignore storage quota/privacy restrictions.
  }
}

export function clearSessionHint(): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return;
  }
  try {
    window.localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // Ignore storage cleanup restrictions.
  }
}

export function isNavigatorOnline(): boolean {
  if (typeof navigator === 'undefined') {
    return true;
  }
  return navigator.onLine !== false;
}

interface RequestOptions {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly body?: unknown;
  readonly treat404AsUnavailable?: boolean;
  readonly timeoutMs?: number;
  readonly keepalive?: boolean;
}

type RawFetchOutcome =
  | { readonly kind: 'ok'; readonly payload: unknown }
  | { readonly kind: 'http_error'; readonly httpStatus: number; readonly payload: unknown }
  | { readonly kind: 'unauthorized' }
  | { readonly kind: 'offline' }
  | { readonly kind: 'unavailable' };

function extractApiError(payload: unknown): { code: string; message: string } | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return null;
  }
  const errField = (payload as Record<string, unknown>).error;
  if (typeof errField === 'string') {
    return { code: errField, message: errField };
  }
  if (typeof errField === 'object' && errField !== null) {
    const rec = errField as Record<string, unknown>;
    const code = typeof rec.code === 'string' ? rec.code : 'api_error';
    const message = typeof rec.message === 'string' ? rec.message : 'Request failed.';
    return { code, message };
  }
  return null;
}

function canUseKeepalive(bodyStr: string | undefined, keepalive: boolean | undefined): boolean {
  if (!keepalive) {
    return false;
  }
  if (!bodyStr) {
    return true;
  }
  const byteLength = new TextEncoder().encode(bodyStr).byteLength;
  return byteLength <= MAX_KEEPALIVE_BYTES;
}

async function performJsonFetch(
  path: string,
  options: RequestOptions = {},
): Promise<RawFetchOutcome> {
  if (!isNavigatorOnline()) {
    return { kind: 'offline' };
  }

  const method = options.method ?? 'GET';
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  let bodyStr: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    bodyStr = JSON.stringify(options.body);
  }

  const fetchInit: RequestInit = {
    method,
    credentials: 'same-origin',
    headers,
    body: bodyStr,
    signal: controller.signal,
    ...(canUseKeepalive(bodyStr, options.keepalive) ? { keepalive: true } : {}),
  };

  try {
    const response = await fetch(path, fetchInit);

    if (response.status === 401) {
      clearSessionHint();
      return { kind: 'unauthorized' };
    }

    if (
      response.status === 502 ||
      response.status === 503 ||
      response.status === 504 ||
      (response.status === 404 && options.treat404AsUnavailable)
    ) {
      return { kind: 'unavailable' };
    }

    const contentType = response.headers?.get?.('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return { kind: 'unavailable' };
    }

    let parsed: unknown;
    try {
      parsed = (await response.json()) as unknown;
    } catch {
      return { kind: 'unavailable' };
    }

    if (!response.ok) {
      return { kind: 'http_error', httpStatus: response.status, payload: parsed };
    }

    return { kind: 'ok', payload: parsed };
  } catch {
    if (!isNavigatorOnline()) {
      return { kind: 'offline' };
    }
    return { kind: 'unavailable' };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

async function requestJson<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
  const outcome = await performJsonFetch(path, options);
  switch (outcome.kind) {
    case 'ok':
      return { status: 'ok', data: outcome.payload as T };
    case 'http_error': {
      const apiErr = extractApiError(outcome.payload);
      return {
        status: 'error',
        httpStatus: outcome.httpStatus,
        code: apiErr?.code ?? 'api_error',
        message: apiErr?.message ?? `Request failed with status ${outcome.httpStatus}.`,
      };
    }
    case 'unauthorized':
      return { status: 'unauthorized' };
    case 'offline':
      return { status: 'offline' };
    case 'unavailable':
      return { status: 'unavailable' };
  }
}

export function getAuthProviders(): Promise<ApiResult<AuthProvidersInfo>> {
  return requestJson<AuthProvidersInfo>('/api/v1/auth/providers', {
    treat404AsUnavailable: true,
  });
}

export function buildOidcStartUrl(redirect?: string): string {
  if (redirect && redirect.startsWith('/') && !redirect.startsWith('//')) {
    const params = new URLSearchParams({ redirect });
    return `/api/v1/auth/oidc/start?${params.toString()}`;
  }
  return '/api/v1/auth/oidc/start';
}

export async function getMe(): Promise<ApiResult<RemoteUser>> {
  const res = await requestJson<{ readonly user: RemoteUser; readonly isAdmin?: boolean }>(
    '/api/v1/me',
    {
      treat404AsUnavailable: true,
    },
  );
  if (res.status !== 'ok') {
    return res;
  }
  setSessionHint();
  const user =
    res.data.isAdmin !== undefined
      ? { ...res.data.user, isAdmin: res.data.isAdmin }
      : res.data.user;
  return { status: 'ok', data: user };
}

export async function updateMe(patch: SelfUpdateRequest): Promise<ApiResult<RemoteUser>> {
  const res = await requestJson<{ readonly user: RemoteUser; readonly isAdmin?: boolean }>(
    '/api/v1/me',
    {
      method: 'PATCH',
      body: patch,
    },
  );
  if (res.status !== 'ok') {
    return res;
  }
  const user =
    res.data.isAdmin !== undefined
      ? { ...res.data.user, isAdmin: res.data.isAdmin }
      : res.data.user;
  return { status: 'ok', data: user };
}

export async function logout(): Promise<ApiResult<{ readonly ok: boolean }>> {
  clearSessionHint();
  return requestJson<{ readonly ok: boolean }>('/api/v1/auth/logout', {
    method: 'POST',
    treat404AsUnavailable: true,
  });
}

export function listAdminUsers(): Promise<ApiResult<AdminUsersResponse>> {
  return requestJson<AdminUsersResponse>('/api/v1/admin/users');
}

export async function preapproveEmail(input: {
  readonly email: string;
  readonly isChild: boolean;
}): Promise<ApiResult<PreapprovedEmail>> {
  const res = await requestJson<{ readonly preapproved: PreapprovedEmail }>(
    '/api/v1/admin/preapprove',
    {
      method: 'POST',
      body: input,
    },
  );
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.preapproved };
}

export function deletePreapprovedEmail(
  email: string,
): Promise<ApiResult<{ readonly ok: boolean }>> {
  return requestJson<{ readonly ok: boolean }>(
    `/api/v1/admin/preapprove/${encodeURIComponent(email)}`,
    { method: 'DELETE' },
  );
}

export async function adminUpdateUser(
  userId: string,
  patch: AdminUpdateUserRequest,
): Promise<ApiResult<RemoteUser>> {
  const res = await requestJson<{ readonly user: RemoteUser }>(
    `/api/v1/admin/users/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      body: patch,
    },
  );
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.user };
}

export function listAdminInvites(): Promise<ApiResult<AdminInvitesResponse>> {
  return requestJson<AdminInvitesResponse>('/api/admin/invites');
}

export function createAdminInvite(input: {
  readonly email: string;
  readonly note?: string;
}): Promise<ApiResult<InvitedEmailRecord>> {
  return requestJson<InvitedEmailRecord>('/api/admin/invites', {
    method: 'POST',
    body: {
      email: input.email,
      ...(input.note !== undefined ? { note: input.note } : {}),
    },
  });
}

export function deleteAdminInvite(
  id: number,
): Promise<ApiResult<{ readonly ok: boolean; readonly revokedSessions?: number }>> {
  return requestJson<{ readonly ok: boolean; readonly revokedSessions?: number }>(
    `/api/admin/invites/${encodeURIComponent(String(id))}`,
    { method: 'DELETE' },
  );
}

export function getDailyPuzzle(
  dateYYYYMMDD: string,
  difficulty: 'easy' | 'medium' | 'hard',
): Promise<ApiResult<DailySingleResponse>> {
  const params = new URLSearchParams({ date: dateYYYYMMDD, difficulty });
  return requestJson<DailySingleResponse>(`/api/v1/puzzles/daily?${params.toString()}`);
}

export function getDailyPuzzlesAll(dateYYYYMMDD: string): Promise<ApiResult<DailyAllResponse>> {
  const params = new URLSearchParams({ date: dateYYYYMMDD });
  return requestJson<DailyAllResponse>(`/api/v1/puzzles/daily?${params.toString()}`);
}

export function getPuzzleBank(
  difficulty: 'easy' | 'medium' | 'hard',
  afterSeq = 0,
  limit = 25,
): Promise<ApiResult<BankPageResponse>> {
  const params = new URLSearchParams({
    difficulty,
    afterSeq: String(afterSeq),
    limit: String(limit),
  });
  return requestJson<BankPageResponse>(`/api/v1/puzzles/bank?${params.toString()}`);
}

export async function getPuzzleById(puzzleId: string): Promise<ApiResult<RemotePuzzleRecord>> {
  const res = await requestJson<{ readonly puzzle: RemotePuzzleRecord }>(
    `/api/v1/puzzles/${encodeURIComponent(puzzleId)}`,
  );
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.puzzle };
}

export function pullSync(options?: {
  readonly gameId?: string;
  readonly since?: string;
}): Promise<ApiResult<PullSyncResponse>> {
  const params = new URLSearchParams();
  if (options?.gameId) {
    params.set('gameId', options.gameId);
  }
  if (options?.since) {
    params.set('since', options.since);
  }
  const qs = params.toString();
  const basePath = '/api/v1/sync/me';
  return requestJson<PullSyncResponse>(qs ? `${basePath}?${qs}` : basePath);
}

export async function pushSaveSlot<TPayload = unknown>(
  gameId: string,
  slot: string,
  body: PushSaveSlotRequest<TPayload>,
  options?: { readonly keepalive?: boolean },
): Promise<PushSaveSlotResult<TPayload>> {
  const path = `/api/v1/sync/me/saves/${encodeURIComponent(gameId)}/${encodeURIComponent(slot)}`;
  const outcome = await performJsonFetch(path, {
    method: 'PUT',
    body,
    keepalive: options?.keepalive,
  });

  switch (outcome.kind) {
    case 'ok': {
      const rec = outcome.payload as {
        readonly resolution: SavePushResolution;
        readonly save: CloudSaveRecord<TPayload>;
      };
      return { ok: true, resolution: rec.resolution, save: rec.save };
    }
    case 'http_error': {
      if (
        outcome.httpStatus === 409 &&
        typeof outcome.payload === 'object' &&
        outcome.payload !== null
      ) {
        const conflictBody = outcome.payload as { readonly serverSave?: CloudSaveRecord<TPayload> };
        if (conflictBody.serverSave) {
          return { ok: false, kind: 'conflict', serverSave: conflictBody.serverSave };
        }
      }
      const apiErr = extractApiError(outcome.payload);
      if (outcome.httpStatus === 413) {
        return {
          ok: false,
          kind: 'too_large',
          message: apiErr?.message ?? 'Save payload exceeds server size limit.',
        };
      }
      return {
        ok: false,
        kind: 'error',
        message: apiErr?.message ?? `Save sync failed with status ${outcome.httpStatus}.`,
      };
    }
    case 'unauthorized':
      return { ok: false, kind: 'unauthorized' };
    case 'offline':
    case 'unavailable':
      return { ok: false, kind: 'offline' };
  }
}

export async function pushRecordsBatch(
  records: readonly PushRecordsBatchItem[],
  options?: { readonly keepalive?: boolean },
): Promise<ApiResult<PushRecordsBatchResponse>> {
  if (records.length === 0) {
    return { status: 'ok', data: { appliedCount: 0, records: [] } };
  }

  const path = '/api/v1/sync/me/records/batch';
  let appliedCount = 0;
  const merged: PuzzleRecordLogEntry[] = [];

  for (let i = 0; i < records.length; i += MAX_RECORDS_BATCH_SIZE) {
    const chunk = records.slice(i, i + MAX_RECORDS_BATCH_SIZE);
    const res = await requestJson<PushRecordsBatchResponse>(path, {
      method: 'POST',
      body: { records: chunk },
      keepalive: options?.keepalive,
    });
    if (res.status !== 'ok') {
      return res;
    }
    appliedCount += res.data.appliedCount;
    merged.push(...res.data.records);
  }

  return {
    status: 'ok',
    data: {
      appliedCount,
      records: merged,
    },
  };
}

export function pushPreferences(
  prefs: SyncedProfilePreferences,
  options?: { readonly keepalive?: boolean },
): Promise<ApiResult<PushPreferencesResponse>> {
  return requestJson<PushPreferencesResponse>('/api/v1/sync/me/preferences', {
    method: 'PUT',
    body: prefs,
    keepalive: options?.keepalive,
  });
}

export async function submitLeaderboardResult(
  payload: LeaderboardSubmissionPayload,
  options?: { readonly keepalive?: boolean },
): Promise<SubmitLeaderboardResultOutcome> {
  const outcome = await performJsonFetch('/api/v1/leaderboards/submissions', {
    method: 'POST',
    body: payload,
    keepalive: options?.keepalive,
  });

  switch (outcome.kind) {
    case 'ok':
      return { ok: true, result: outcome.payload as LeaderboardSubmissionResult };
    case 'http_error': {
      const apiErr = extractApiError(outcome.payload);
      if (outcome.httpStatus === 400 || outcome.httpStatus === 404 || outcome.httpStatus === 422) {
        return {
          ok: false,
          kind: 'rejected',
          code: apiErr?.code ?? 'rejected',
          message: apiErr?.message ?? `Submission rejected (${outcome.httpStatus}).`,
        };
      }
      return {
        ok: false,
        kind: 'error',
        message: apiErr?.message ?? `Leaderboard submission failed (${outcome.httpStatus}).`,
      };
    }
    case 'unauthorized':
      return { ok: false, kind: 'unauthorized' };
    case 'offline':
    case 'unavailable':
      return { ok: false, kind: 'offline' };
  }
}

export function getDailyLeaderboard(options: {
  readonly gameId?: string;
  readonly date?: string;
  readonly difficulty: AnyLeaderboardDifficulty;
  readonly noHintsOnly?: boolean;
  readonly hardModeOnly?: boolean;
}): Promise<ApiResult<DailyLeaderboardResponse>> {
  const params = new URLSearchParams({ difficulty: options.difficulty });
  if (options.gameId) {
    params.set('gameId', options.gameId);
  }
  if (options.date) {
    params.set('date', options.date);
  }
  if (options.noHintsOnly !== undefined) {
    params.set('noHintsOnly', options.noHintsOnly ? 'true' : 'false');
  }
  if (options.hardModeOnly !== undefined) {
    params.set('hardModeOnly', options.hardModeOnly ? 'true' : 'false');
  }
  return requestJson<DailyLeaderboardResponse>(`/api/v1/leaderboards/daily?${params.toString()}`);
}

export function getPuzzleLeaderboard(
  puzzleId: string,
  options?: {
    readonly gameId?: string;
    readonly noHintsOnly?: boolean;
    readonly hardModeOnly?: boolean;
  },
): Promise<ApiResult<PuzzleLeaderboardResponse>> {
  const params = new URLSearchParams();
  if (options?.gameId) {
    params.set('gameId', options.gameId);
  }
  if (options?.noHintsOnly !== undefined) {
    params.set('noHintsOnly', options.noHintsOnly ? 'true' : 'false');
  }
  if (options?.hardModeOnly !== undefined) {
    params.set('hardModeOnly', options.hardModeOnly ? 'true' : 'false');
  }
  const qs = params.toString();
  const basePath = `/api/v1/leaderboards/puzzles/${encodeURIComponent(puzzleId)}`;
  return requestJson<PuzzleLeaderboardResponse>(qs ? `${basePath}?${qs}` : basePath);
}

export function getDailySummary(
  date?: string,
  gameId?: string,
): Promise<ApiResult<DailySummaryResponse>> {
  const params = new URLSearchParams();
  if (date) {
    params.set('date', date);
  }
  if (gameId) {
    params.set('gameId', gameId);
  }
  const qs = params.toString();
  return requestJson<DailySummaryResponse>(
    qs ? `/api/v1/leaderboards/daily-summary?${qs}` : '/api/v1/leaderboards/daily-summary',
  );
}

export async function createRoom(input: CreateRoomRequest): Promise<ApiResult<RoomSnapshot>> {
  const res = await requestJson<RoomEnvelopeResponse>('/api/v1/rooms', {
    method: 'POST',
    body: {
      ...(input.gameId ? { gameId: input.gameId } : {}),
      ...(input.difficulty ? { difficulty: input.difficulty } : {}),
      ...(input.hintsAllowed !== undefined ? { hintsAllowed: input.hintsAllowed } : {}),
      ...(input.wordtilesMode ? { wordtilesMode: input.wordtilesMode } : {}),
      ...(input.hardMode !== undefined ? { hardMode: input.hardMode } : {}),
      ...(input.wordsearchTheme !== undefined ? { wordsearchTheme: input.wordsearchTheme } : {}),
    },
  });
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.room };
}

export async function listRooms(): Promise<ApiResult<readonly RoomSummary[]>> {
  const res = await requestJson<{ readonly rooms: readonly RoomSummary[] }>('/api/v1/rooms');
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.rooms ?? [] };
}

export async function getRoom(code: string): Promise<ApiResult<RoomSummary>> {
  const basePath = `/api/v1/rooms/${encodeURIComponent(code.trim().toUpperCase())}`;
  const res = await requestJson<RoomSummaryResponse>(basePath);
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.room };
}

export async function createFamilyChallenge(input: {
  readonly mode: FamilyWordChallengeMode;
  readonly secretWord: string;
  readonly hardMode: boolean;
}): Promise<ApiResult<FamilyWordChallengeSummary>> {
  const res = await requestJson<{ readonly challenge: FamilyWordChallengeSummary }>(
    '/api/v1/challenges',
    {
      method: 'POST',
      body: input,
    },
  );
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.challenge };
}

export async function listFamilyChallenges(): Promise<
  ApiResult<readonly FamilyWordChallengeSummary[]>
> {
  const res = await requestJson<{ readonly challenges: readonly FamilyWordChallengeSummary[] }>(
    '/api/v1/challenges',
  );
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.challenges };
}

export async function getFamilyChallenge(
  challengeId: string,
): Promise<ApiResult<FamilyWordChallengeDetail>> {
  const res = await requestJson<{ readonly challenge: FamilyWordChallengeDetail }>(
    `/api/v1/challenges/${encodeURIComponent(challengeId)}`,
  );
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.challenge };
}

export async function submitFamilyChallengeGuess(
  challengeId: string,
  input: {
    readonly word: string;
    readonly elapsedMs: number;
  },
): Promise<ApiResult<FamilyWordChallengeDetail>> {
  const res = await requestJson<{ readonly challenge: FamilyWordChallengeDetail }>(
    `/api/v1/challenges/${encodeURIComponent(challengeId)}/guesses`,
    {
      method: 'POST',
      body: input,
    },
  );
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.challenge };
}

export async function archiveFamilyChallenge(challengeId: string): Promise<ApiResult<boolean>> {
  const res = await requestJson<{ readonly archived: boolean }>(
    `/api/v1/challenges/${encodeURIComponent(challengeId)}`,
    { method: 'DELETE' },
  );
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.archived };
}

export interface OpenCardRoomSummary {
  readonly roomCode: string;
  readonly gameId: string;
  readonly hostName: string;
  readonly seatedHumans: number;
  readonly maxSeats: number;
  readonly createdAt: string;
  readonly options?: Record<string, unknown>;
}

export interface CardLeaderboardEntry {
  readonly userId: string;
  readonly displayName: string;
  readonly avatarId?: string;
  readonly avatarUrl?: string;
  readonly accentColor?: string;
  readonly gameId: string;
  readonly gamesPlayed: number;
  readonly gamesWon: number;
  readonly gamesTied?: number;
  readonly winRate: number;
  readonly highlights: Readonly<Record<string, number>>;
  readonly updatedAt?: string;
}

export async function getOpenCardRooms(): Promise<ApiResult<readonly OpenCardRoomSummary[]>> {
  const res = await requestJson<{ readonly rooms: readonly OpenCardRoomSummary[] }>(
    '/api/v1/card-rooms/open',
  );
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.rooms ?? [] };
}

export async function getCardLeaderboard(
  gameId: string,
): Promise<ApiResult<readonly CardLeaderboardEntry[]>> {
  const params = new URLSearchParams({ gameId: gameId || 'all' });
  const res = await requestJson<{
    readonly gameId: string;
    readonly entries: readonly CardLeaderboardEntry[];
  }>(`/api/v1/leaderboards/cards?${params.toString()}`);
  if (res.status !== 'ok') {
    return res;
  }
  return { status: 'ok', data: res.data.entries ?? [] };
}

export interface SolitaireDailyEntry {
  readonly userId: string;
  readonly displayName: string;
  readonly avatarId?: string;
  readonly avatarUrl?: string;
  readonly accentColor?: string;
  readonly dailyDate: string;
  readonly drawCount: number;
  readonly scoringMode: string;
  readonly score: number;
  readonly moves: number;
  readonly elapsedMs: number;
  readonly completedAt: string;
}

export async function getSolitaireDailyLeaderboard(
  date?: string,
): Promise<
  ApiResult<{ readonly dailyDate: string; readonly entries: readonly SolitaireDailyEntry[] }>
> {
  const params = new URLSearchParams();
  if (date) params.set('date', date);
  const qs = params.toString();
  return requestJson(`/api/v1/leaderboards/solitaire/daily${qs ? `?${qs}` : ''}`);
}

export interface FreeCellDailyEntry {
  readonly userId: string;
  readonly displayName: string;
  readonly avatarId?: string;
  readonly avatarUrl?: string;
  readonly accentColor?: string;
  readonly dailyDate: string;
  readonly dealSeed?: string;
  readonly moves: number;
  readonly elapsedMs: number;
  readonly completedAt: string;
}

export async function getFreeCellDailyLeaderboard(
  date?: string,
): Promise<
  ApiResult<{ readonly dailyDate: string; readonly entries: readonly FreeCellDailyEntry[] }>
> {
  const params = new URLSearchParams();
  if (date) params.set('date', date);
  const qs = params.toString();
  return requestJson(`/api/v1/leaderboards/freecell/daily${qs ? `?${qs}` : ''}`);
}

export async function getFreeCellStats(date?: string): Promise<
  ApiResult<{
    readonly userId: string;
    readonly gamesPlayed: number;
    readonly wins: number;
    readonly bestTimeMs?: number;
    readonly fewestMoves?: number;
    readonly dailyStreak: number;
    readonly bestDailyStreak: number;
    readonly lastDailyDate?: string;
    readonly dailySolved: boolean;
  }>
> {
  const params = new URLSearchParams();
  if (date) params.set('date', date);
  const qs = params.toString();
  return requestJson(`/api/v1/freecell/stats${qs ? `?${qs}` : ''}`);
}

export const defaultSyncApiClient: SyncApiClient = {
  pullSync,
  pushSaveSlot,
  pushRecordsBatch,
  pushPreferences,
  submitLeaderboardResult,
};
