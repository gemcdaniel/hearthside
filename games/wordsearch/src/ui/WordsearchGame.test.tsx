import type { Profile, ShellServices } from '@hearthside/game-core';
import { createDefaultProfileSettings } from '@hearthside/game-core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WordsearchPuzzle } from '../engine/types';
import type { WordsearchWasmClient } from '../wasm/wordsearchWasmClient';
import { WordsearchGame } from './WordsearchGame';

const TEST_PUZZLE: WordsearchPuzzle = {
  id: 'ws-ui-test-1',
  difficulty: 'easy',
  theme: 'animals',
  themeName: 'Animals',
  rows: 4,
  cols: 4,
  grid: ['CATX', 'DOGX', 'XXXX', 'XXXX'],
  words: ['CAT', 'DOG'],
  seed: 99,
  engineVersion: '1.0.0',
};

function createMockServices(): {
  services: ShellServices;
  saveGame: ReturnType<typeof vi.fn>;
  recordPuzzleAttempt: ReturnType<typeof vi.fn>;
} {
  const saveGame = vi.fn().mockResolvedValue(undefined);
  const recordPuzzleAttempt = vi.fn().mockResolvedValue(undefined);
  const profile: Profile = {
    id: 'local-1',
    name: 'Tester',
    avatarId: 'owl',
    accentColor: 'cobalt',
    createdAt: '2026-12-13T00:00:00Z',
  };

  const services: ShellServices = {
    activeProfile: profile,
    settings: createDefaultProfileSettings(),
    storage: {
      loadSave: vi.fn().mockResolvedValue(null),
      saveGame,
      deleteSave: vi.fn().mockResolvedValue(undefined),
      listSaves: vi.fn().mockResolvedValue([]),
      loadStats: vi.fn().mockResolvedValue(null),
      saveStats: vi.fn().mockResolvedValue(undefined),
      recordCompletedPuzzle: vi.fn().mockResolvedValue(undefined),
      listCompletedPuzzles: vi.fn().mockResolvedValue([]),
      loadCachedPuzzle: vi.fn().mockResolvedValue(null),
      saveCachedPuzzle: vi.fn().mockResolvedValue(undefined),
    },
    audio: {
      unlock: vi.fn().mockResolvedValue(undefined),
      playSfx: vi.fn(),
      setSfxEnabled: vi.fn(),
      setSfxVolume: vi.fn(),
      setMusicEnabled: vi.fn(),
      setMusicVolume: vi.fn(),
      playMusicTrack: vi.fn(),
      stopMusic: vi.fn(),
    },
    sync: {
      notifyGameSaved: vi.fn().mockResolvedValue(undefined),
      recordPuzzleAttempt,
      requestSync: vi.fn().mockResolvedValue(undefined),
      getPendingConflicts: vi.fn().mockResolvedValue([]),
      resolveConflict: vi.fn().mockResolvedValue(undefined),
    },
    onExitToLibrary: vi.fn(),
  };

  return { services, saveGame, recordPuzzleAttempt };
}

function createMockWasmClient(): WordsearchWasmClient {
  return {
    dailyPuzzle: vi.fn().mockResolvedValue(TEST_PUZZLE),
    practicePuzzle: vi.fn().mockResolvedValue(TEST_PUZZLE),
    listThemes: vi.fn().mockResolvedValue([{ id: 'animals', name: 'Animals', wordCount: 40 }]),
    validateSelection: vi.fn().mockImplementation(async (_puzzle, sel) => {
      if (sel.start.row === 0 && sel.start.col === 0 && sel.end.row === 0 && sel.end.col === 2) {
        return { valid: true, word: 'CAT' };
      }
      if (sel.start.row === 1 && sel.start.col === 0 && sel.end.row === 1 && sel.end.col === 2) {
        return { valid: true, word: 'DOG' };
      }
      return { valid: false };
    }),
  };
}

describe('WordsearchGame component', () => {
  afterEach(() => {
    cleanup();
  });

  it('supports keyboard Arrow + Enter selection, updates accessible word bank, and opens victory modal', async () => {
    const { services, saveGame, recordPuzzleAttempt } = createMockServices();
    const wasmClient = createMockWasmClient();

    render(<WordsearchGame services={services} initialMode="easy" wasmClient={wasmClient} />);

    const grid = await screen.findByRole('grid', { name: '4 by 4 Word Search grid' });
    expect(grid).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'CAT' })).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'DOG' })).toBeInTheDocument();

    // Select CAT via keyboard: anchor at (0,0), ArrowRight x2, Enter
    const cell00 = screen.getByRole('gridcell', { name: 'Row 1 column 1, C' });
    cell00.focus();
    fireEvent.keyDown(cell00, { key: 'Enter' });
    fireEvent.keyDown(cell00, { key: 'ArrowRight' });
    const cell01 = screen.getByRole('gridcell', { name: 'Row 1 column 2, A' });
    fireEvent.keyDown(cell01, { key: 'ArrowRight' });
    const cell02 = screen.getByRole('gridcell', { name: 'Row 1 column 3, T' });
    fireEvent.keyDown(cell02, { key: 'Enter' });

    expect(
      await screen.findByRole('listitem', { name: 'CAT, found' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(saveGame).toHaveBeenCalled();
    });

    // Select DOG via keyboard: ArrowDown to (1,0), Enter, ArrowRight x2, Enter -> win
    const cell10 = screen.getByRole('gridcell', { name: 'Row 2 column 1, D' });
    cell10.focus();
    fireEvent.keyDown(cell10, { key: 'Enter' });
    fireEvent.keyDown(cell10, { key: 'ArrowRight' });
    const cell11 = screen.getByRole('gridcell', { name: 'Row 2 column 2, O' });
    fireEvent.keyDown(cell11, { key: 'ArrowRight' });
    const cell12 = screen.getByRole('gridcell', { name: 'Row 2 column 3, G' });
    fireEvent.keyDown(cell12, { key: 'Enter' });

    expect(await screen.findByRole('dialog', { name: 'All Words Found!' })).toBeInTheDocument();
    expect(recordPuzzleAttempt).toHaveBeenCalledWith(
      expect.objectContaining({
        gameId: 'wordsearch',
        status: 'completed',
      }),
    );
  });
});
