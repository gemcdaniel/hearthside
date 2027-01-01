import type { AudioService } from './audio';
import type { FamilyWordChallengeService } from './challenge';
import type { LeaderboardService } from './leaderboard';
import type { Profile, ProfileSettings } from './profile';
import type { HeadToHeadMatchService } from './room';
import type { GameStorageService, PuzzleSyncService, SaveSlotSummary } from './storage';
import type { CloudSyncService, PuzzleRecordLogEntry, SaveSummaryMetadata } from './sync';

export type GameCategory = 'puzzle' | 'card' | 'board' | 'dice' | 'arcade';

export interface GameModeDescriptor {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
}

export interface GameMetadata {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: GameCategory;
  readonly icon: string;
  readonly playerBadge?: string;
  readonly supportedModes: readonly GameModeDescriptor[];
  readonly supportsOffline: boolean;
  readonly engineVersion?: string;
}

export interface GameEvent<TType extends string = string, TPayload = unknown> {
  readonly type: TType;
  readonly payload: TPayload;
  readonly timestampMs: number;
}

export type GameReducer<TState, TEvent extends GameEvent> = (
  state: TState,
  event: TEvent,
) => TState;

export interface GamePluginDescriptor {
  readonly metadata: GameMetadata;
  readonly schemaVersion: number;
}

export interface GamePlugin<
  TState = unknown,
  TEvent extends GameEvent = GameEvent,
  TStats = unknown,
> extends GamePluginDescriptor {
  readonly createInitialState: () => TState;
  readonly reduce: GameReducer<TState, TEvent>;
  readonly serializeState: (state: TState) => string;
  readonly deserializeState: (raw: string) => TState;
  readonly extractStats: (state: TState) => TStats;
  readonly extractSaveSummary: (state: TState) => SaveSummaryMetadata;
  readonly recomputeStatsFromRecords?: (
    records: readonly PuzzleRecordLogEntry[],
    legacyBaseline?: TStats,
  ) => TStats;
}

export interface ShellServices {
  readonly activeProfile: Profile;
  readonly settings: ProfileSettings;
  readonly storage: GameStorageService;
  readonly audio: AudioService;
  readonly puzzleSync?: PuzzleSyncService;
  readonly sync?: CloudSyncService;
  readonly leaderboards?: LeaderboardService;
  readonly headToHead?: HeadToHeadMatchService;
  readonly challenges?: FamilyWordChallengeService;
  readonly onUpdateSettings?: (next: ProfileSettings) => void;
  readonly onExitToLibrary: () => void;
}

export interface GameGameplaySettingsProps {
  readonly settings: ProfileSettings;
  readonly onUpdateSettings: (next: ProfileSettings) => void;
}

export interface GameLibraryExtrasProps {
  readonly activeProfile: Profile;
  readonly storage: GameStorageService;
  readonly savedSlots: Readonly<Record<string, SaveSlotSummary>>;
  readonly refreshVersion: number;
  readonly onLaunchMode: (modeId?: string) => void;
}

export interface GameCardExtrasProps {
  readonly onLaunchMode: (modeId: string) => void;
}

export type GameDailyTierStatusKind = 'not_started' | 'in_progress' | 'solved';

export interface GameDailyTierStatus {
  readonly id: string;
  readonly label: string;
  readonly slot: string;
  readonly status: GameDailyTierStatusKind;
  readonly elapsedMs?: number;
  readonly filledCells?: number;
}

export interface GameDifficultyBest {
  readonly id: string;
  readonly label: string;
  readonly bestTimeMs: number | null;
  readonly gamesWon: number;
}

export interface GamePlayerSummary {
  readonly gamesStarted: number;
  readonly gamesWon: number;
  readonly winRatePercent: number;
  readonly currentDailyStreak: number;
  readonly bestDailyStreak: number;
  readonly bestTimes: readonly GameDifficultyBest[];
  readonly dailyDate?: string;
  readonly dailyTiers?: readonly GameDailyTierStatus[];
  readonly totalCells?: number;
}
