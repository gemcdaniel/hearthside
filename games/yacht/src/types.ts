import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';

export type YachtCategory =
  | 'ones'
  | 'twos'
  | 'threes'
  | 'fours'
  | 'fives'
  | 'sixes'
  | 'three_of_a_kind'
  | 'four_of_a_kind'
  | 'full_house'
  | 'small_straight'
  | 'large_straight'
  | 'yacht'
  | 'chance';

export interface YachtCategoryMeta {
  readonly id: YachtCategory;
  readonly label: string;
  readonly shortLabel: string;
  readonly section: 'upper' | 'lower';
  readonly hint: string;
}

export const YACHT_CATEGORIES: readonly YachtCategoryMeta[] = [
  { id: 'ones', label: 'Ones', shortLabel: '1s', section: 'upper', hint: 'Sum of 1s' },
  { id: 'twos', label: 'Twos', shortLabel: '2s', section: 'upper', hint: 'Sum of 2s' },
  { id: 'threes', label: 'Threes', shortLabel: '3s', section: 'upper', hint: 'Sum of 3s' },
  { id: 'fours', label: 'Fours', shortLabel: '4s', section: 'upper', hint: 'Sum of 4s' },
  { id: 'fives', label: 'Fives', shortLabel: '5s', section: 'upper', hint: 'Sum of 5s' },
  { id: 'sixes', label: 'Sixes', shortLabel: '6s', section: 'upper', hint: 'Sum of 6s' },
  {
    id: 'three_of_a_kind',
    label: '3 of a Kind',
    shortLabel: '3-Kind',
    section: 'lower',
    hint: 'Sum of all dice',
  },
  {
    id: 'four_of_a_kind',
    label: '4 of a Kind',
    shortLabel: '4-Kind',
    section: 'lower',
    hint: 'Sum of all dice',
  },
  { id: 'full_house', label: 'Full House', shortLabel: 'Full H', section: 'lower', hint: '25 pts' },
  {
    id: 'small_straight',
    label: 'Sm Straight',
    shortLabel: 'Sm Str',
    section: 'lower',
    hint: '30 pts',
  },
  {
    id: 'large_straight',
    label: 'Lg Straight',
    shortLabel: 'Lg Str',
    section: 'lower',
    hint: '40 pts',
  },
  { id: 'yacht', label: 'Yacht', shortLabel: 'Yacht', section: 'lower', hint: '50 pts' },
  { id: 'chance', label: 'Chance', shortLabel: 'Chance', section: 'lower', hint: 'Sum of all' },
];

export interface YachtOptions {
  readonly yachtBonus: boolean;
}

export const DEFAULT_YACHT_OPTIONS: YachtOptions = {
  yachtBonus: true,
};

export interface YachtScorecard {
  readonly entries: Partial<Record<YachtCategory, number>>;
  readonly upperTotal: number;
  readonly upperBonus: number;
  readonly lowerTotal: number;
  readonly yachtBonus: number;
  readonly grandTotal: number;
}

export interface YachtSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly displayName: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
}

export interface YachtAction {
  readonly type: 'roll' | 'toggle_hold' | 'score_category';
  readonly dieIndex?: number;
  readonly category?: YachtCategory;
}

export interface YachtGameState {
  readonly seed: number;
  readonly options: YachtOptions;
  readonly phase: 'playing' | 'finished';
  readonly seats: readonly YachtSeat[];
  readonly scorecards: readonly YachtScorecard[];
  readonly dice: readonly number[];
  readonly held: readonly boolean[];
  readonly rollsRemaining: number;
  readonly turn: number;
  readonly round: number;
  readonly rollSeq: number;
  readonly moveCount: number;
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie: boolean;
  readonly lastBanner?: string;
  readonly lastScoredCategory?: YachtCategory;
  readonly lastScoredSeat: number;
  readonly lastScoredPoints: number;
  readonly lastYachtBonus?: boolean;
  readonly previewScores: Partial<Record<YachtCategory, number>>;
  readonly yachts: readonly number[];
  readonly upperBonuses: readonly number[];
}

export interface YachtSeatSnapshot {
  readonly options: YachtOptions;
  readonly phase: 'playing' | 'finished';
  readonly seats: readonly YachtSeat[];
  readonly scorecards: readonly YachtScorecard[];
  readonly dice: readonly number[];
  readonly held: readonly boolean[];
  readonly rollsRemaining: number;
  readonly turn: number;
  readonly round: number;
  readonly viewerSeat: number;
  readonly moveCount: number;
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie: boolean;
  readonly lastBanner?: string;
  readonly lastScoredCategory?: YachtCategory;
  readonly lastScoredSeat: number;
  readonly lastScoredPoints: number;
  readonly lastYachtBonus?: boolean;
  readonly previewScores: Partial<Record<YachtCategory, number>>;
  readonly yachts: readonly number[];
  readonly upperBonuses: readonly number[];
}

export interface YachtSaveState {
  readonly mode: 'solo' | 'pass_and_play';
  readonly state: YachtGameState;
  readonly elapsedMs: number;
  readonly savedAt: string;
}

export interface YachtLaunchMode {
  readonly mode: 'solo' | 'pass_and_play' | 'online';
  readonly slot: 'solo' | 'pass_and_play' | 'online';
  readonly roomCode?: string;
}
