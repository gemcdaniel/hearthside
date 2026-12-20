import {
  createDefaultProfileSettings,
  type AudioService,
  type CompletedPuzzleRecord,
  type GameStatsRecord,
  type GameStorageService,
  type PuzzleRecordLogEntry,
  type SaveEnvelope,
  type ShellServices,
} from '@hearthside/game-core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { EvaluatedGuess, TileState, WordtilesPuzzle } from '../engine/types';
import type { WordtilesWasmClient } from '../wasm/wordtilesWasmClient';
import { WordtilesGame } from './WordtilesGame';

function createMemoryStorage(): GameStorageService {
  const saves = new Map<string, SaveEnvelope>();
  const cached = new Map<string, unknown>();
  const completed: CompletedPuzzleRecord[] = [];
  let stats: GameStatsRecord | null = null;

  return {
    async loadSave<TPayload = unknown>(slot: string) {
      return (saves.get(slot) as SaveEnvelope<TPayload> | undefined) ?? null;
    },
    async saveGame(envelope) {
      saves.set(envelope.slot, envelope);
    },
    async deleteSave(slot) {
      saves.delete(slot);
    },
    async listSaves() {
      return Array.from(saves.values());
    },
    async loadStats<TStats = unknown>() {
      return (stats as GameStatsRecord<TStats> | null) ?? null;
    },
    async saveStats(record) {
      stats = record;
    },
    async recordCompletedPuzzle(record) {
      completed.push(record);
    },
    async listCompletedPuzzles() {
      return completed;
    },
    async loadCachedPuzzle<TPuzzle = unknown>(key: string) {
      return (cached.get(key) as TPuzzle | undefined) ?? null;
    },
    async saveCachedPuzzle(key, puzzle) {
      cached.set(key, puzzle);
    },
  };
}

function createMockAudio(): AudioService {
  return {
    unlock: vi.fn(async () => {}),
    playSfx: vi.fn(),
    setSfxEnabled: vi.fn(),
    setSfxVolume: vi.fn(),
    setMusicEnabled: vi.fn(),
    setMusicVolume: vi.fn(),
    playMusicTrack: vi.fn(),
    stopMusic: vi.fn(),
  };
}

function createMockWasmClient(target = 'APPLE'): WordtilesWasmClient {
  const puzzle: WordtilesPuzzle = {
    id: `wordtiles:practice:5-letter:1:1.0.0`,
    mode: '5-letter',
    wordLength: target.length,
    boardCount: 1,
    maxGuesses: 6,
    seed: 1,
    engineVersion: '1.0.0',
    targets: [target],
  };
  return {
    dailyPuzzle: vi.fn(async (date, mode) => ({
      ...puzzle,
      id: `wordtiles:daily:${date}:${mode}:1.0.0`,
      mode,
      dailyDate: date,
    })),
    practicePuzzle: vi.fn(async (_seed, mode) => ({ ...puzzle, mode })),
    isValidGuess: vi.fn(async (_len, word) => word !== 'ZZZZZ'),
    evaluateGuess: vi.fn(async (t, g): Promise<readonly TileState[]> => {
      return Array.from({ length: t.length }, (_, i) =>
        g[i] === t[i] ? 'correct' : t.includes(g[i] ?? '') ? 'present' : 'absent',
      );
    }),
    validateHardMode: vi.fn(async (history: readonly EvaluatedGuess[], candidate: string) => {
      if (history.length > 0 && candidate === 'CRANE') {
        return {
          valid: false,
          violation: {
            kind: 'locked_green' as const,
            position: 0,
            letter: 'A',
            message: '1st letter must be A',
          },
        };
      }
      return { valid: true };
    }),
  };
}

function createServices(hardMode = false): {
  services: ShellServices;
  recorded: PuzzleRecordLogEntry[];
} {
  const recorded: PuzzleRecordLogEntry[] = [];
  const baseSettings = createDefaultProfileSettings('light');
  const settings = hardMode
    ? { ...baseSettings, gameSettings: { wordtiles: { hardMode: true } } }
    : baseSettings;

  return {
    recorded,
    services: {
      activeProfile: {
        id: 'p1',
        name: 'Robin',
        avatarId: 'fox',
        accentColor: 'terracotta',
        createdAt: '2026-12-13T00:00:00Z',
      },
      settings,
      storage: createMemoryStorage(),
      audio: createMockAudio(),
      sync: {
        requestSync: vi.fn(async () => {}),
        notifyGameSaved: vi.fn(async () => {}),
        recordPuzzleAttempt: vi.fn(async (entry) => {
          recorded.push({ ...entry, profileId: 'p1', updatedAt: new Date().toISOString() });
        }),
        getPendingConflicts: vi.fn(async () => []),
        resolveConflict: vi.fn(async () => {}),
      },
      onExitToLibrary: vi.fn(),
    },
  };
}

