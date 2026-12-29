import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';

export type ChessPhase = 'playing' | 'finished';
export type ChessPlayAs = 'white' | 'black' | 'random';
export type ChessPromotionPiece = 'q' | 'r' | 'b' | 'n';

export interface ChessOptions {
  readonly playAs: ChessPlayAs;
  readonly moveHints: boolean;
  readonly allowUndo: boolean;
}

export interface ChessSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly displayName: string;
  readonly avatarId?: string;
  readonly accentColor?: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
}

export interface ChessMove {
  readonly from: number;
  readonly to: number;
  readonly promotion?: ChessPromotionPiece;
  readonly isCapture?: boolean;
  readonly isCastle?: boolean;
  readonly isEnPassant?: boolean;
}

export interface ChessLastMove {
  readonly from: number;
  readonly to: number;
}

export type ChessAction =
  | {
      readonly type: 'move';
      readonly from: number;
      readonly to: number;
      readonly promotion?: ChessPromotionPiece;
    }
  | { readonly type: 'resign' }
  | { readonly type: 'offer_draw' }
  | { readonly type: 'accept_draw' }
  | { readonly type: 'decline_draw' };

export interface ChessGameState {
  readonly seed: number;
  readonly options: ChessOptions;
  readonly seats: readonly ChessSeat[];
  readonly board: readonly number[];
  readonly whiteSeat: number;
  readonly sideToMove: 0 | 1;
  readonly turn: number;
  readonly castlingRights: number;
  readonly enPassantSq: number;
  readonly halfMoveClock: number;
  readonly fullMoveNumber: number;
  readonly phase: ChessPhase;
  readonly result?: string;
  readonly winnerSeat: number;
  readonly winnerSeats?: readonly number[];
  readonly isTie: boolean;
  readonly inCheck: boolean;
  readonly checkedKingSquare: number;
  readonly lastMove?: ChessLastMove;
  readonly capturedByWhite: readonly string[];
  readonly capturedByBlack: readonly string[];
  readonly materialAdvantage: number;
  readonly moveLog: readonly string[];
  readonly drawOfferedBy: number;
  readonly checkmates: readonly number[];
  readonly promotions: readonly number[];
  readonly castles: readonly number[];
  readonly queenCaptures: readonly number[];
  readonly moveCount: number;
  readonly lastBanner: string;
}

export interface ChessSeatSnapshot extends ChessGameState {
  readonly viewerSeat: number;
  readonly legalMoves: readonly ChessMove[];
}

export interface ChessSaveState {
  readonly state: ChessGameState;
  readonly history?: readonly ChessGameState[];
  readonly options: ChessOptions;
  readonly elapsedMs: number;
}

export interface ChessLaunchMode {
  readonly mode: 'solo' | 'pass_and_play' | 'online';
  readonly slot: 'solo' | 'pass_and_play' | 'online';
  readonly roomCode?: string;
}
