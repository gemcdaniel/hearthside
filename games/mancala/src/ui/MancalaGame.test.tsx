import {
  createDefaultProfileSettings,
  type AudioService,
  type GameStorageService,
  type Profile,
  type ShellServices,
} from '@hearthside/game-core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { MancalaGameState, MancalaSeatSnapshot } from '../types';
import type { MancalaWasmClient } from '../wasm/mancalaWasmClient';
import { MancalaGame } from './MancalaGame';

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

function makeState(overrides: Partial<MancalaGameState> = {}): MancalaGameState {
  return {
    seed: 1,
    options: { stonesPerPit: 4, captureRule: true },
    seats: [
      { index: 0, kind: 'human', displayName: 'Alex' },
      { index: 1, kind: 'cpu', displayName: 'Barnaby', characterId: 'barnaby', difficulty: 'easy' },
    ],
    pits: [4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0],
    turn: 0,
    phase: 'playing',
    moveCount: 0,
    winnerSeat: -1,
    isTie: false,
    extraTurns: [0, 0],
    captures: [0, 0],
    lastPit: -1,
    lastExtraTurn: false,
    lastCapturePit: -1,
    lastCapturedCount: 0,
    lastBanner: 'Alex to sow first',
    ...overrides,
  };
}

function toSnapshot(st: MancalaGameState): MancalaSeatSnapshot {
  return {
    ...st,
    viewerSeat: 0,
    stores: [st.pits[6] ?? 0, st.pits[13] ?? 0],
    legalPits: [0, 1, 2, 3, 4, 5].filter((i) => (st.pits[i] ?? 0) > 0),
  };
}

describe('MancalaGame', () => {
  it('starts a solo match, sows from a legal pit, and displays extra-turn updates', async () => {
    const initial = makeState();
    const afterSow = makeState({
      pits: [4, 4, 0, 5, 5, 5, 1, 4, 4, 4, 4, 4, 4, 0],
      moveCount: 1,
      extraTurns: [1, 0],
      lastPit: 2,
      lastSowingSteps: [3, 4, 5, 6],
      lastExtraTurn: true,
      lastBanner: 'Alex landed in store — go again!',
    });

    const applyAction = vi.fn(async () => ({ state: afterSow, events: ['mancala_extra_turn'] }));
    const mockClient: MancalaWasmClient = {
      newGame: vi.fn(async () => ({ state: initial, events: ['game_start'] })),
      applyAction,
      computeBotAction: vi.fn(async () => ({ type: 'sow' as const, pit: 7 })),
      snapshotForSeat: vi.fn(async (st) => toSnapshot(st)),
      dispose: vi.fn(),
    };

    render(<MancalaGame services={makeServices()} wasmClientFactory={() => mockClient} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));

    await waitFor(() => {
      expect(screen.getByTestId('mancala-board')).toBeInTheDocument();
    });

    const pit2 = screen.getByRole('button', { name: /Your pit 3, 4 stones, click to sow/i });
    fireEvent.click(pit2);

    await waitFor(() => {
      expect(applyAction).toHaveBeenCalledWith(initial, 0, { type: 'sow', pit: 2 });
    });
    expect(screen.getByText('Extra Turn!')).toBeInTheDocument();
    expect(screen.getByText(/Alex landed in store/i)).toBeInTheDocument();
  });
});
