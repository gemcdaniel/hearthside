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

  it('submits Daily leaderboard foundSelections on win and displays Household rank snippet', async () => {
    const { services } = createMockServices();
    const submitResult = vi.fn().mockResolvedValue({
      status: 'submitted',
      result: {
        created: true,
        entry: {
          rank: 1,
          profileId: 'remote-1',
          profileName: 'Tester',
          avatarId: 'owl',
          accentColor: 'cobalt',
          isChild: false,
          householdName: 'Home',
          isOwnHousehold: true,
          elapsedMs: 1200,
          hintsUsed: 0,
          completedAt: '2026-12-13T00:00:00Z',
        },
        householdRank: 1,
        totalHouseholdEntries: 2,
      },
    });
    const openLeaderboard = vi.fn();
    const dailyServices: ShellServices = {
      ...services,
      leaderboards: { submitResult, openLeaderboard },
    };
    const wasmClient = createMockWasmClient();

    render(
      <WordsearchGame
        services={dailyServices}
        initialMode="daily:2026-12-13:easy"
        wasmClient={wasmClient}
      />,
    );

    await screen.findByRole('grid', { name: '4 by 4 Word Search grid' });

    // Select CAT and DOG via keyboard
    const cell00 = screen.getByRole('gridcell', { name: 'Row 1 column 1, C' });
    cell00.focus();
    fireEvent.keyDown(cell00, { key: 'Enter' });
    fireEvent.keyDown(cell00, { key: 'ArrowRight' });
    const cell01 = screen.getByRole('gridcell', { name: 'Row 1 column 2, A' });
    fireEvent.keyDown(cell01, { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('gridcell', { name: 'Row 1 column 3, T' }), {
      key: 'Enter',
    });
    await screen.findByRole('listitem', { name: 'CAT, found' });

    const cell10 = screen.getByRole('gridcell', { name: 'Row 2 column 1, D' });
    cell10.focus();
    fireEvent.keyDown(cell10, { key: 'Enter' });
    fireEvent.keyDown(cell10, { key: 'ArrowRight' });
    const cell11 = screen.getByRole('gridcell', { name: 'Row 2 column 2, O' });
    fireEvent.keyDown(cell11, { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('gridcell', { name: 'Row 2 column 3, G' }), {
      key: 'Enter',
    });

    expect(await screen.findByRole('dialog', { name: 'All Words Found!' })).toBeInTheDocument();
    await waitFor(() => {
      expect(submitResult).toHaveBeenCalledWith(
        expect.objectContaining({
          puzzleId: TEST_PUZZLE.id,
          mode: 'daily',
          dailyDate: '2026-12-13',
          difficulty: 'easy',
          foundSelections: [
            { startRow: 0, startCol: 0, endRow: 0, endCol: 2 },
            { startRow: 1, startCol: 0, endRow: 1, endCol: 2 },
          ],
        }),
      );
    });
    expect(await screen.findByText('#1 of 2 in Household')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View Leaderboard' }));
    expect(openLeaderboard).toHaveBeenCalledWith({
      kind: 'daily',
      gameId: 'wordsearch',
      date: '2026-12-13',
      difficulty: 'easy',
    });
  });

  it('supports Head-to-Head countdown, progress reporting, and submitFoundSelections on solve', async () => {
    const { services } = createMockServices();
    const reportProgress = vi.fn();
    const submitFoundSelections = vi.fn();
    const wasmClient = createMockWasmClient();

    const makeH2HServices = (roomState: 'countdown' | 'playing'): ShellServices => ({
      ...services,
      headToHead: {
        roomCode: 'WSROOM',
        localRemoteProfileId: 'remote-1',
        connectionStatus: 'connected',
        lastError: null,
        reportProgress,
        submitSolution: vi.fn(),
        submitFoundSelections,
        requestRematch: vi.fn(),
        leaveMatch: vi.fn(),
        room: {
          code: 'WSROOM',
          gameId: 'wordsearch',
          state: roomState,
          difficulty: 'easy',
          hintsAllowed: false,
          wordsearchTheme: 'animals',
          hostProfileId: 'remote-1',
          minPlayers: 2,
          maxPlayers: 4,
          matchNumber: 1,
          createdAt: '2026-12-13T00:00:00.000Z',
          serverTime: '2026-12-13T00:00:00.000Z',
          startAt: '2026-12-13T00:00:03.000Z',
          wordsearchPuzzle: {
            puzzleId: TEST_PUZZLE.id,
            difficulty: 'easy',
            theme: 'animals',
            themeName: 'Animals',
            rows: 4,
            cols: 4,
            grid: [...TEST_PUZZLE.grid],
            words: [...TEST_PUZZLE.words],
          },
          players: [
            {
              profileId: 'remote-1',
              nickname: 'Tester',
              avatarId: 'owl',
              accentColor: 'cobalt',
              isChild: false,
              isHost: true,
              ready: true,
              connected: true,
              status: 'active',
              progress: 0,
              foundCount: 0,
              totalWords: 2,
            },
          ],
        },
      },
    });

    const { rerender } = render(
      <WordsearchGame
        services={makeH2HServices('countdown')}
        initialMode="easy"
        wasmClient={wasmClient}
      />,
    );

    expect(await screen.findByText('Race starting in')).toBeInTheDocument();

    rerender(
      <WordsearchGame
        services={makeH2HServices('playing')}
        initialMode="easy"
        wasmClient={wasmClient}
      />,
    );

    await waitFor(() => {
      expect(screen.queryByText('Race starting in')).not.toBeInTheDocument();
    });

    const cell00 = screen.getByRole('gridcell', { name: 'Row 1 column 1, C' });
    cell00.focus();
    fireEvent.keyDown(cell00, { key: 'Enter' });
    fireEvent.keyDown(cell00, { key: 'ArrowRight' });
    const cell01 = screen.getByRole('gridcell', { name: 'Row 1 column 2, A' });
    fireEvent.keyDown(cell01, { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('gridcell', { name: 'Row 1 column 3, T' }), {
      key: 'Enter',
    });

    await waitFor(() => {
      expect(reportProgress).toHaveBeenCalledWith(1);
    });

    const cell10 = screen.getByRole('gridcell', { name: 'Row 2 column 1, D' });
    cell10.focus();
    fireEvent.keyDown(cell10, { key: 'Enter' });
    fireEvent.keyDown(cell10, { key: 'ArrowRight' });
    const cell11 = screen.getByRole('gridcell', { name: 'Row 2 column 2, O' });
    fireEvent.keyDown(cell11, { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('gridcell', { name: 'Row 2 column 3, G' }), {
      key: 'Enter',
    });

    await waitFor(() => {
      expect(reportProgress).toHaveBeenCalledWith(2);
      expect(submitFoundSelections).toHaveBeenCalledWith([
        { startRow: 0, startCol: 0, endRow: 0, endCol: 2 },
        { startRow: 1, startCol: 0, endRow: 1, endCol: 2 },
      ]);
    });
    expect(screen.queryByRole('dialog', { name: 'All Words Found!' })).not.toBeInTheDocument();
  });
});
