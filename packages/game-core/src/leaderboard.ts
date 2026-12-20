export type LeaderboardMode = 'standard' | 'daily';
export type LeaderboardDifficulty = 'easy' | 'medium' | 'hard';
export type WordtilesLeaderboardDifficulty = '4-letter' | '5-letter' | '6-letter' | 'quordle';
export type AnyLeaderboardDifficulty = LeaderboardDifficulty | WordtilesLeaderboardDifficulty;

export interface LeaderboardEntry {
  readonly rank: number;
  readonly userId: string;
  readonly nickname: string;
  readonly avatarSource: 'google' | 'preset';
  readonly presetAvatarId: string;
  readonly avatarUrl?: string;
  readonly accent: string;
  readonly isChild: boolean;
  readonly elapsedMs: number;
  readonly hintsUsed: number;
  readonly guessesUsed?: number;
  readonly maxGuesses?: number;
  readonly hardMode?: boolean;
  readonly score?: number;
  readonly wordsFound?: number;
  readonly completedAt: string;
}

export interface DailyLeaderboardResponse {
  readonly gameId: string;
  readonly date: string;
  readonly difficulty: AnyLeaderboardDifficulty;
  readonly noHintsOnly: boolean;
  readonly hardModeOnly?: boolean;
  readonly entries: readonly LeaderboardEntry[];
}

export interface PuzzleLeaderboardResponse {
  readonly gameId: string;
  readonly puzzleId: string;
  readonly noHintsOnly: boolean;
  readonly hardModeOnly?: boolean;
  readonly entries: readonly LeaderboardEntry[];
}

export type LeaderboardResponse = DailyLeaderboardResponse | PuzzleLeaderboardResponse;

export interface DailyTierStatus {
  readonly solved: boolean;
  readonly elapsedMs?: number;
  readonly hintsUsed?: number;
  readonly guessesUsed?: number;
  readonly maxGuesses?: number;
  readonly hardMode?: boolean;
  readonly score?: number;
  readonly wordsFound?: number;
  readonly completedAt?: string;
}

export interface DailyUserSummary {
  readonly userId: string;
  readonly nickname: string;
  readonly avatarSource: 'google' | 'preset';
  readonly presetAvatarId: string;
  readonly avatarUrl?: string;
  readonly accent: string;
  readonly isChild: boolean;
  readonly easy: DailyTierStatus;
  readonly medium: DailyTierStatus;
  readonly hard: DailyTierStatus;
  readonly tiers?: Readonly<Record<string, DailyTierStatus>>;
}

export interface DailySummaryResponse {
  readonly gameId: string;
  readonly date: string;
  readonly users: readonly DailyUserSummary[];
}

export interface WordsearchFoundSelection {
  readonly startRow: number;
  readonly startCol: number;
  readonly endRow: number;
  readonly endCol: number;
}

export interface LettergridCellCoord {
  readonly row: number;
  readonly col: number;
}

export interface LettergridLeaderboardSubmission {
  readonly word?: string;
  readonly path?: readonly LettergridCellCoord[];
}

export interface LeaderboardSubmissionPayload {
  readonly profileId?: string;
  readonly gameId: string;
  readonly puzzleId: string;
  readonly mode: LeaderboardMode;
  readonly dailyDate?: string;
  readonly difficulty: AnyLeaderboardDifficulty;
  readonly solutionGrid?: string;
  readonly guesses?: readonly string[];
  readonly hardMode?: boolean;
  readonly foundSelections?: readonly WordsearchFoundSelection[];
  readonly submissions?: readonly LettergridLeaderboardSubmission[];
  readonly grid?: readonly boolean[];
  readonly revealed?: readonly boolean[];
  readonly crowns?: readonly boolean[];
  readonly elapsedMs: number;
  readonly hintsUsed: number;
  readonly completedAt: string;
}

export interface LeaderboardSubmissionResult {
  readonly created: boolean;
  readonly entry: LeaderboardEntry;
  readonly rank: number;
  readonly totalEntries: number;
}

export type LeaderboardSubmitOutcome =
  | { readonly status: 'submitted'; readonly result: LeaderboardSubmissionResult }
  | { readonly status: 'queued' }
  | { readonly status: 'skipped' };

export type LeaderboardOpenTarget =
  | {
      readonly kind: 'daily';
      readonly gameId?: string;
      readonly date?: string;
      readonly difficulty?: AnyLeaderboardDifficulty;
    }
  | {
      readonly kind: 'puzzle';
      readonly gameId?: string;
      readonly puzzleId: string;
      readonly label?: string;
    };

export interface LeaderboardService {
  submitResult(
    input: Omit<LeaderboardSubmissionPayload, 'profileId' | 'gameId'>,
  ): Promise<LeaderboardSubmitOutcome>;
  openLeaderboard(target: LeaderboardOpenTarget): void;
}
