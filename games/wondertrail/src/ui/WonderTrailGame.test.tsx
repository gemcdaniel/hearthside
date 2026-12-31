import { createDefaultProfileSettings, type ShellServices } from '@hearthside/game-core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TrailBoardDef, TrailMoveResult } from '../types';
import { computePawnClusterOffsets, getBoardPathPoints } from './boardGeometry';
import { WonderTrailBoard } from './WonderTrailBoard';
import { WonderTrailGame } from './WonderTrailGame';

function makeServices(isGuest = false): ShellServices {
  return {
    activeProfile: {
      id: isGuest ? 'guest' : 'u-1',
      name: 'Maya',
      avatarId: 'fox',
      accentColor: 'terracotta',
      isChild: false,
      createdAt: '2026-12-29T00:00:00Z',
      isGuest,
    },
    settings: createDefaultProfileSettings(),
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
    } as unknown as ShellServices['storage'],
    audio: {
      playCue: vi.fn(),
      setEnabled: vi.fn(),
      isEnabled: () => true,
    } as unknown as ShellServices['audio'],
    onExitToLibrary: vi.fn(),
  };
}

describe('boardGeometry', () => {
  it('provides calibrated stepping-stone coordinates per painted board theme', () => {
    const ck = getBoardPathPoints('candy_kingdom');
    const ew = getBoardPathPoints('enchanted_woodland');
    const ss = getBoardPathPoints('starlight_spaceway');
    expect(ck).toHaveLength(55);
    expect(ew).toHaveLength(55);
    expect(ss).toHaveLength(80);
    expect(ck[0]).not.toEqual(ck[54]);
    expect(ss[0]).not.toEqual(ss[79]);
  });

  it('computes non-overlapping cluster offsets for 2, 3, and 4 pawns', () => {
    for (const count of [2, 3, 4]) {
      const seen = new Set<string>();
      for (let i = 0; i < count; i++) {
        const pt = computePawnClusterOffsets(count, i);
        seen.add(`${pt.x},${pt.y}`);
      }
      expect(seen.size).toBe(count);
    }
    expect(computePawnClusterOffsets(1, 0)).toEqual({ x: 0, y: 0 });
  });
});

describe('WonderTrailGame setup', () => {
  it('switches board themes and updates Pass & Play themed pawns', () => {
    render(<WonderTrailGame services={makeServices(false)} />);
    expect(screen.getByTestId('wondertrail-setup')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Pass & Play' }));
    expect(screen.getByRole('button', { name: 'Gingerbread for Seat 1' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Enchanted Woodland' }));
    expect(screen.getByRole('button', { name: 'Fox for Seat 1' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Starlight Spaceway' }));
    expect(screen.getByRole('button', { name: 'Rocket for Seat 1' })).toBeInTheDocument();
  });

  it('hides Online Family Tables tab in guest mode', () => {
    render(<WonderTrailGame services={makeServices(true)} />);
    expect(screen.queryByRole('tab', { name: 'Online Family Tables' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Pass & Play' })).toBeInTheDocument();
  });

  it('persists Solo piece selection and swaps duplicate Pass & Play pieces uniquely', () => {
    window.localStorage.clear();
    render(<WonderTrailGame services={makeServices(false)} />);

    const picker = screen.getByTestId('wondertrail-pawn-picker');
    expect(picker).toBeInTheDocument();
    const cupcakeBtn = screen.getByRole('button', { name: 'Cupcake' });
    fireEvent.click(cupcakeBtn);
    expect(cupcakeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(window.localStorage.getItem('hearthside:wondertrail:pawnSlot:u-1')).toBe('1');

    // Theme switch preserves slot index 1 (Owl).
    fireEvent.click(screen.getByRole('button', { name: 'Enchanted Woodland' }));
    expect(screen.getByRole('button', { name: 'Owl' })).toHaveAttribute('aria-pressed', 'true');

    // Pass & Play swaps unique pawns instead of duplicating, and preserves slots on theme change.
    fireEvent.click(screen.getByRole('tab', { name: 'Pass & Play' }));
    expect(screen.queryByTestId('wondertrail-pawn-picker')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fox for Seat 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Owl for Seat 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const owlForSeat1 = screen.getByRole('button', { name: 'Owl for Seat 1' });
    expect(owlForSeat1).toHaveAttribute('data-taken-by', '2');
    expect(owlForSeat1).toHaveAttribute('title', 'Swap with Seat 2');
    fireEvent.click(owlForSeat1);

    expect(screen.getByRole('button', { name: 'Owl for Seat 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Fox for Seat 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Starlight Spaceway' }));
    expect(screen.getByRole('button', { name: 'Astronaut for Seat 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Rocket for Seat 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

describe('WonderTrailBoard null safety', () => {
  it('handles zero-hop move with null hopPath without crashing and completes animation', () => {
    const onAnimationDone = vi.fn();
    const board: TrailBoardDef = {
      theme: 'candy_kingdom',
      name: 'Candy Kingdom',
      finishIndex: 54,
      finishName: 'Candy Castle',
      exactFinishColor: 'red',
      exactFinishShape: 'circle',
      pawns: [{ id: 'gingerbread', label: 'Gingerbread' }],
      shortcuts: [],
      landmarks: [],
      stickySpaces: [],
      tiles: [{ index: 0, kind: 'color', color: 'red', shape: 'circle' }],
    };
    const nullHopMove = {
      seatIndex: 0,
      drawnCard: { id: 'lm-1', kind: 'landmark', landmarkId: 'lm', landmarkName: 'Gumdrop Pass' },
      startIndex: 10,
      endIndex: 10,
      hopPath: null as unknown as number[],
      shortcutTaken: null,
      landmarkJumped: false,
      landmarkStayedPut: true,
      stickyTriggered: false,
      skippedStickyTurn: false,
      reachedFinish: false,
      winnerSeat: -1,
    } satisfies TrailMoveResult;

    const { rerender } = render(
      <WonderTrailBoard
        board={board}
        positions={[10, 0]}
        seatPawns={['gingerbread', 'cupcake']}
        seatNames={['Maya', 'Pip']}
        stickyTrapped={[false, false]}
        stickySpacesEnabled
        lastMove={null}
        moveSeq={0}
        instant={false}
        onAnimationDone={onAnimationDone}
      />,
    );

    expect(() =>
      rerender(
        <WonderTrailBoard
          board={board}
          positions={[10, 0]}
          seatPawns={['gingerbread', 'cupcake']}
          seatNames={['Maya', 'Pip']}
          stickyTrapped={[false, false]}
          stickySpacesEnabled
          lastMove={nullHopMove}
          moveSeq={1}
          instant={false}
          onAnimationDone={onAnimationDone}
        />,
      ),
    ).not.toThrow();

    expect(onAnimationDone).toHaveBeenCalledTimes(1);
  });
});
