import {
  createDefaultProfileSettings,
  type AudioService,
  type GameStorageService,
  type Profile,
  type ShellServices,
} from '@hearthside/game-core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { BackgammonGameState, BackgammonSeatSnapshot, BackgammonStep } from '../types';
import type { BackgammonWasmClient } from '../wasm/backgammonWasmClient';
import { BackgammonGame } from './BackgammonGame';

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

function makeState(): BackgammonGameState {
  const points = Array<number>(24).fill(0);
  points[23] = 2;
  points[12] = 5;
  points[7] = 3;
  points[5] = 5;
  points[0] = -2;
  points[11] = -5;
  points[16] = -3;
  points[18] = -5;
  return {
    seed: 1,
    options: { matchTarget: 1, doublingCube: false, showPipCount: true },
    seats: [
      { index: 0, kind: 'human', displayName: 'Alex' },
      { index: 1, kind: 'cpu', displayName: 'Leo', characterId: 'leo', difficulty: 'easy' },
    ],
    points,
    bar: [0, 0],
    borneOff: [0, 0],
    pipCounts: [167, 167],
    turn: 0,
    phase: 'moving',
    gameNumber: 1,
    rollSeq: 1,
    dice: [5, 3],
    remainingDice: [5, 3],
    cubeValue: 1,
    cubeOwner: -1,
    cubeOfferer: -1,
    matchScores: [0, 0],
    winnerSeat: -1,
    lastPointsWon: 0,
    lastTurnBlocked: false,
    gammons: [0, 0],
    backgammons: [0, 0],
    barHits: [0, 0],
    moveCount: 0,
    lastBanner: 'Opening roll 5–3: Alex moves first!',
  };
}

const LEGAL_STEPS: readonly BackgammonStep[] = [
  { from: 23, to: 18, die: 5 },
  { from: 23, to: 20, die: 3 },
];

describe('BackgammonGame', () => {
  it('highlights legal destinations when selecting a checker with multiple moves and dispatches move', async () => {
    const initial = makeState();
    const afterMove: BackgammonGameState = {
      ...initial,
      remainingDice: [3],
      moveCount: 1,
      lastBanner: 'Moved.',
    };
    const applyAction = vi.fn(async () => ({ state: afterMove, events: [] }));
    const mockClient: BackgammonWasmClient = {
      newGame: vi.fn(async () => ({ state: initial, events: ['game_start'] })),
      applyAction,
      computeBotAction: vi.fn(async () => ({ type: 'confirm_turn' as const })),
      snapshotForSeat: vi.fn(async (st): Promise<BackgammonSeatSnapshot> => ({
        ...st,
        viewerSeat: 0,
        legalSteps: st.moveCount === 0 ? LEGAL_STEPS : [],
        canUndoStep: st.moveCount > 0,
        canConfirmTurn: st.moveCount > 0,
        canOfferDouble: false,
      })),
      dispose: vi.fn(),
    };

    render(<BackgammonGame services={makeServices()} wasmClientFactory={() => mockClient} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));

    await waitFor(() => {
      expect(screen.getByTestId('backgammon-board')).toBeInTheDocument();
      expect(screen.getByTestId('dice-tray')).toBeInTheDocument();
    });

    const source24 = screen.getByRole('button', { name: /Point 24, 2 Ivory checkers, movable/i });
    fireEvent.click(source24);

    const dest21 = screen.getByRole('button', { name: /Point 21, empty, move here/i });
    expect(dest21).toHaveAttribute('data-legal-dest', 'true');

    fireEvent.click(dest21);
    await waitFor(() => {
      expect(applyAction).toHaveBeenCalledWith(initial, 0, {
        type: 'move',
        from: 23,
        to: 20,
        die: 3,
      });
    });
  });

  it('handles null remainingDice from Go JSON cleanly without crashing', async () => {
    const rollingState = {
      ...makeState(),
      phase: 'rolling' as const,
      remainingDice: null as unknown as readonly number[],
    };
    const mockClient: BackgammonWasmClient = {
      newGame: vi.fn(async () => ({ state: rollingState, events: ['game_start'] })),
      applyAction: vi.fn(async () => ({ state: rollingState, events: [] })),
      computeBotAction: vi.fn(async () => ({ type: 'roll' as const })),
      snapshotForSeat: vi.fn(async (st): Promise<BackgammonSeatSnapshot> => ({
        ...st,
        viewerSeat: 0,
        legalSteps: [],
        canUndoStep: false,
        canConfirmTurn: false,
        canOfferDouble: false,
      })),
      dispose: vi.fn(),
    };

    render(<BackgammonGame services={makeServices()} wasmClientFactory={() => mockClient} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));

    await waitFor(() => {
      expect(screen.getByTestId('backgammon-board')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Roll Dice' })).toBeInTheDocument();
    });
  });
});
