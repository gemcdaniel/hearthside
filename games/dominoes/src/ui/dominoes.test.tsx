import { createDefaultProfileSettings, type ShellServices } from '@hearthside/game-core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DominoGameState, DominoSeatSnapshot, PlacedDominoTile } from '../types';
import type { DominoesWasmClient } from '../wasm/dominoesWasmClient';
import { computeSnakeChainLayout } from './DominoChain';
import { DominoesGame } from './DominoesGame';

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

describe('computeSnakeChainLayout', () => {
  const makeChain = (len: number, doublesAt: ReadonlySet<number> = new Set()): PlacedDominoTile[] =>
    Array.from({ length: len }, (_, i) => ({
      tile: { id: `${i % 7}-${(i + (doublesAt.has(i) ? 0 : 1)) % 7}`, low: i % 7, high: i % 7 },
      leftPip: i % 7,
      rightPip: doublesAt.has(i) ? i % 7 : (i + 1) % 7,
      isDouble: doublesAt.has(i),
      exposedValue: i % 7,
      playedBy: i % 2,
    }));

  const rectsOverlap = (
    a: { x: number; y: number; w: number; h: number },
    b: { x: number; y: number; w: number; h: number },
  ) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  const circleHitsRect = (
    cx: number,
    cy: number,
    r: number,
    rect: { x: number; y: number; w: number; h: number },
  ) => {
    const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
    const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
    const dx = cx - nx;
    const dy = cy - ny;
    return dx * dx + dy * dy < r * r;
  };

  it('winds continuously with 90-degree turns, perpendicular doubles, zero overlap, and unclipped end markers', () => {
    const doubles = new Set([2, 6, 10, 14, 19]);
    for (let len = 1; len <= 22; len++) {
      const layout = computeSnakeChainLayout(makeChain(len, doubles));
      expect(layout.nodes).toHaveLength(len);

      // Pairwise tile non-overlap + edge-to-edge winding adjacency.
      for (let i = 0; i < layout.nodes.length; i++) {
        const a = layout.nodes[i]!;
        for (let j = i + 1; j < layout.nodes.length; j++) {
          const b = layout.nodes[j]!;
          expect(rectsOverlap(a, b), `len=${len} overlap between ${i} and ${j}`).toBe(false);
        }
        if (i > 0) {
          const prev = layout.nodes[i - 1]!;
          const gapX = Math.max(0, a.x - (prev.x + prev.w), prev.x - (a.x + a.w));
          const gapY = Math.max(0, a.y - (prev.y + prev.h), prev.y - (a.y + a.h));
          expect(gapX, `len=${len} gapX between ${i - 1} and ${i}`).toBeLessThanOrEqual(5);
          expect(gapY, `len=${len} gapY between ${i - 1} and ${i}`).toBeLessThanOrEqual(5);
        }
      }

      // End markers stay strictly inside viewBox and never overlap any placed tile.
      for (const [name, anchor] of [
        ['left', layout.leftAnchor],
        ['right', layout.rightAnchor],
      ] as const) {
        expect(anchor.x, `len=${len} ${name}.x min`).toBeGreaterThanOrEqual(16);
        expect(anchor.x, `len=${len} ${name}.x max`).toBeLessThanOrEqual(layout.width - 16);
        expect(anchor.y, `len=${len} ${name}.y min`).toBeGreaterThanOrEqual(16);
        expect(anchor.y, `len=${len} ${name}.y max`).toBeLessThanOrEqual(layout.height - 16);
        for (let i = 0; i < layout.nodes.length; i++) {
          expect(
            circleHitsRect(anchor.x, anchor.y, 16, layout.nodes[i]!),
            `len=${len} ${name} marker hits tile ${i}`,
          ).toBe(false);
        }
      }
    }

    const longLayout = computeSnakeChainLayout(makeChain(14, doubles));
    expect(longLayout.nodes[2]?.orientation).toBe('vertical');
    expect(longLayout.nodes[0]?.orientation).toBe('horizontal');
    expect(longLayout.nodes.some((n) => n.isCorner)).toBe(true);
    expect(longLayout.nodes.some((n) => n.dir === -1)).toBe(true);
  });

  it('keeps stable viewBox scale for early chains so tiles do not shrink', () => {
    const l1 = computeSnakeChainLayout(makeChain(1));
    const l5 = computeSnakeChainLayout(makeChain(5));
    expect(l1.width).toBe(l5.width);
    expect(l1.height).toBe(l5.height);
  });
});

