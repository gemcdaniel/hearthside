import {
  createDefaultProfileSettings,
  type AudioService,
  type GameStorageService,
  type Profile,
  type ShellServices,
} from '@hearthside/game-core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SolitaireGameState, SolitaireHint, SolitaireTableauCard } from '../types';
import type { SolitaireWasmClient } from '../wasm/solitaireWasmClient';
import { computeColumnOffsets, SolitaireGame } from './SolitaireGame';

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

function makeState(overrides: Partial<SolitaireGameState> = {}): SolitaireGameState {
  return {
    seed: 10,
    options: { drawCount: 1, scoringMode: 'standard', winnable: true },
    tableau: [[{ card: 'AS', faceUp: true }], [], [], [], [], [], []],
    foundations: [[], [], [], []],
    stock: ['2H', '3C'],
    waste: [],
    wasteVisible: 0,
    score: 0,
    moves: 0,
    recycles: 0,
    maxRecycles: 0,
    phase: 'playing',
    canAutoComplete: false,
    canRecycle: false,
    history: [],
    lastBanner: 'Ready',
    ...overrides,
  };
}

describe('SolitaireGame', () => {
  it('compresses tall tableau columns cleanly inside viewport height', () => {
    const cards: SolitaireTableauCard[] = Array.from({ length: 18 }, (_, i) => ({
      card: '5S',
      faceUp: i >= 6,
    }));
    const offsets = computeColumnOffsets(cards, 400, 100);
    expect(offsets.length).toBe(18);
    expect(offsets[17]!).toBeLessThanOrEqual(400 - 100);
    expect(offsets[17]!).toBeGreaterThan(offsets[0]!);
  });

  it('supports smart-move, Undo, and Hint highlights', async () => {
    const initial = makeState();
    const afterSmart = makeState({
      tableau: [[], [], [], [], [], [], []],
      foundations: [['AS'], [], [], []],
      score: 10,
      moves: 1,
      history: [
        {
          tableau: initial.tableau,
          foundations: initial.foundations,
          stock: initial.stock,
          waste: initial.waste,
          wasteVisible: 0,
          score: 0,
          moves: 0,
          recycles: 0,
          phase: 'playing',
        },
      ],
    });
    const hint: SolitaireHint = {
      action: {
        type: 'move',
        fromZone: 'tableau',
        fromIndex: 0,
        cardIndex: 0,
        toZone: 'foundation',
        toIndex: 0,
      },
      description: 'Move AS to its foundation.',
      fromZone: 'tableau',
      fromIndex: 0,
      cardIndex: 0,
      toZone: 'foundation',
      toIndex: 0,
      card: 'AS',
    };

    const applyAction = vi.fn(async (_st, act) => {
      if (act.type === 'undo') return { state: initial, events: ['solitaire_undo'] };
      return { state: afterSmart, events: ['solitaire_foundation'] };
    });
    const mockClient: SolitaireWasmClient = {
      newGame: vi.fn(async () => ({ state: initial, events: ['solitaire_deal'] })),
      applyAction,
      getHint: vi.fn(async () => hint),
      dispose: vi.fn(),
    };

    render(<SolitaireGame services={makeServices()} wasmClientFactory={() => mockClient} />);
    fireEvent.click(screen.getByRole('button', { name: 'Deal Free Play' }));

    await waitFor(() => {
      expect(screen.getByTestId('solitaire-table')).toBeInTheDocument();
    });

    // Hint highlights and announces recommended move.
    fireEvent.click(screen.getByRole('button', { name: 'Hint' }));
    await waitFor(() => {
      expect(screen.getByText('Move AS to its foundation.')).toBeInTheDocument();
    });

    // Smart move via keyboard Enter on AS.
    const asBtn = screen.getByRole('button', { name: /Column 1 AS/i });
    fireEvent.keyDown(asBtn, { key: 'Enter' });
    await waitFor(() => {
      expect(applyAction).toHaveBeenCalledWith(initial, {
        type: 'smart_move',
        fromZone: 'tableau',
        fromIndex: 0,
        cardIndex: 0,
      });
    });
    expect(screen.getByTestId('solitaire-score')).toHaveTextContent('10');

    // Undo restores score 0.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(screen.getByTestId('solitaire-score')).toHaveTextContent('0');
    });
  });

  it('launches Daily Deal directly when initialMode is daily:YYYY-MM-DD', async () => {
    const daily = makeState({ dailyDate: '2026-12-28' });
    const newGame = vi.fn(async () => ({ state: daily, events: ['solitaire_deal'] }));
    const mockClient: SolitaireWasmClient = {
      newGame,
      applyAction: vi.fn(async () => ({ state: daily, events: [] })),
      getHint: vi.fn(async () => null),
      dispose: vi.fn(),
    };

    render(
      <SolitaireGame
        services={makeServices()}
        initialMode="daily:2026-12-28"
        wasmClientFactory={() => mockClient}
      />,
    );

    await waitFor(() => {
      expect(newGame).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ scoringMode: 'standard', winnable: false }),
        '2026-12-28',
      );
      expect(screen.getByText('Daily Mon, Dec 28')).toBeInTheDocument();
    });
  });
});
