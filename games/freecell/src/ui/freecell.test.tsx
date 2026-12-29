import { createDefaultProfileSettings, type ShellServices } from '@hearthside/game-core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FreeCellGameState, FreeCellSnapshotBundle } from '../types';
import type { FreeCellWasmClient } from '../wasm/freecellWasmClient';
import { FreeCellGame } from './FreeCellGame';

function makeServices(): ShellServices {
  return {
    activeProfile: {
      id: 'p1',
      name: 'Alice',
      avatarId: 'fox',
      accentColor: 'terracotta',
      isGuest: true,
      createdAt: '2026-12-29T00:00:00Z',
    },
    settings: createDefaultProfileSettings(),
    audio: {
      unlock: async () => {},
      playSfx: () => {},
      setSfxEnabled: () => {},
      setSfxVolume: () => {},
      setMusicEnabled: () => {},
      setMusicVolume: () => {},
      playMusicTrack: () => {},
      stopMusic: () => {},
    },
    onExitToLibrary: vi.fn(),
    storage: {
      loadSave: vi.fn().mockResolvedValue(null),
      saveGame: vi.fn().mockResolvedValue(undefined),
      deleteSave: vi.fn().mockResolvedValue(undefined),
      listSaves: vi.fn().mockResolvedValue([]),
      loadStats: vi.fn().mockResolvedValue(null),
      saveStats: vi.fn().mockResolvedValue(undefined),
      appendRecord: vi.fn().mockResolvedValue(undefined),
      listRecords: vi.fn().mockResolvedValue([]),
    } as unknown as ShellServices['storage'],
  };
}

function makeBundle(overrides?: Partial<FreeCellGameState>): FreeCellSnapshotBundle {
  const state: FreeCellGameState = {
    seed: 42,
    dealNumber: 42,
    foundationSuits: ['S', 'H', 'C', 'D'],
    cascades: [['AS', '6H', '5C'], ['7S'], [], [], [], [], [], []],
    freeCells: [null, null, null, null],
    foundations: [[], [], [], []],
    moves: 0,
    safeAutoMove: true,
    won: false,
    autoCompleted: false,
    canAutoComplete: false,
    undoDepth: 0,
    maxSupermove: 20,
    lastAutoMoved: [],
    ...overrides,
  };
  return { state, saved: JSON.stringify(state) };
}

describe('FreeCellGame', () => {
  it('deals Daily FreeCell, toggles Safe Auto-Move, smart-moves supermove stack, requests hint, and undoes', async () => {
    const startBundle = makeBundle({ dailyDate: '2026-12-29' });
    const afterMoveBundle = makeBundle({
      dailyDate: '2026-12-29',
      cascades: [['AS'], ['7S', '6H', '5C'], [], [], [], [], [], []],
      moves: 1,
      undoDepth: 1,
      lastMessage: 'Moved 2 cards to column 2',
    });

    const applyMove = vi.fn().mockResolvedValue(afterMoveBundle);
    const undo = vi.fn().mockResolvedValue(startBundle);
    const getHint = vi.fn().mockResolvedValue({
      move: { fromPile: 'cascade', fromIndex: 0, cardIndex: 1, toPile: 'cascade', toIndex: 1 },
      reason: 'Move 6H stack to column 2',
      card: '6H',
    });
    const setSafeAutoMove = vi.fn().mockResolvedValue(makeBundle({ safeAutoMove: false }));
    const mockClient: FreeCellWasmClient = {
      newGame: vi.fn().mockResolvedValue(startBundle),
      newDailyGame: vi.fn().mockResolvedValue(startBundle),
      applyMove,
      undo,
      getHint,
      autoCompleteStep: vi.fn(),
      setSafeAutoMove,
      importState: vi.fn(),
      dispose: vi.fn(),
    };

    render(<FreeCellGame services={makeServices()} wasmClientFactory={() => mockClient} />);

    fireEvent.click(screen.getByTestId('freecell-start-daily'));
    await waitFor(() => {
      expect(screen.getByTestId('freecell-table')).toBeInTheDocument();
    });

    // Hint highlights recommended move
    fireEvent.click(screen.getByRole('button', { name: 'Hint' }));
    await waitFor(() => {
      expect(getHint).toHaveBeenCalled();
    });

    // Tap 6H in column 0 to smart-move the [6H, 5C] supermove stack onto 7D in column 1.
    const sixH = screen.getByRole('button', { name: '6H in column 1' });
    fireEvent.pointerDown(sixH, { pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(sixH, { pointerId: 1, clientX: 10, clientY: 10 });

    await waitFor(() => {
      expect(applyMove).toHaveBeenCalledWith(startBundle.saved, {
        fromPile: 'cascade',
        fromIndex: 0,
        cardIndex: 1,
        toPile: 'cascade',
        toIndex: 1,
      });
    });

    // Undo restores state
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(undo).toHaveBeenCalled();
    });

    // Safe Auto-Move toggle
    fireEvent.click(screen.getByRole('button', { name: 'Auto' }));
    await waitFor(() => {
      expect(setSafeAutoMove).toHaveBeenCalled();
    });
  });
});
