export type FamilyWordChallengeMode = '4-letter' | '5-letter' | '6-letter';
export type FamilyWordChallengeAttemptStatus = 'not_started' | 'playing' | 'won' | 'lost';
export type FamilyWordChallengeTileState = 'absent' | 'present' | 'correct';

export interface FamilyWordChallengePlayer {
  readonly userId: string;
  readonly nickname: string;
  readonly avatarSource: 'google' | 'preset';
  readonly presetAvatarId: string;
  readonly avatarUrl?: string;
  readonly accent: string;
  readonly isChild: boolean;
}

export interface FamilyWordChallengeResultRow extends FamilyWordChallengePlayer {
  readonly status: 'won' | 'lost';
  readonly guessesUsed: number;
  readonly elapsedMs: number;
  readonly completedAt: string;
}

export interface FamilyWordChallengeEvaluatedRow {
  readonly word: string;
  readonly states: readonly FamilyWordChallengeTileState[];
}

export interface FamilyWordChallengeSummary {
  readonly id: string;
  readonly creator: FamilyWordChallengePlayer;
  readonly mode: FamilyWordChallengeMode;
  readonly wordLength: number;
  readonly maxGuesses: number;
  readonly hardMode: boolean;
  readonly createdAt: string;
  readonly isCreator: boolean;
  readonly canArchive: boolean;
  readonly myStatus: FamilyWordChallengeAttemptStatus;
  readonly myGuessesUsed: number;
  readonly myElapsedMs: number;
  readonly results: readonly FamilyWordChallengeResultRow[];
  readonly secretWord?: string;
}

export interface FamilyWordChallengeDetail extends FamilyWordChallengeSummary {
  readonly rows: readonly FamilyWordChallengeEvaluatedRow[];
}

export type FamilyWordChallengeSubmitOutcome =
  | { readonly ok: true; readonly detail: FamilyWordChallengeDetail }
  | { readonly ok: false; readonly code?: string; readonly message: string };

export interface FamilyWordChallengeService {
  getChallenge(challengeId: string): Promise<FamilyWordChallengeDetail>;
  submitGuess(
    challengeId: string,
    word: string,
    elapsedMs: number,
  ): Promise<FamilyWordChallengeSubmitOutcome>;
}
