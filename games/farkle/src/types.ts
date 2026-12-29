import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';

export interface FarkleOptions {
  readonly targetScore: 5000 | 10000;
  readonly openingThreshold: 0 | 500;
  readonly finalRound: boolean;
}

export const DEFAULT_FARKLE_OPTIONS: FarkleOptions = {
  targetScore: 10000,
  openingThreshold: 0,
  finalRound: true,
};

export interface FarkleSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly displayName: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
}

export interface FarkleAction {
  readonly type: 'roll' | 'toggle_select' | 'select_dice' | 'bank';
  readonly dieIndex?: number;
  readonly indices?: readonly number[];
}

export interface FarkleGameState {
  readonly seed: number;
  readonly options: FarkleOptions;
  readonly phase: 'playing' | 'finished';
  readonly seats: readonly FarkleSeat[];
  readonly scores: readonly number[];
  readonly turn: number;
  readonly rollSeq: number;
  readonly moveCount: number;
  readonly activeDice: readonly number[];
  readonly selectedMask: readonly boolean[];
  readonly eligibleMask: readonly boolean[];
  readonly lockedDice: readonly number[];
  readonly turnBank: number;
  readonly selectedScore: number;
  readonly selectionValid: boolean;
  readonly rollHasScoringCombo: boolean;
  readonly canRoll: boolean;
  readonly canBank: boolean;
  readonly hotDice: boolean;
  readonly farkled: boolean;
  readonly lastFarkleDice?: readonly number[];
  readonly lastFarkleSeat: number;
  readonly lastBanner?: string;
  readonly finalRoundActive: boolean;
  readonly finalRoundTriggerSeat: number;
  readonly finalRoundRemaining: readonly boolean[];
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie: boolean;
  readonly bestTurnBank: readonly number[];
  readonly hotDiceCount: readonly number[];
}

export interface FarkleSeatSnapshot {
  readonly options: FarkleOptions;
  readonly phase: 'playing' | 'finished';
  readonly seats: readonly FarkleSeat[];
  readonly scores: readonly number[];
  readonly turn: number;
  readonly viewerSeat: number;
  readonly moveCount: number;
  readonly activeDice: readonly number[];
  readonly selectedMask: readonly boolean[];
  readonly eligibleMask: readonly boolean[];
  readonly lockedDice: readonly number[];
  readonly turnBank: number;
  readonly selectedScore: number;
  readonly selectionValid: boolean;
  readonly rollHasScoringCombo: boolean;
  readonly canRoll: boolean;
  readonly canBank: boolean;
  readonly hotDice: boolean;
  readonly farkled: boolean;
  readonly lastFarkleDice?: readonly number[];
  readonly lastFarkleSeat: number;
  readonly lastBanner?: string;
  readonly finalRoundActive: boolean;
  readonly finalRoundTriggerSeat: number;
  readonly finalRoundRemaining: readonly boolean[];
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie: boolean;
  readonly bestTurnBank: readonly number[];
  readonly hotDiceCount: readonly number[];
}

export interface FarkleSaveState {
  readonly mode: 'solo' | 'pass_and_play';
  readonly state: FarkleGameState;
  readonly elapsedMs: number;
  readonly savedAt: string;
}

export interface FarkleLaunchMode {
  readonly mode: 'solo' | 'pass_and_play' | 'online';
  readonly slot: 'solo' | 'pass_and_play' | 'online';
  readonly roomCode?: string;
}