describe('DominoesGame', () => {
  it('shows Pass-and-Play privacy curtain before revealing rack and supports dual-end placement', async () => {
    const fakeState: DominoGameState = {
      seed: 1,
      options: { mode: 'draw', targetScore: 100 },
      seats: [
        { index: 0, kind: 'human', displayName: 'Alice' },
        { index: 1, kind: 'human', displayName: 'Bob' },
      ],
      phase: 'playing',
      roundNumber: 1,
      turn: 0,
      openingSeat: 0,
      hands: [[{ id: '2-5', low: 2, high: 5 }], [{ id: '1-3', low: 1, high: 3 }]],
      boneyard: [],
      chain: [
        {
          tile: { id: '2-5', low: 2, high: 5 },
          leftPip: 2,
          rightPip: 5,
          isDouble: false,
          exposedValue: 7,
          playedBy: 0,
        },
      ],
      leftEnd: 2,
      rightEnd: 5,
      consecutivePasses: 0,
      scores: [0, 0],
      roundPoints: 0,
      roundWinner: -1,
      roundTied: false,
      winnerSeat: -1,
      isTie: false,
      moveCount: 1,
      highlights: [{}, {}],
    };

    const fakeSnap: DominoSeatSnapshot = {
      ...fakeState,
      viewerSeat: 0,
      myHand: [{ id: '2-5', low: 2, high: 5 }],
      handCounts: [1, 1],
      boneyardCount: 0,
      openEndSum: 7,
      legalPlays: [{ tileId: '2-5', ends: ['left', 'right'] }],
      canDraw: false,
      canPass: false,
      revealedHands: [],
    };

    const applyAction = vi.fn().mockResolvedValue({ state: fakeState, events: [] });
    const mockClient: DominoesWasmClient = {
      newGame: vi.fn().mockResolvedValue(fakeState),
      applyAction,
      computeBotAction: vi.fn(),
      snapshotForSeat: vi.fn().mockResolvedValue(fakeSnap),
      dispose: vi.fn(),
    };

    render(
      <DominoesGame
        services={makeServices()}
        initialMode="pass_and_play"
        wasmClientFactory={() => mockClient}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Start Pass & Play' }));

    await waitFor(() => {
      expect(screen.getByTestId('pass-and-play-curtain')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('domino-tile-2-5')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Show Hand/i }));

    await waitFor(() => {
      expect(screen.getByTestId('domino-tile-2-5')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('domino-tile-2-5'));
    expect(screen.getByTestId('domino-play-left')).toBeInTheDocument();
    expect(screen.getByTestId('domino-play-right')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('domino-play-right'));

    await waitFor(() => {
      expect(applyAction).toHaveBeenCalledWith(fakeState, 0, {
        type: 'play',
        tileId: '2-5',
        end: 'right',
      });
    });
  });

  it('restores saved solo Dominoes match, deletes corrupted saves, and shows Resume banner on setup', async () => {
    const savedState: DominoGameState = {
      seed: 99,
      options: { mode: 'draw', targetScore: 100 },
      seats: [
        { index: 0, kind: 'human', displayName: 'Alice' },
        { index: 1, kind: 'cpu', displayName: 'Pip', characterId: 'pip', difficulty: 'easy' },
      ],
      phase: 'playing',
      roundNumber: 2,
      turn: 0,
      openingSeat: 0,
      hands: [[{ id: '3-6', low: 3, high: 6 }], [{ id: '1-4', low: 1, high: 4 }]],
      boneyard: [],
      chain: [
        {
          tile: { id: '6-6', low: 6, high: 6 },
          leftPip: 6,
          rightPip: 6,
          isDouble: true,
          exposedValue: 12,
          playedBy: 1,
        },
      ],
      leftEnd: 6,
      rightEnd: 6,
      consecutivePasses: 0,
      scores: [15, 20],
      roundPoints: 0,
      roundWinner: -1,
      roundTied: false,
      winnerSeat: -1,
      isTie: false,
      moveCount: 3,
      highlights: [{}, {}],
    };

    const savedSnap: DominoSeatSnapshot = {
      ...savedState,
      viewerSeat: 0,
      myHand: [{ id: '3-6', low: 3, high: 6 }],
      handCounts: [1, 1],
      boneyardCount: 0,
      openEndSum: 12,
      legalPlays: [{ tileId: '3-6', ends: ['left', 'right'] }],
      canDraw: false,
      canPass: false,
      revealedHands: [],
    };

    const services = makeServices();
    vi.mocked(services.storage.loadSave).mockResolvedValue({
      schemaVersion: 1,
      profileId: 'p1',
      gameId: 'dominoes',
      slot: 'solo',
      updatedAt: '2026-12-29T12:00:00Z',
      payload: JSON.stringify({
        mode: 'solo',
        state: savedState,
        options: savedState.options,
        elapsedMs: 1200,
      }),
    });

    const mockClient: DominoesWasmClient = {
      newGame: vi.fn(),
      applyAction: vi.fn(),
      computeBotAction: vi.fn(),
      snapshotForSeat: vi.fn().mockResolvedValue(savedSnap),
      dispose: vi.fn(),
    };

    const { unmount } = render(
      <DominoesGame services={services} initialMode="solo" wasmClientFactory={() => mockClient} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('domino-chain-stage')).toBeInTheDocument();
      expect(screen.getByTestId('domino-tile-3-6')).toBeInTheDocument();
    });

    // Going back to Setup should show the Resume Match banner.
    fireEvent.click(screen.getByRole('button', { name: 'New Game' }));
    await waitFor(() => {
      expect(screen.getByTestId('setup-resume-banner')).toBeInTheDocument();
      expect(screen.getByTestId('setup-resume-banner')).toHaveTextContent('Round 2 · 15–20');
    });
    unmount();

    // Corrupted JSON save should be deleted cleanly and remain on Setup.
    const corruptServices = makeServices();
    vi.mocked(corruptServices.storage.loadSave).mockResolvedValue({
      schemaVersion: 1,
      profileId: 'p1',
      gameId: 'dominoes',
      slot: 'solo',
      updatedAt: '2026-12-29T12:00:00Z',
      payload: '{not-valid-json',
    });

    render(
      <DominoesGame
        services={corruptServices}
        initialMode="solo"
        wasmClientFactory={() => mockClient}
      />,
    );

    await waitFor(() => {
      expect(corruptServices.storage.deleteSave).toHaveBeenCalledWith('solo');
    });
    expect(screen.getByTestId('dominoes-setup')).toBeInTheDocument();
  });
});
