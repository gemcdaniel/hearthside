import type { ShellServices } from '@hearthside/game-core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CrownsPuzzle } from '../engine/types';
import type { CrownsWasmClient } from '../wasm/crownsWasmClient';
import { CrownsGame } from './CrownsGame';

function makePuzzle(): CrownsPuzzle {
  return {
    id: 'crowns-ui-4',
    difficulty: 'easy',
    size: 4,
    regions: [0, 0, 1, 1, 0, 0, 1, 1, 2, 2, 3, 3, 2, 2, 3, 3],
    seed: 1,
    dailyDate: '2026-12-19',
    engineVersion: '1.0.0',
  };
}

function makeServices(): ShellServices {
  const slots = new Map<string, unknown>();
  const stats = new Map<string, unknown>();
  const puzzleCache = new Map<string, unknown>();
  return {
    activeProfile: {
      id: 'p1',
      name: 'Test Player',
      avatarId: 'fox',
      accentColor: 'cobalt',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    settings: {
      theme: 'clean-minimal',
      mode: 'light',
      soundEnabled: false,
      gameSettings: {
        crowns: { autoCross: false, highlightConflicts: true },
      },
    },
    audio: { playSfx: vi.fn(), isEnabled: () => false },
    storage: {
      loadSave: vi.fn(async (slot: string) => (slots.get(slot) ?? null) as never),
      saveGame: vi.fn(async (record) => {
        slots.set(record.slot, record);
      }),
      deleteSave: vi.fn(async () => {}),
      listSaves: vi.fn(async () => []),
      loadStats: vi.fn(async () => (stats.get('crowns') ?? null) as never),
      saveStats: vi.fn(async (record) => {
        stats.set(record.gameId, record);
      }),
      loadCachedPuzzle: vi.fn(async (key: string) => (puzzleCache.get(key) ?? null) as never),
      saveCachedPuzzle: vi.fn(async (key: string, payload: unknown) => {
        puzzleCache.set(key, payload);
      }),
    },
    updateSettings: vi.fn(async () => {}),
    onExitToLibrary: vi.fn(),
  } as unknown as ShellServices;
}

function makeWasmClient(puzzle: CrownsPuzzle): CrownsWasmClient {
  return {
    dailyPuzzle: vi.fn(async () => puzzle),
    practicePuzzle: vi.fn(async () => puzzle),
    findConflicts: vi.fn(async () => []),
    verifySolution: vi.fn(async () => true),
  };
}

describe('CrownsGame', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders region borders, supports keyboard X/C/Z, and opens Victory modal on win', async () => {
    const puzzle = makePuzzle();
    const services = makeServices();
    const wasmClient = makeWasmClient(puzzle);

    render(<CrownsGame services={services} initialMode="daily-easy" wasmClient={wasmClient} />);

    const cell01 = await screen.findByTestId('crowns-cell-0-1');
    expect(cell01).toHaveAttribute('data-br', 'true'); // border between region 0 and region 1

    // Keyboard X toggles cross, Z undoes
    fireEvent.keyDown(cell01, { key: 'x' });
    expect(cell01).toHaveAttribute('data-state', 'crossed');
    fireEvent.keyDown(cell01, { key: 'z' });
    expect(cell01).toHaveAttribute('data-state', 'empty');

    // Place valid 4 crowns with C key: (0,1), (1,3), (2,0), (3,2)
    fireEvent.keyDown(cell01, { key: 'c' });
    fireEvent.keyDown(screen.getByTestId('crowns-cell-1-3'), { key: 'c' });
    fireEvent.keyDown(screen.getByTestId('crowns-cell-2-0'), { key: 'c' });
    fireEvent.keyDown(screen.getByTestId('crowns-cell-3-2'), { key: 'c' });

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: 'All Crowns Placed!' })).toBeInTheDocument();
  });
});
