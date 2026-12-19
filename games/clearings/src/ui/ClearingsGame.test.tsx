import type { ShellServices } from '@hearthside/game-core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClearingsPuzzle } from '../engine/types';
import type { ClearingsWasmClient } from '../wasm/clearingsWasmClient';
import { ClearingsGame } from './ClearingsGame';

function makePuzzle(): ClearingsPuzzle {
  const mines = Array<boolean>(64).fill(false);
  mines[63] = true; // (7,7)
  return {
    id: 'cl-ui-test-1',
    difficulty: 'easy',
    rows: 8,
    cols: 8,
    mineCount: 1,
    startRow: 0,
    startCol: 0,
    totalSafe: 63,
    mines,
    seed: 101,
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
    },
    audio: { playEffect: vi.fn(), isEnabled: () => false },
    storage: {
      loadSave: vi.fn(async (slot: string) => {
        return (slots.get(slot) ?? null) as never;
      }),
      saveGame: vi.fn(async (record) => {
        slots.set(record.slot, record);
      }),
      deleteSave: vi.fn(async () => {}),
      listSaves: vi.fn(async () => []),
      loadStats: vi.fn(async () => {
        return (stats.get('clearings') ?? null) as never;
      }),
      saveStats: vi.fn(async (record) => {
        stats.set(record.gameId, record);
      }),
      loadCachedPuzzle: vi.fn(async (key: string) => {
        return (puzzleCache.get(key) ?? null) as never;
      }),
      saveCachedPuzzle: vi.fn(async (key: string, payload: unknown) => {
        puzzleCache.set(key, payload);
      }),
    },
    updateSettings: vi.fn(async () => {}),
    onExitToLibrary: vi.fn(),
  } as unknown as ShellServices;
}

function makeWasmClient(puzzle: ClearingsPuzzle): ClearingsWasmClient {
  return {
    dailyPuzzle: vi.fn(async () => puzzle),
    practicePuzzle: vi.fn(async () => puzzle),
    floodReveal: vi.fn(async (_p, _rev, _flag, row, col) => {
      if (row === 7 && col === 7) {
        return { hitMine: true, mineIndex: 63, newlyRevealed: [], won: false };
      }
      return {
        hitMine: false,
        newlyRevealed: Array.from({ length: 63 }, (_, i) => i),
        won: true,
      };
    }),
    chordReveal: vi.fn(async () => ({ hitMine: false, newlyRevealed: [], won: false })),
    verifySession: vi.fn(async () => true),
  };
}

describe('ClearingsGame', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders the safe opening marker, toggles Dig/Flag, and completes on reveal', async () => {
    const puzzle = makePuzzle();
    const services = makeServices();
    const wasmClient = makeWasmClient(puzzle);

    render(<ClearingsGame services={services} initialMode="daily-easy" wasmClient={wasmClient} />);

    const startCell = await screen.findByTestId('clearings-cell-0-0');
    expect(startCell).toHaveAttribute('aria-label', expect.stringContaining('safe starting cell'));
    expect(startCell).not.toHaveAttribute('aria-pressed');

    // Toggle to Flag mode and flag (7,7)
    const flagBtn = screen.getByRole('button', { name: /Flag/i });
    fireEvent.click(flagBtn);
    expect(flagBtn).toHaveAttribute('aria-pressed', 'true');

    const cornerCell = screen.getByTestId('clearings-cell-7-7');
    fireEvent.click(cornerCell);
    expect(cornerCell).toHaveAttribute('aria-label', expect.stringContaining('flagged'));

    // Switch back to Dig mode and reveal safe opening cell to win
    const digBtn = screen.getByRole('button', { name: /Dig/i });
    fireEvent.click(digBtn);
    fireEvent.click(startCell);

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(screen.getByText('Clearing Complete!')).toBeInTheDocument();
  });

  it('shows loss modal when a mine is revealed', async () => {
    const puzzle = makePuzzle();
    const services = makeServices();
    const wasmClient = makeWasmClient(puzzle);

    render(<ClearingsGame services={services} initialMode="easy" wasmClient={wasmClient} />);

    const mineCell = await screen.findByTestId('clearings-cell-7-7');
    fireEvent.click(mineCell);

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: /Hit a Mine/i })).toBeInTheDocument();
  });
});
