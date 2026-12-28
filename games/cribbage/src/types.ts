import type { CharacterId, CpuDifficulty } from '@hearthside/card-table';

export type CribbagePhase =
  | 'crib_discard'
  | 'cut_starter'
  | 'pegging'
  | 'show_non_dealer'
  | 'show_dealer'
  | 'show_crib'
  | 'hand_summary'
  | 'finished';

export type CribbageTargetScore = 61 | 121;

export interface CribbageOptions {
  readonly targetScore: CribbageTargetScore;
  readonly muggins: boolean;
}

export interface CribbageSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly displayName: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
  readonly avatarId?: string;
  readonly accentColor?: string;
  readonly userId?: string;
}

export interface CribbageScoreItem {
  readonly category: string;
  readonly label: string;
  readonly points: number;
  readonly cards?: readonly string[];
}

export interface CribbageHandScore {
  readonly total: number;
  readonly breakdown: readonly CribbageScoreItem[];
}

export interface CribbagePeggingEntry {
  readonly seat: number;
  readonly card: string;
  readonly count: number;
  readonly items?: readonly CribbageScoreItem[];
  readonly points?: number;
}

export interface CribbageShowReveal {
  readonly ownerSeat: number;
  readonly ownerLane: number;
  readonly isCrib: boolean;
  readonly hand: readonly string[];
  readonly starter: string;
  readonly score: CribbageHandScore;
  readonly claimedPoints?: number;
  readonly mugginsPoints?: number;
  readonly label: string;
}

export interface CribbageGameState {
  readonly seed: number;
  readonly options: CribbageOptions;
  readonly seats: readonly CribbageSeat[];
  readonly laneCount: number;
  readonly phase: CribbagePhase;
  readonly handNumber: number;
  readonly dealer: number;
  readonly turn: number;
  readonly scores: readonly number[];
  readonly prevScores: readonly number[];
  readonly discardDone: readonly boolean[];
  readonly pegCount: number;
  readonly pegSeq: readonly string[];
  readonly pegHistory: readonly CribbagePeggingEntry[];
  readonly winnerLane: number;
  readonly skunk?: boolean;
  readonly doubleSkunk?: boolean;
  readonly lastBanner?: string;
  readonly actionSeq: number;
}

export interface CribbageSeatSnapshot {
  readonly phase: CribbagePhase;
  readonly options: CribbageOptions;
  readonly handNumber: number;
  readonly dealer: number;
  readonly turn: number;
  readonly viewerSeat: number;
  readonly viewerLane: number;
  readonly laneCount: number;
  readonly targetScore: CribbageTargetScore;
  readonly scores: readonly number[];
  readonly prevScores: readonly number[];
  readonly myHand: readonly string[];
  readonly myPegHand: readonly string[];
  readonly myDiscardDone: boolean;
  readonly opponentCounts: readonly number[];
  readonly discardDone: readonly boolean[];
  readonly discardCount: number;
  readonly cribCount: number;
  readonly cribCards?: readonly string[];
  readonly starter?: string;
  readonly pegCount: number;
  readonly pegSeq: readonly string[];
  readonly pegHistory: readonly CribbagePeggingEntry[];
  readonly passed: readonly boolean[];
  readonly canSayGo: boolean;
  readonly currentShow?: CribbageShowReveal;
  readonly handShows?: readonly CribbageShowReveal[];
  readonly winnerLane: number;
  readonly winnerSeats?: readonly number[];
  readonly skunk?: boolean;
  readonly doubleSkunk?: boolean;
  readonly lastBanner?: string;
  readonly lastScoreDelta?: number;
  readonly lastScoreLane: number;
  readonly seats: readonly CribbageSeat[];
}

export type CribbageAction =
  | { readonly type: 'discard_crib'; readonly cards: readonly string[] }
  | { readonly type: 'cut_starter' }
  | { readonly type: 'play_card'; readonly card: string }
  | { readonly type: 'go' }
  | { readonly type: 'ack_show' }
  | { readonly type: 'claim_score'; readonly claimPoints: number }
  | { readonly type: 'next_hand' };

export interface CribbageSaveState {
  readonly state: CribbageGameState;
  readonly options: CribbageOptions;
  readonly elapsedMs: number;
}

export interface CribbageLaunchMode {
  readonly mode: 'solo' | 'online';
  readonly slot: 'solo' | 'online';
  readonly roomCode?: string;
}
