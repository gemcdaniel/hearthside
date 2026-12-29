import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';

export type BackgammonPhase = 'rolling' | 'moving' | 'cube_response' | 'game_over' | 'finished';

export interface BackgammonOptions {
  readonly matchTarget: 1 | 3 | 5;
  readonly doublingCube: boolean;
  readonly showPipCount: boolean;
}

export interface BackgammonSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly displayName: string;
  readonly avatarId?: string;
  readonly accentColor?: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
}

export interface BackgammonStep {
  readonly from: number;
  readonly to: number;
  readonly die: number;
  readonly hit?: boolean;
}

export type BackgammonAction =
  | { readonly type: 'roll' }
  | { readonly type: 'move'; readonly from: number; readonly to: number; readonly die: number }
  | { readonly type: 'undo_step' }
  | { readonly type: 'confirm_turn' }
  | { readonly type: 'offer_double' }
  | { readonly type: 'accept_double' }
  | { readonly type: 'drop_double' }
  | { readonly type: 'next_game' };

export interface BackgammonGameState {
  readonly seed: number;
  readonly options: BackgammonOptions;
  readonly seats: readonly BackgammonSeat[];
  readonly points: readonly number[];
  readonly bar: readonly number[];
  readonly borneOff: readonly number[];
  readonly pipCounts: readonly number[];
  readonly turn: number;
  readonly phase: BackgammonPhase;
  readonly gameNumber: number;
  readonly rollSeq: number;
  readonly dice: readonly number[];
  readonly remainingDice: readonly number[];
  readonly pendingSteps?: readonly BackgammonStep[];
  readonly cubeValue: number;
  readonly cubeOwner: number;
  readonly cubeOfferer: number;
  readonly matchScores: readonly number[];
  readonly winnerSeat: number;
  readonly lastWinType?: string;
  readonly lastPointsWon: number;
  readonly lastTurnBlocked: boolean;
  readonly gammons: readonly number[];
  readonly backgammons: readonly number[];
  readonly barHits: readonly number[];
  readonly moveCount: number;
  readonly lastBanner: string;
  readonly lastStep?: BackgammonStep;
}

export interface BackgammonSeatSnapshot extends BackgammonGameState {
  readonly viewerSeat: number;
  readonly legalSteps: readonly BackgammonStep[];
  readonly canUndoStep: boolean;
  readonly canConfirmTurn: boolean;
  readonly canOfferDouble: boolean;
}

export interface BackgammonSaveState {
  readonly state: BackgammonGameState;
  readonly options: BackgammonOptions;
  readonly elapsedMs: number;
}

export interface BackgammonLaunchMode {
  readonly mode: 'solo' | 'pass_and_play' | 'online';
  readonly slot: 'solo' | 'pass_and_play' | 'online';
  readonly roomCode?: string;
}
