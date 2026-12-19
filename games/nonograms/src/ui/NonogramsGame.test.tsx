import type { Profile, ShellServices } from '@hearthside/game-core';
import { createDefaultProfileSettings } from '@hearthside/game-core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setNonogramsFlagWrongCell } from '../engine/settings';
import type { NonogramsPuzzle } from '../engine/types';
import type { NonogramsWasmClient } from '../wasm/nonogramsWasmClient';
import { NonogramsGame } from './NonogramsGame';

const TEST_PUZZLE: NonogramsPuzzle = {
  id: 'ng-ui-5',
  difficulty: 'easy',
  size: 5,
  rowClues: [[2], [0], [0], [0], [0]],
  colClues: [[1], [1], [0], [0], [0]],
  totalFilled: 2,
  title: 'Tiny Bridge',
  category: 'cozy',
  curated: true,
  solution: [
    true,
    true,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
  ],
  seed: 7,
  engineVersion: '1.0.0',
};

function createMockServices(flagWrongCell = false): {
  services: ShellServices;
  recordPuzzleAttempt: ReturnType<typeof vi.fn>;
  playSfx: ReturnType<typeof vi.fn>;
} {
  const recordPuzzleAttempt = vi.fn().mockResolvedValue(undefined);
  const playSfx = vi.fn();
  const baseSettings = createDefaultProfileSettings();
  const settings = flagWrongCell ? setNonogramsFlagWrongCell(baseSettings, true) : baseSettings;
  const profile: Profile = {
    id: 'local-1',
    name: 'Tester',
    avatarId: 'fox',
    accentColor: 'terracotta',
    createdAt: '2026-12-19T00:00:00Z',
  };
  const services: ShellServices = {
    activeProfile: profile,
    settings,
    storage: {
      loadSave: vi.fn().mockResolvedValue(null),
      saveGame: vi.fn().mockResolvedValue(undefined),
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
      playSfx,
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
  return { services, recordPuzzleAttempt, playSfx };
}

function createMockWasmClient(): NonogramsWasmClient {
  return {
    dailyPuzzle: vi.fn().mockResolvedValue(TEST_PUZZLE),
    practicePuzzle: vi.fn().mockResolvedValue(TEST_PUZZLE),
    verifySolution: vi.fn().mockResolvedValue(true),
    evaluateLineClues: vi.fn().mockResolvedValue([false]),
  };
}

describe('NonogramsGame component', () => {
  afterEach(() => {
    cleanup();
  });

  it('supports keyboard navigation, Flag Wrong Cell assist, Undo, and reveals Picture Title on win', async () => {
    const { services, recordPuzzleAttempt, playSfx } = createMockServices(true);
    const wasmClient = createMockWasmClient();

    render(<NonogramsGame services={services} initialMode="easy" wasmClient={wasmClient} />);

    expect(await screen.findByRole('grid', { name: '5 by 5 Nonograms board' })).toBeInTheDocument();

    const r1c1 = screen.getByRole('gridcell', { name: /Row 1 column 1/ });
    r1c1.focus();

    // Move right twice to row 1 col 3 (wrong cell) and fill -> flagged with conflict SFX
    fireEvent.keyDown(r1c1, { key: 'ArrowRight' });
    const r1c2 = screen.getByRole('gridcell', { name: /Row 1 column 2/ });
    fireEvent.keyDown(r1c2, { key: 'ArrowRight' });
    const r1c3 = screen.getByRole('gridcell', { name: /Row 1 column 3/ });
    fireEvent.keyDown(r1c3, { key: ' ' });

    expect(r1c3).toHaveAttribute('data-wrong', 'true');
    expect(playSfx).toHaveBeenCalledWith('conflict');

    // Undo clears the wrong cell
    fireEvent.keyDown(r1c3, { key: 'z' });
    expect(r1c3).toHaveAttribute('data-state', 'empty');
    expect(r1c3).toHaveAttribute('data-wrong', 'false');

    // Fill correct cells (row 1 col 1 & row 1 col 2) -> wins and reveals title
    fireEvent.keyDown(r1c1, { key: 'Enter' });
    fireEvent.keyDown(r1c2, { key: ' ' });

    expect(await screen.findByRole('dialog', { name: 'Tiny Bridge' })).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Completed pixel art picture: Tiny Bridge' }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(recordPuzzleAttempt).toHaveBeenCalledWith(
        expect.objectContaining({
          gameId: 'nonograms',
          status: 'completed',
        }),
      );
    });
  });

  it('submits Daily completions to the leaderboard and shows the Household rank snippet', async () => {
    const { services } = createMockServices(false);
    const submitResult = vi.fn().mockResolvedValue({
      status: 'submitted',
      result: {
        created: true,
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
      <NonogramsGame
        services={dailyServices}
        initialMode="daily:2026-12-19:easy"
        wasmClient={wasmClient}
      />,
    );

    expect(await screen.findByRole('grid', { name: '5 by 5 Nonograms board' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('gridcell', { name: /Row 1 column 1/ }), { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('gridcell', { name: /Row 1 column 2/ }), { key: ' ' });

    expect(await screen.findByText('#1 of 2 in Household')).toBeInTheDocument();
    expect(submitResult).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'daily',
        dailyDate: '2026-12-19',
        difficulty: 'easy',
        hintsUsed: 0,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'View Leaderboard' }));
    expect(openLeaderboard).toHaveBeenCalledWith({
      kind: 'daily',
      gameId: 'nonograms',
      date: '2026-12-19',
      difficulty: 'easy',
    });
  });

  it('disables Flag Wrong Cell, reports progress, and submits grid in H2H mode', async () => {
    const { services } = createMockServices(true);
    const reportProgress = vi.fn();
    const submitNonogramsGrid = vi.fn();
    const h2hServices: ShellServices = {
      ...services,
      headToHead: {
        roomCode: 'NG2345',
        localRemoteProfileId: 'rp-1',
        room: {
          code: 'NG2345',
          gameId: 'nonograms',
          state: 'playing',
          hostProfileId: 'rp-1',
          difficulty: 'easy',
          hintsAllowed: false,
          maxPlayers: 4,
          minPlayers: 2,
          matchNumber: 1,
          createdAt: '2026-12-19T12:00:00Z',
          serverTime: '2026-12-19T12:00:00Z',
          nonogramsPuzzle: {
            puzzleId: 'ng-h2h-5',
            difficulty: 'easy',
            size: 5,
            rowClues: [[2], [0], [0], [0], [0]],
            colClues: [[1], [1], [0], [0], [0]],
            totalFilled: 2,
          },
          players: [
            {
              profileId: 'rp-1',
              nickname: 'Host',
              avatarId: 'fox',
              accentColor: 'terracotta',
              isChild: false,
              isHost: true,
              connected: true,
              ready: true,
              progress: 0,
              status: 'active',
            },
          ],
        },
        connectionStatus: 'connected',
        lastError: null,
        reportProgress,
        submitSolution: vi.fn(),
        submitNonogramsGrid,
        requestRematch: vi.fn(),
        leaveMatch: vi.fn(),
      },
    };
    const wasmClient = createMockWasmClient();

    render(<NonogramsGame services={h2hServices} initialMode="easy" wasmClient={wasmClient} />);

    expect(await screen.findByRole('grid', { name: '5 by 5 Nonograms board' })).toBeInTheDocument();

    // Flag Wrong Cell must stay OFF in H2H even if profile setting is ON.
    const r1c3 = screen.getByRole('gridcell', { name: /Row 1 column 3/ });
    fireEvent.keyDown(r1c3, { key: 'Enter' });
    expect(r1c3).toHaveAttribute('data-wrong', 'false');
    expect(reportProgress).toHaveBeenCalledWith(1);

    // Clear the wrong cell and fill the true solution.
    fireEvent.keyDown(r1c3, { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('gridcell', { name: /Row 1 column 1/ }), { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('gridcell', { name: /Row 1 column 2/ }), { key: 'Enter' });

    await waitFor(() => {
      expect(submitNonogramsGrid).toHaveBeenCalledTimes(1);
    });
    expect(services.sync?.notifyGameSaved).not.toHaveBeenCalled();
  });
});