describe('WordtilesGame component', () => {
  it('supports physical & on-screen typing, invalid-word toast, winning modal, and PuzzleRecord sync', async () => {
    const { services, recorded } = createServices(false);
    const wasm = createMockWasmClient('APPLE');

    render(<WordtilesGame services={services} initialMode="5-letter" wasmClient={wasm} />);

    expect(await screen.findByRole('grid', { name: '6 by 5 Wordtiles board' })).toBeInTheDocument();

    // Submit invalid word ZZZZZ
    for (let i = 0; i < 5; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Z' }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Enter' }));
    expect(await screen.findByText('Not in word list')).toBeInTheDocument();

    // Clear with Backspace x5 and type APPLE via physical keyboard
    for (let i = 0; i < 5; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Backspace' }));
    }
    for (const key of ['A', 'P', 'P', 'L', 'E']) {
      fireEvent.keyDown(window, { key });
    }
    fireEvent.keyDown(window, { key: 'Enter' });

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Word Solved!' })).toBeInTheDocument();
    expect(screen.getByText('1/6')).toBeInTheDocument();

    await waitFor(() => {
      expect(recorded.some((r) => r.status === 'completed' && r.hintsUsed === 1)).toBe(true);
    });
  });

  it('enforces Hard Mode clues and reveals target word on loss', async () => {
    const { services } = createServices(true);
    const wasm = createMockWasmClient('APPLE');

    render(<WordtilesGame services={services} initialMode="5-letter" wasmClient={wasm} />);
    await screen.findByRole('grid', { name: '6 by 5 Wordtiles board' });
    expect(screen.getByText('Hard')).toBeInTheDocument();

    // Guess 1: ALERT (A is correct at pos 0)
    for (const key of ['A', 'L', 'E', 'R', 'T', 'Enter']) {
      fireEvent.keyDown(window, { key });
    }
    await waitFor(() => {
      expect(
        screen.getByRole('gridcell', { name: /Row 1, letter 1: A, correct spot/ }),
      ).toBeInTheDocument();
    });

    // Guess 2: CRANE violates Hard Mode mock
    for (const key of ['C', 'R', 'A', 'N', 'E', 'Enter']) {
      fireEvent.keyDown(window, { key });
    }
    expect(await screen.findByText('1st letter must be A')).toBeInTheDocument();

    // Clear and lose in 5 more valid guesses (ADIEU x5)
    for (let i = 0; i < 5; i += 1) {
      fireEvent.keyDown(window, { key: 'Backspace' });
    }
    for (let g = 0; g < 5; g += 1) {
      for (const key of ['A', 'D', 'I', 'E', 'U', 'Enter']) {
        fireEvent.keyDown(window, { key });
      }
      await waitFor(() => {
        expect(
          screen.getByRole('gridcell', { name: new RegExp(`Row ${g + 2}, letter 1: A`) }),
        ).toBeInTheDocument();
      });
    }

    expect(await screen.findByRole('heading', { name: 'Out of Guesses' })).toBeInTheDocument();
    expect(screen.getByText('APPLE')).toBeInTheDocument();
  });

  it('restores a completed standard puzzle board with View Summary and New Word actions', async () => {
    const { services } = createServices(false);
    const wasm = createMockWasmClient('APPLE');

    const firstRender = render(
      <WordtilesGame services={services} initialMode="5-letter" wasmClient={wasm} />,
    );
    await screen.findByRole('grid', { name: '6 by 5 Wordtiles board' });

    for (const key of ['A', 'P', 'P', 'L', 'E', 'Enter']) {
      fireEvent.keyDown(window, { key });
    }
    expect(await screen.findByRole('heading', { name: 'Word Solved!' })).toBeInTheDocument();
    firstRender.unmount();

    // Reopen the completed 5-letter slot -> shows solved board & post-game actions instead of auto-resetting
    render(<WordtilesGame services={services} initialMode="5-letter" wasmClient={wasm} />);
    await screen.findByRole('grid', { name: '6 by 5 Wordtiles board' });
    expect(
      screen.getByRole('gridcell', { name: 'Row 1, letter 1: A, correct spot' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const postGameBar = screen.getByRole('group', { name: 'Completed puzzle actions' });
    expect(postGameBar).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View Summary' }));
    expect(await screen.findByRole('heading', { name: 'Word Solved!' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View Board' }));

    // Clicking New Word starts a fresh board
    fireEvent.click(within(postGameBar).getByRole('button', { name: 'New Word' }));
    await waitFor(() => {
      expect(screen.getByRole('gridcell', { name: 'Row 1, letter 1: empty' })).toBeInTheDocument();
    });
  });

  it('supports Quordle 4-board overview + tap-to-focus and submits Daily wins to leaderboards', async () => {
    const submitResult = vi.fn().mockResolvedValue({
      status: 'submitted',
      result: {
        created: true,
        rank: 1,
        totalEntries: 2,
        entry: {
          rank: 1,
          profileId: 'p1',
          profileName: 'Alex',
          avatarId: 'hearth',
          accentColor: 'cobalt',
          isChild: false,
          householdName: 'Home',
          isOwnHousehold: true,
          elapsedMs: 12_000,
          hintsUsed: 0,
          guessesUsed: 4,
          maxGuesses: 9,
          hardMode: false,
          completedAt: '2026-12-13T12:00:00Z',
        },
      },
    });
    const openLeaderboard = vi.fn();

    const { services: baseServices } = createServices();
    const services: ShellServices = {
      ...baseServices,
      leaderboards: {
        submitResult,
        openLeaderboard,
      },
    };

    const targets = ['APPLE', 'CRANE', 'SLATE', 'CLOUD'];
    const wasm: WordtilesWasmClient = {
      dailyPuzzle: vi.fn().mockResolvedValue({
        id: 'wt-daily-quordle-2026-12-13',
        mode: 'quordle',
        wordLength: 5,
        boardCount: 4,
        maxGuesses: 9,
        dailyDate: '2026-12-13',
        seed: 7,
        engineVersion: '1.0.0',
        targets,
      }),
      practicePuzzle: vi.fn(),
      isValidGuess: vi.fn().mockResolvedValue(true),
      evaluateGuess: vi.fn().mockImplementation(async (target: string, guess: string) => {
        return guess.split('').map((ch, idx) => (target[idx] === ch ? 'correct' : 'absent'));
      }),
      validateHardMode: vi.fn().mockResolvedValue({ valid: true }),
    };

    render(
      <WordtilesGame
        services={services}
        initialMode="daily:2026-12-13:quordle"
        wasmClient={wasm}
      />,
    );
    await screen.findByRole('grid', { name: 'Board 1' });
    expect(screen.getByRole('grid', { name: 'Board 4' })).toBeInTheDocument();

    // Tap Board 2 to focus it, then return to All 4
    fireEvent.click(screen.getByRole('button', { name: /Board 2.*Focus/i }));
    expect(screen.getByRole('button', { name: 'All 4' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Board 2' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'All 4' }));
    expect(screen.getByRole('button', { name: 'All 4' })).toHaveAttribute('aria-pressed', 'true');

    // Solve all 4 boards
    for (const word of targets) {
      for (const ch of word) {
        fireEvent.keyDown(window, { key: ch });
      }
      fireEvent.keyDown(window, { key: 'Enter' });
      await waitFor(() => {
        expect(
          screen.getByRole('button', {
            name: new RegExp(`^Board ${targets.indexOf(word) + 1} \\(solved\\)$`),
          }),
        ).toBeInTheDocument();
      });
    }

    expect(await screen.findByRole('heading', { name: 'Word Solved!' })).toBeInTheDocument();
    expect(await screen.findByText('#1 of 2 in Household')).toBeInTheDocument();
    expect(submitResult).toHaveBeenCalledWith(
      expect.objectContaining({
        puzzleId: 'wt-daily-quordle-2026-12-13',
        mode: 'daily',
        dailyDate: '2026-12-13',
        difficulty: 'quordle',
        guesses: targets,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'View Leaderboard' }));
    expect(openLeaderboard).toHaveBeenCalledWith({
      kind: 'daily',
      gameId: 'wordtiles',
      date: '2026-12-13',
      difficulty: 'quordle',
    });
  });

  it('plays a Family Word Challenge via server service and shows Household Results on completion', async () => {
    const getChallenge = vi.fn().mockResolvedValue({
      id: 'ch-1',
      creator: {
        userId: 'remote-robin',
        nickname: 'Robin',
        avatarSource: 'preset',
        presetAvatarId: 'fox',
        accent: 'amber',
        isChild: false,
      },
      mode: '4-letter',
      wordLength: 4,
      maxGuesses: 6,
      hardMode: true,
      createdAt: '2026-12-13T10:00:00Z',
      isCreator: false,
      canArchive: false,
      myStatus: 'not_started',
      myGuessesUsed: 0,
      myElapsedMs: 0,
      results: [],
      rows: [],
    });

    const submitGuess = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        code: 'hard_mode_violation',
        message: '1st letter must be B',
      })
      .mockResolvedValueOnce({
        ok: true,
        detail: {
          id: 'ch-1',
          creator: {
            userId: 'remote-robin',
            nickname: 'Robin',
            avatarSource: 'preset',
            presetAvatarId: 'fox',
            accent: 'amber',
            isChild: false,
          },
          mode: '4-letter',
          wordLength: 4,
          maxGuesses: 6,
          hardMode: true,
          createdAt: '2026-12-13T10:00:00Z',
          isCreator: false,
          canArchive: false,
          myStatus: 'won',
          myGuessesUsed: 1,
          myElapsedMs: 4000,
          secretWord: 'BEAR',
          rows: [{ word: 'BEAR', states: ['correct', 'correct', 'correct', 'correct'] }],
          results: [
            {
              userId: 'p1',
              nickname: 'Alex',
              avatarSource: 'preset',
              presetAvatarId: 'hearth',
              accentColor: 'cobalt',
              isChild: false,
              status: 'won',
              guessesUsed: 1,
              elapsedMs: 4000,
              completedAt: '2026-12-13T10:01:00Z',
            },
          ],
        },
      });

    const { services: baseServices } = createServices();
    const services: ShellServices = {
      ...baseServices,
      challenges: {
        getChallenge,
        submitGuess,
      },
    };

    render(<WordtilesGame services={services} initialMode="challenge:ch-1" />);
    await screen.findByRole('grid', { name: '6 by 4 Wordtiles board' });

    for (const ch of ['P', 'E', 'A', 'R', 'Enter']) {
      fireEvent.keyDown(window, { key: ch });
    }
    expect(await screen.findByText('1st letter must be B')).toBeInTheDocument();

    for (let i = 0; i < 4; i += 1) {
      fireEvent.keyDown(window, { key: 'Backspace' });
    }
    for (const ch of ['B', 'E', 'A', 'R', 'Enter']) {
      fireEvent.keyDown(window, { key: ch });
    }

    expect(await screen.findByRole('heading', { name: 'Word Solved!' })).toBeInTheDocument();
    expect(screen.getByText('BEAR')).toBeInTheDocument();
    const resultsList = screen.getByRole('list', { name: 'Household Challenge Results' });
    expect(within(resultsList).getByText('Alex')).toBeInTheDocument();
    expect(within(resultsList).getByText('1/6')).toBeInTheDocument();
  });

  it('supports Head-to-Head countdown overlay, submitGuess, and server error display', () => {
    const submitGuess = vi.fn();
    const leaveMatch = vi.fn();
    const { services: baseServices } = createServices();

    const makeRoom = (
      state: 'countdown' | 'playing',
      rows: { word: string; states: TileState[] }[] = [],
    ) => ({
      code: 'K7M4P2',
      state,
      gameId: 'wordtiles' as const,
      hostProfileId: 'rp-1',
      difficulty: 'medium' as const,
      hintsAllowed: false,
      wordtilesMode: '5-letter' as const,
      hardMode: false,
      maxPlayers: 4,
      minPlayers: 2,
      matchNumber: 1,
      createdAt: '2026-12-13T10:00:00.000Z',
      startAt: new Date(Date.now() + 2500).toISOString(),
      serverTime: new Date().toISOString(),
      wordtilesPuzzle: {
        puzzleId: 'wt-h2h-1',
        mode: '5-letter' as const,
        wordLength: 5,
        boardCount: 1,
        maxGuesses: 6,
        hardMode: false,
      },
      myWordtiles: {
        guesses: rows.map((r) => r.word),
        rows,
        boards: [],
      },
      players: [
        {
          profileId: 'rp-1',
          nickname: 'Robin',
          avatarId: 'fox',
          accentColor: 'terracotta',
          isChild: false,
          isHost: true,
          connected: true,
          ready: true,
          progress: 0,
          status: 'active' as const,
        },
      ],
    });

    const countdownServices: ShellServices = {
      ...baseServices,
      headToHead: {
        roomCode: 'K7M4P2',
        localRemoteProfileId: 'rp-1',
        connectionStatus: 'connected',
        lastError: null,
        room: makeRoom('countdown'),
        reportProgress: vi.fn(),
        submitSolution: vi.fn(),
        submitGuess,
        requestRematch: vi.fn(),
        leaveMatch,
      },
    };

    const { rerender } = render(<WordtilesGame services={countdownServices} />);
    expect(screen.getByText('Head-to-Head Race')).toBeInTheDocument();

    // Keyboard input is blocked during countdown.
    for (const ch of ['C', 'R', 'A', 'N', 'E', 'Enter']) {
      fireEvent.keyDown(window, { key: ch });
    }
    expect(submitGuess).not.toHaveBeenCalled();

    // Transition to playing.
    const playingServices: ShellServices = {
      ...baseServices,
      headToHead: {
        roomCode: 'K7M4P2',
        localRemoteProfileId: 'rp-1',
        connectionStatus: 'connected',
        lastError: null,
        room: makeRoom('playing'),
        reportProgress: vi.fn(),
        submitSolution: vi.fn(),
        submitGuess,
        requestRematch: vi.fn(),
        leaveMatch,
      },
    };
    rerender(<WordtilesGame services={playingServices} />);
    expect(screen.queryByText('Head-to-Head Race')).not.toBeInTheDocument();

    for (const ch of ['C', 'R', 'A', 'N', 'Z', 'Backspace', 'E', 'Enter']) {
      fireEvent.keyDown(window, { key: ch });
    }
    expect(submitGuess).toHaveBeenCalledWith('CRANE');

    // Server error surfaces in status rail.
    const errorServices: ShellServices = {
      ...baseServices,
      headToHead: {
        roomCode: 'K7M4P2',
        localRemoteProfileId: 'rp-1',
        connectionStatus: 'connected',
        room: makeRoom('playing'),
        lastError: { code: 'invalid_word', message: 'Not in word list' },
        reportProgress: vi.fn(),
        submitSolution: vi.fn(),
        submitGuess,
        requestRematch: vi.fn(),
        leaveMatch,
      },
    };
    rerender(<WordtilesGame services={errorServices} />);
    expect(screen.getByRole('status')).toHaveTextContent('Not in word list');
  });

  it('compensates H2H countdown for client/server clock skew using serverTime', () => {
    const { services: baseServices } = createServices();
    const skewedServerNow = Date.now() - 10_000;
    const skewedStartAt = skewedServerNow + 2_900;

    const services: ShellServices = {
      ...baseServices,
      headToHead: {
        roomCode: 'K7M4P2',
        localRemoteProfileId: 'rp-1',
        connectionStatus: 'connected',
        lastError: null,
        room: {
          code: 'K7M4P2',
          state: 'countdown',
          gameId: 'wordtiles',
          hostProfileId: 'rp-1',
          difficulty: 'medium',
          hintsAllowed: false,
          wordtilesMode: '5-letter',
          hardMode: false,
          maxPlayers: 4,
          minPlayers: 2,
          matchNumber: 1,
          createdAt: new Date(skewedServerNow - 5000).toISOString(),
          startAt: new Date(skewedStartAt).toISOString(),
          serverTime: new Date(skewedServerNow).toISOString(),
          wordtilesPuzzle: {
            puzzleId: 'wt-h2h-skew',
            mode: '5-letter',
            wordLength: 5,
            boardCount: 1,
            maxGuesses: 6,
            hardMode: false,
          },
          myWordtiles: {
            guesses: [],
            rows: [],
            boards: [],
          },
          players: [
            {
              profileId: 'rp-1',
              nickname: 'Robin',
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
        reportProgress: vi.fn(),
        submitSolution: vi.fn(),
        submitGuess: vi.fn(),
        requestRematch: vi.fn(),
        leaveMatch: vi.fn(),
      },
    };

    render(<WordtilesGame services={services} />);
    expect(screen.getByLabelText('Race starting in 3')).toBeInTheDocument();
  });
});
