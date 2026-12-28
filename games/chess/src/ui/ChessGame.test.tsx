import {
  createDefaultProfileSettings,
  type AudioService,
  type GameStorageService,
  type Profile,
  type ShellServices,
} from '@hearthside/game-core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ChessGameState, ChessMove, ChessSeatSnapshot } from '../types';
import type { ChessWasmClient } from '../wasm/chessWasmClient';
import { ChessGame } from './ChessGame';

const NOOP_AUDIO: AudioService = {
  unlock: async () => {},
  playSfx: () => {},
  setSfxEnabled: () => {},
  setSfxVolume: () => {},
  setMusicEnabled: () => {},
  setMusicVolume: () => {},
  playMusicTrack: () => {},
  stopMusic: () => {},
};

const NOOP_STORAGE: GameStorageService = {
  loadSave: async () => null,
  saveGame: async () => {},
  deleteSave: async () => {},
  listSaves: async () => [],
  loadStats: async () => null,
  saveStats: async () => {},
  recordCompletedPuzzle: async () => {},
  listCompletedPuzzles: async () => [],
  loadCachedPuzzle: async () => null,
  saveCachedPuzzle: async () => {},
};

function makeServices(): ShellServices {
  const profile: Profile = {
    id: 'guest',
    name: 'Alex',
    avatarId: 'fox',
    accentColor: 'cobalt',
    createdAt: '2026-12-28T00:00:00.000Z',
    isGuest: true,
  };
  return {
    activeProfile: profile,
    settings: createDefaultProfileSettings('light'),
    storage: NOOP_STORAGE,
    audio: NOOP_AUDIO,
    onExitToLibrary: vi.fn(),
  };
}

function emptyBoard(): number[] {
  return Array.from({ length: 64 }, () => 0);
}

function makeState(overrides: Partial<ChessGameState> = {}): ChessGameState {
  const board = emptyBoard();
  // Standard minimal opening subset: white king e1 (60), black king e8 (4), white pawn e2 (52), black pawn d3 (43)
  board[4] = -6;
  board[60] = 6;
  board[52] = 1;
  board[43] = -1;
  return {
    seed: 1,
    options: { playAs: 'white', moveHints: true, allowUndo: true },
    seats: [
      { index: 0, kind: 'human', displayName: 'Alex' },
      {
        index: 1,
        kind: 'cpu',
        displayName: 'Nana Ruth',
        characterId: 'nana_ruth',
        difficulty: 'easy',
      },
    ],
    board,
    whiteSeat: 0,
    sideToMove: 0,
    turn: 0,
    castlingRights: 0,
    enPassantSq: -1,
    halfMoveClock: 0,
    fullMoveNumber: 1,
    phase: 'playing',
    winnerSeat: -1,
    isTie: false,
    inCheck: false,
    checkedKingSquare: -1,
    capturedByWhite: [],
    capturedByBlack: [],
    materialAdvantage: 0,
    moveLog: [],
    drawOfferedBy: -1,
    checkmates: [0, 0],
    promotions: [0, 0],
    castles: [0, 0],
    queenCaptures: [0, 0],
    moveCount: 0,
    lastBanner: 'White to move',
    ...overrides,
  };
}

function toSnapshot(st: ChessGameState, legalMoves: ChessMove[]): ChessSeatSnapshot {
  return { ...st, viewerSeat: 0, legalMoves };
}

