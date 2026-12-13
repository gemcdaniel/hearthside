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
});
