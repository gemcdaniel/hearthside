import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';

export type DominoMode = 'draw' | 'block' | 'all_fives';
export type DominoTargetScore = 0 | 100 | 150;
export type DominoPhase = 'playing' | 'round_over' | 'finished';
export type DominoEnd = 'left' | 'right';

export interface DominoTile {
  readonly id: string;
  readonly low: number;
  readonly high: number;
}

export interface PlacedDominoTile {
  readonly tile: DominoTile;
  readonly leftPip: number;
  readonly rightPip: number;
  readonly isDouble: boolean;
  readonly exposedValue: number;
  readonly playedBy: number;
}

export interface DominoSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly displayName: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
  readonly avatarId?: string;
  readonly accentColor?: string;
}

export interface DominoOptions {
  readonly mode: DominoMode;
  readonly targetScore: DominoTargetScore;
}

export interface DominoLegalPlay {
  readonly tileId: string;
  readonly ends: readonly DominoEnd[];
}

export interface DominoLastMove {
  readonly seatIndex: number;
  readonly type: string;
  readonly tileId?: string;
  readonly end?: DominoEnd;
  readonly points?: number;
  readonly isDouble?: boolean;
  readonly openEndSum?: number;
}

export interface DominoAction {
  readonly type: 'play' | 'draw' | 'pass' | 'next_round';
  readonly tileId?: string;
  readonly end?: DominoEnd;
}

export interface DominoGameState {
  readonly seed: number;
  readonly options: DominoOptions;
  readonly seats: readonly DominoSeat[];
  readonly phase: DominoPhase;
  readonly roundNumber: number;
  readonly turn: number;
  readonly openingSeat: number;
  readonly hands: readonly (readonly DominoTile[])[];
  readonly boneyard: readonly DominoTile[];
  readonly chain: readonly PlacedDominoTile[];
  readonly leftEnd: number;
  readonly rightEnd: number;
  readonly consecutivePasses: number;
  readonly scores: readonly number[];
  readonly roundPoints: number;
  readonly roundWinner: number;
  readonly roundTied: boolean;
  readonly roundReason?: string;
  readonly winnerSeat: number;
  readonly isTie: boolean;
  readonly moveCount: number;
  readonly lastMove?: DominoLastMove;
  readonly lastBanner?: string;
  readonly highlights: readonly Readonly<Record<string, number>>[];
  readonly banterEvent?: string;
}

export interface DominoSeatSnapshot {
  readonly viewerSeat: number;
  readonly seed: number;
  readonly options: DominoOptions;
  readonly seats: readonly DominoSeat[];
  readonly phase: DominoPhase;
  readonly roundNumber: number;
  readonly turn: number;
  readonly openingSeat: number;
  readonly myHand: readonly DominoTile[];
  readonly handCounts: readonly number[];
  readonly boneyardCount: number;
  readonly chain: readonly PlacedDominoTile[];
  readonly leftEnd: number;
  readonly rightEnd: number;
  readonly openEndSum: number;
  readonly legalPlays: readonly DominoLegalPlay[];
  readonly canDraw: boolean;
  readonly canPass: boolean;
  readonly scores: readonly number[];
  readonly roundPoints: number;
  readonly roundWinner: number;
  readonly roundTied: boolean;
  readonly roundReason?: string;
  readonly winnerSeat: number;
  readonly isTie: boolean;
  readonly moveCount: number;
  readonly lastMove?: DominoLastMove;
  readonly lastBanner?: string;
  readonly revealedHands: readonly (readonly DominoTile[])[];
  readonly highlights: readonly Readonly<Record<string, number>>[];
  readonly banterEvent?: string;
}

export interface DominoLaunchMode {
  readonly mode: 'solo' | 'pass_and_play' | 'online';
  readonly slot: 'solo' | 'pass_and_play' | 'online';
  readonly roomCode?: string;
}

export interface DominoSaveState {
  readonly mode: 'solo' | 'pass_and_play';
  readonly state: DominoGameState;
  readonly options: DominoOptions;
  readonly elapsedMs: number;
}
