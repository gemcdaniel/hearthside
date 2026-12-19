import type { Profile, ShellServices } from '@hearthside/game-core';
import { createDefaultProfileSettings } from '@hearthside/game-core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LettergridPuzzle } from '../engine/types';
import type { LettergridWasmClient } from '../wasm/lettergridWasmClient';
import { LettergridGame } from './LettergridGame';

const TEST_PUZZLE: LettergridPuzzle = {
  id: 'lettergrid:ui:easy:1',
  difficulty: 'easy',
  size: 4,
  minWordLen: 3,
  durationSec: 120,
  cells: ['QU', 'E', 'S', 'T', 'I', 'E', 'T', 'I', 'T', 'N', 'O', 'O', 'C', 'A', 'T', 'N'],
  totalWords: 3,
  maxScore: 4,
  seed: 42,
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
    avatarId: 'fox',
    accentColor: 'terracotta',
    createdAt: '2026-12-19T00:00:00Z',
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

function createMockWasmClient(): LettergridWasmClient {
  return {
    dailyPuzzle: vi.fn().mockResolvedValue(TEST_PUZZLE),
    practicePuzzle: vi.fn().mockResolvedValue(TEST_PUZZLE),
    scoreWord: vi.fn().mockResolvedValue(2),
    validatePath: vi.fn().mockImplementation(async (_puzzle, path) => {
      if (path.length === 4) {
        return { valid: true, word: 'QUEST', score: 2 };
      }
      if (path.length === 3) {
        return { valid: true, word: 'CAT', score: 1 };
      }
      return { valid: false, error: 'word not in dictionary' };
    }),
    solveBoard: vi.fn().mockResolvedValue({
      words: [
        {
          word: 'QUEST',
          score: 2,
          path: [
            { row: 0, col: 0 },
            { row: 0, col: 1 },
            { row: 0, col: 2 },
            { row: 0, col: 3 },
          ],
        },
        {
          word: 'QUIT',
          score: 1,
          path: [
            { row: 0, col: 0 },
            { row: 1, col: 0 },
            { row: 2, col: 0 },
          ],
        },
        {
          word: 'CAT',
          score: 1,
          path: [
            { row: 3, col: 0 },
            { row: 3, col: 1 },
            { row: 3, col: 2 },
          ],
        },
      ],
      totalWords: 3,
      maxScore: 4,
    }),
  };
}

describe('LettergridGame component', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders 4x4 board with Qu tile, submits typed word, pauses/resumes, and shows Words You Missed modal', async () => {
    const { services, recordPuzzleAttempt } = createMockServices();
    const wasmClient = createMockWasmClient();

    render(<LettergridGame services={services} initialMode="easy" wasmClient={wasmClient} />);

    expect(
      await screen.findByRole('grid', { name: '4 by 4 Lettergrid board' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('gridcell', { name: /Row 1 column 1, Qu/ })).toBeInTheDocument();

    // Type QUEST via physical keyboard and submit with Enter
    for (const ch of 'QUEST') {
      fireEvent.keyDown(window, { key: ch });
    }
    fireEvent.keyDown(window, { key: 'Enter' });

    expect(await screen.findByRole('listitem', { name: 'QUEST, 2 points' })).toBeInTheDocument();
    expect(screen.getByLabelText('Score 2 points')).toBeInTheDocument();

    // Pause hides board; Resume reveals it again
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByText('Board hidden while the timer is paused.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resume Round' }));
    expect(screen.queryByText('Board hidden while the timer is paused.')).not.toBeInTheDocument();

    // Finish Early opens summary modal with score & Words You Missed
    fireEvent.click(screen.getByRole('button', { name: 'Finish Early' }));
    expect(await screen.findByRole('dialog', { name: 'Round Complete!' })).toBeInTheDocument();
    expect(
      await screen.findByRole('listitem', { name: 'QUIT, 1 point, missed' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'CAT, 1 point, missed' })).toBeInTheDocument();

    await waitFor(() => {
      expect(recordPuzzleAttempt).toHaveBeenCalledWith(
        expect.objectContaining({
          gameId: 'lettergrid',
          status: 'completed',
          hintsUsed: 2,
        }),
      );
    });
  });

  it('submits solo Daily results to leaderboards, displays rank snippet, and opens leaderboard view', async () => {
    const { services } = createMockServices();
    const submitResult = vi.fn().mockResolvedValue({
      status: 'submitted' as const,
      result: {
        created: true,
        householdRank: 1,
        totalHouseholdEntries: 2,
        entry: {
          rank: 1,
          profileId: 'remote-1',
          profileName: 'Tester',
          avatarId: 'fox',
          accentColor: 'terracotta',
          isChild: false,
          householdName: 'Home',
          isOwnHousehold: true,
          elapsedMs: 12000,
          hintsUsed: 0,
          score: 2,
          wordsFound: 1,
          completedAt: '2026-12-19T12:00:00Z',
        },
      },
    });
    const openLeaderboard = vi.fn();
    const dailyServices: ShellServices = {
      ...services,
      leaderboards: { submitResult, openLeaderboard },
    };
    const wasmClient = createMockWasmClient();

    render(
      <LettergridGame
        services={dailyServices}
        initialMode="daily:2026-12-19:easy"
        wasmClient={wasmClient}
      />,
    );

    expect(
      await screen.findByRole('grid', { name: '4 by 4 Lettergrid board' }),
    ).toBeInTheDocument();

    for (const ch of 'QUEST') {
      fireEvent.keyDown(window, { key: ch });
    }
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(await screen.findByRole('listitem', { name: 'QUEST, 2 points' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Finish Early' }));
    expect(await screen.findByText(/#1 of 2/)).toBeInTheDocument();

    expect(submitResult).toHaveBeenCalledWith(
      expect.objectContaining({
        puzzleId: TEST_PUZZLE.id,
        mode: 'daily',
        dailyDate: '2026-12-19',
        difficulty: 'easy',
        hintsUsed: 0,
        submissions: [expect.objectContaining({ word: 'QUEST' })],
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'View Leaderboard' }));
    expect(openLeaderboard).toHaveBeenCalledWith({
      kind: 'daily',
      gameId: 'lettergrid',
      date: '2026-12-19',
      difficulty: 'easy',
    });
  });

  it('handles H2H Lettergrid countdown, playing submitWord, and finishEarly without solo summary modal', async () => {
    const { services } = createMockServices();
    const submitWord = vi.fn();
    const finishEarly = vi.fn();
    const leaveMatch = vi.fn();
    const baseRoom = {
      code: 'K7M4P2',
      gameId: 'lettergrid' as const,
      state: 'playing' as const,
      hostProfileId: 'remote-1',
      difficulty: 'easy' as const,
      hintsAllowed: false,
      maxPlayers: 4,
      minPlayers: 2,
      matchNumber: 1,
      createdAt: '2026-12-19T12:00:00Z',
      startAt: new Date(Date.now() - 1000).toISOString(),
      endsAt: new Date(Date.now() + 119_000).toISOString(),
      serverTime: new Date().toISOString(),
      lettergridPuzzle: {
        puzzleId: 'lg-h2h-1',
        difficulty: 'easy' as const,
        size: 4,
        minWordLen: 3,
        durationSec: 120,
        cells: TEST_PUZZLE.cells,
        totalWords: 3,
        maxScore: 4,
      },
      myLettergrid: { foundWords: [], score: 0 },
      players: [
        {
          profileId: 'remote-1',
          nickname: 'Host',
          avatarId: 'fox',
          accentColor: 'terracotta',
          isChild: false,
          isHost: true,
          connected: true,
          ready: true,
          progress: 0,
          score: 0,
          wordsFound: 0,
          status: 'active' as const,
        },
      ],
    };

    const h2hServices: ShellServices = {
      ...services,
      headToHead: {
        roomCode: 'K7M4P2',
        localRemoteProfileId: 'remote-1',
        room: baseRoom,
        connectionStatus: 'connected',
        lastError: null,
        reportProgress: vi.fn(),
        submitSolution: vi.fn(),
        submitWord,
        finishEarly,
        requestRematch: vi.fn(),
        leaveMatch,
      },
    };

    render(
      <LettergridGame
        services={h2hServices}
        initialMode="easy"
        wasmClient={createMockWasmClient()}
      />,
    );
    expect(
      await screen.findByRole('grid', { name: '4 by 4 Lettergrid board' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();

    for (const ch of 'QUEST') {
      fireEvent.keyDown(window, { key: ch });
    }
    fireEvent.keyDown(window, { key: 'Enter' });

    await waitFor(() => {
      expect(submitWord).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Finish Early' }));
    expect(finishEarly).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Round Complete!' })).not.toBeInTheDocument();
  });
});