describe('ChessGame', () => {
  it('orients board to black when playing as black', async () => {
    const state = makeState({ whiteSeat: 1, turn: 1 });
    const mockClient: ChessWasmClient = {
      newGame: vi.fn(async () => ({ state, events: ['game_start'] })),
      applyAction: vi.fn(async () => ({ state, events: [] })),
      computeBotAction: vi.fn(async () => ({ type: 'move' as const, from: 52, to: 36 })),
      snapshotForSeat: vi.fn(async (st) => toSnapshot(st, [])),
      dispose: vi.fn(),
    };

    render(<ChessGame services={makeServices()} wasmClientFactory={() => mockClient} />);
    fireEvent.click(screen.getByRole('button', { name: 'Black' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));

    await waitFor(() => {
      expect(screen.getByTestId('chess-board')).toHaveAttribute('data-orientation', 'black');
    });
  });

  it('shows legal move dots and capture rings when selecting a piece', async () => {
    const state = makeState();
    const legalMoves: ChessMove[] = [
      { from: 52, to: 44 },
      { from: 52, to: 36 },
      { from: 52, to: 43, isCapture: true },
    ];
    const mockClient: ChessWasmClient = {
      newGame: vi.fn(async () => ({ state, events: ['game_start'] })),
      applyAction: vi.fn(async () => ({ state, events: [] })),
      computeBotAction: vi.fn(async () => ({ type: 'move' as const, from: 4, to: 5 })),
      snapshotForSeat: vi.fn(async (st) => toSnapshot(st, legalMoves)),
      dispose: vi.fn(),
    };

    render(<ChessGame services={makeServices()} wasmClientFactory={() => mockClient} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));

    await waitFor(() => {
      expect(screen.getByTestId('chess-board')).toBeInTheDocument();
    });

    const e2 = screen.getByRole('button', { name: /^e2 white pawn/i });
    fireEvent.click(e2);

    const e3 = screen.getByRole('button', { name: /^e3 empty, move here/i });
    const e4 = screen.getByRole('button', { name: /^e4 empty, move here/i });
    const d3 = screen.getByRole('button', { name: /^d3 black pawn, capture/i });
    expect(e3.querySelector('.hs-ch-hint-dot')).not.toBeNull();
    expect(e4.querySelector('.hs-ch-hint-dot')).not.toBeNull();
    expect(d3.querySelector('.hs-ch-hint-ring')).not.toBeNull();
  });

  it('opens pawn promotion picker and dispatches chosen promotion piece', async () => {
    const board = emptyBoard();
    board[4] = -6;
    board[60] = 6;
    board[8] = 1; // white pawn on a7 (row 1, col 0) ready to promote on a8 (0)
    const state = makeState({ board });
    const promoMoves: ChessMove[] = [
      { from: 8, to: 0, promotion: 'q' },
      { from: 8, to: 0, promotion: 'r' },
      { from: 8, to: 0, promotion: 'b' },
      { from: 8, to: 0, promotion: 'n' },
    ];
    const nextBoard = [...board];
    nextBoard[8] = 0;
    nextBoard[0] = 4; // rook
    const afterPromo = makeState({
      board: nextBoard,
      turn: 1,
      sideToMove: 1,
      moveCount: 1,
      promotions: [1, 0],
      lastBanner: 'Alex promoted to Rook!',
    });

    const applyAction = vi.fn(async () => ({ state: afterPromo, events: ['chess_promotion'] }));
    const mockClient: ChessWasmClient = {
      newGame: vi.fn(async () => ({ state, events: ['game_start'] })),
      applyAction,
      computeBotAction: vi.fn(async () => ({ type: 'move' as const, from: 4, to: 5 })),
      snapshotForSeat: vi.fn(async (st) => toSnapshot(st, st.turn === 0 ? promoMoves : [])),
      dispose: vi.fn(),
    };

    render(<ChessGame services={makeServices()} wasmClientFactory={() => mockClient} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));

    await waitFor(() => {
      expect(screen.getByTestId('chess-board')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^a7 white pawn/i }));
    fireEvent.click(screen.getByRole('button', { name: /^a8 empty, move here/i }));

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /Choose promotion piece/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Promote to Rook' }));

    await waitFor(() => {
      expect(applyAction).toHaveBeenCalledWith(state, 0, {
        type: 'move',
        from: 8,
        to: 0,
        promotion: 'r',
      });
    });
  });

  it('automatically triggers CPU opening move when player chooses Black', async () => {
    const startBoard = emptyBoard();
    startBoard[4] = -6;
    startBoard[60] = 6;
    startBoard[12] = -1; // Black pawn e7
    startBoard[52] = 1; // White pawn e2 (CPU)
    const startState = makeState({
      board: startBoard,
      whiteSeat: 1,
      sideToMove: 0,
      turn: 1,
      moveCount: 0,
      lastBanner: 'Nana Ruth (White) to move',
    });
    const afterCpuBoard = [...startBoard];
    afterCpuBoard[52] = 0;
    afterCpuBoard[36] = 1; // e4
    const afterCpuState = makeState({
      board: afterCpuBoard,
      whiteSeat: 1,
      sideToMove: 1,
      turn: 0,
      moveCount: 1,
      lastMove: { from: 52, to: 36 },
      lastBanner: 'e4 — Alex to move',
    });

    const computeBotAction = vi.fn(async () => ({
      type: 'move' as const,
      from: 52,
      to: 36,
    }));
    const applyAction = vi.fn(async () => ({
      state: afterCpuState,
      events: ['game_start'],
    }));
    const mockClient: ChessWasmClient = {
      newGame: vi.fn(async () => ({ state: startState, events: ['game_start'] })),
      applyAction,
      computeBotAction,
      snapshotForSeat: vi.fn(async (st) => toSnapshot(st, [])),
      dispose: vi.fn(),
    };

    render(<ChessGame services={makeServices()} wasmClientFactory={() => mockClient} />);
    fireEvent.click(screen.getByRole('button', { name: 'Black' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));

    await waitFor(
      () => {
        expect(computeBotAction).toHaveBeenCalledTimes(1);
        expect(applyAction).toHaveBeenCalledWith(startState, 1, {
          type: 'move',
          from: 52,
          to: 36,
        });
        expect(screen.getByText('Your Move')).toBeInTheDocument();
      },
      { timeout: 2500 },
    );
  });
});
