import type {
  AvatarSource,
  CloudSaveRecord,
  LeaderboardSubmissionPayload,
  LeaderboardSubmissionResult,
  PuzzleRecordLogEntry,
  RoomDifficulty,
  RoomGameId,
  RoomSnapshot,
  RoomSummary,
  RoomWordtilesMode,
  SyncedProfilePreferences,
  UserRole,
  UserStatus,
} from '@hearthside/game-core';

export type ApiResult<T> =
  | { readonly status: 'ok'; readonly data: T }
  | { readonly status: 'unauthorized' }
  | {
      readonly status: 'error';
      readonly httpStatus: number;
      readonly code: string;
      readonly message: string;
    }
  | { readonly status: 'offline' }
  | { readonly status: 'unavailable' };

export interface AuthProvidersInfo {
  readonly oidcEnabled: boolean;
  readonly oidcProviderName: string;
  readonly publicBaseUrl?: string;
  readonly privacyContactEmail?: string;
}

export interface RemoteUser {
  readonly id: string;
  readonly email: string;
  readonly nickname: string;
  readonly role: UserRole;
  readonly status: UserStatus;
  readonly isChild: boolean;
  readonly isAdmin?: boolean;
  readonly avatarSource: AvatarSource;
  readonly presetAvatarId: string;
  readonly avatarUrl?: string;
  readonly accent: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SelfUpdateRequest {
  readonly nickname?: string;
  readonly avatarSource?: AvatarSource;
  readonly presetAvatarId?: string;
  readonly accent?: string;
}

export interface PreapprovedEmail {
  readonly email: string;
  readonly isChild: boolean;
  readonly addedBy: string;
  readonly createdAt: string;
}

export interface AdminUsersResponse {
  readonly users: readonly RemoteUser[];
  readonly preapproved: readonly PreapprovedEmail[];
}

export interface AdminUpdateUserRequest {
  readonly status?: UserStatus;
  readonly isChild?: boolean;
  readonly role?: UserRole;
}

export interface InvitedEmailRecord {
  readonly id: number;
  readonly email: string;
  readonly note: string;
  readonly invitedBy: string;
  readonly createdAt: string;
  readonly usedAt: string | null;
}

export interface AdminInvitesResponse {
  readonly inviteOnly: boolean;
  readonly adminEmails: readonly string[];
  readonly invites: readonly InvitedEmailRecord[];
}

export interface RemotePuzzleRecord {
  readonly seq?: number;
  readonly id: string;
  readonly seed: number;
  readonly engineVersion: string;
  readonly difficulty: 'easy' | 'medium' | 'hard';
  readonly techniquesRequired: readonly string[];
  readonly clues: string;
  readonly solution: string;
}

export interface DailySingleResponse {
  readonly date: string;
  readonly puzzle: RemotePuzzleRecord;
}

export interface DailyAllResponse {
  readonly date: string;
  readonly puzzles: {
    readonly easy: RemotePuzzleRecord;
    readonly medium: RemotePuzzleRecord;
    readonly hard: RemotePuzzleRecord;
  };
}

export interface BankPageResponse {
  readonly engineVersion: string;
  readonly difficulty: 'easy' | 'medium' | 'hard';
  readonly puzzles: readonly RemotePuzzleRecord[];
  readonly nextSeq: number;
  readonly hasMore: boolean;
}

export interface PullSyncResponse {
  readonly userId: string;
  readonly saves: readonly CloudSaveRecord[];
  readonly records: readonly PuzzleRecordLogEntry[];
  readonly preferences:
    | (SyncedProfilePreferences & {
        readonly userId: string;
        readonly serverUpdatedAt: string;
      })
    | null;
  readonly serverTime: string;
}

export interface PushSaveSlotRequest<TPayload = unknown> {
  readonly schemaVersion: number;
  readonly baseRevision: number;
  readonly force?: boolean;
  readonly puzzleId: string;
  readonly completed: boolean;
  readonly deleted: boolean;
  readonly elapsedMs: number;
  readonly filledCells: number;
  readonly payload: TPayload;
  readonly clientUpdatedAt: string;
}

export type SavePushResolution = 'applied' | 'auto_completed_local' | 'auto_completed_remote';

export type PushSaveSlotResult<TPayload = unknown> =
  | {
      readonly ok: true;
      readonly resolution: SavePushResolution;
      readonly save: CloudSaveRecord<TPayload>;
    }
  | {
      readonly ok: false;
      readonly kind: 'conflict';
      readonly serverSave: CloudSaveRecord<TPayload>;
    }
  | {
      readonly ok: false;
      readonly kind: 'offline' | 'unauthorized' | 'too_large' | 'error';
      readonly message?: string;
    };

export interface PushRecordsBatchItem {
  readonly gameId: string;
  readonly puzzleId: string;
  readonly difficulty: string;
  readonly mode: 'standard' | 'daily';
  readonly dailyDate?: string;
  readonly status: 'started' | 'completed';
  readonly elapsedMs: number;
  readonly hintsUsed: number;
  readonly startedAt: string;
  readonly completedAt?: string;
}

export interface PushRecordsBatchResponse {
  readonly appliedCount: number;
  readonly records: readonly PuzzleRecordLogEntry[];
}

export interface PushPreferencesResponse {
  readonly preferences: SyncedProfilePreferences & {
    readonly userId: string;
    readonly serverUpdatedAt: string;
  };
  readonly applied: boolean;
}

export type SubmitLeaderboardResultOutcome =
  | { readonly ok: true; readonly result: LeaderboardSubmissionResult }
  | {
      readonly ok: false;
      readonly kind: 'rejected';
      readonly code: string;
      readonly message: string;
    }
  | {
      readonly ok: false;
      readonly kind: 'unauthorized' | 'offline' | 'error';
      readonly message?: string;
    };

export interface CreateRoomRequest {
  readonly gameId?: RoomGameId;
  readonly difficulty?: RoomDifficulty;
  readonly hintsAllowed?: boolean;
  readonly wordtilesMode?: RoomWordtilesMode;
  readonly hardMode?: boolean;
  readonly wordsearchTheme?: string;
}

export interface RoomEnvelopeResponse {
  readonly room: RoomSnapshot;
}

export interface RoomSummaryResponse {
  readonly room: RoomSummary;
}

export interface SyncApiClient {
  pullSync(options?: {
    readonly gameId?: string;
    readonly since?: string;
  }): Promise<ApiResult<PullSyncResponse>>;
  pushSaveSlot<TPayload = unknown>(
    gameId: string,
    slot: string,
    body: PushSaveSlotRequest<TPayload>,
    options?: { readonly keepalive?: boolean },
  ): Promise<PushSaveSlotResult<TPayload>>;
  pushRecordsBatch(
    records: readonly PushRecordsBatchItem[],
    options?: { readonly keepalive?: boolean },
  ): Promise<ApiResult<PushRecordsBatchResponse>>;
  pushPreferences(
    prefs: SyncedProfilePreferences,
    options?: { readonly keepalive?: boolean },
  ): Promise<ApiResult<PushPreferencesResponse>>;
  submitLeaderboardResult(
    payload: LeaderboardSubmissionPayload,
    options?: { readonly keepalive?: boolean },
  ): Promise<SubmitLeaderboardResultOutcome>;
}
