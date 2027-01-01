import { createDefaultProfileSettings, type ShellServices } from '@hearthside/game-core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Rummy500GameState, Rummy500SeatSnapshot } from '../types';
import type { Rummy500WasmClient } from '../wasm/rummy500WasmClient';
import { Rummy500Game } from './Rummy500Game';

function makeServices(savedPayload?: string): ShellServices {
  return {
    activeProfile: {
      id: 'guest',
      name: 'Alex',
      avatarId: 'fox',
      accentColor: 'terracotta',
      isChild: false,
      createdAt: '2026-12-31T00:00:00Z',
      isGuest: true,
    },
    settings: createDefaultProfileSettings(),
    storage: {
      loadSave: vi.fn().mockResolvedValue(
        savedPayload
          ? {
              schemaVersion: 1,
              profileId: 'guest',
              gameId: 'rummy500',
              slot: 'solo',
              updatedAt: '2026-12-31T00:00:00Z',
              payload: savedPayload,
            }
          : null,
      ),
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
  };
}

function baseState(
  phase: Rummy500GameState['phase'],
  handNumber = 1,
  scores = [45, 20],
): Rummy500GameState {
  return {
    seed: 101,
    options: { targetScore: 500, includeJokers: false, aceValue: 15, rummyBonus: true },
    seats: [
      { index: 0, kind: 'human', displayName: 'Alex', avatarId: 'fox', accentColor: 'terracotta' },
      { index: 1, kind: 'cpu', displayName: 'Pip', characterId: 'pip', difficulty: 'easy' },
    ],
    phase,
    handNumber,
    dealer: 0,
    turn: 0,
    scores,
    meldedPoints: phase === 'hand_summary' ? [55, 25] : [0, 0],
    rummyBonuses: [0, 0],
    bigMelds: [0, 0],
    winnerSeat: phase === 'finished' ? 0 : -1,
    actionSeq: 1,
  };
}

function snapshotFor(st: Rummy500GameState): Rummy500SeatSnapshot {
  return {
    phase: st.phase,
    options: st.options,
    handNumber: st.handNumber,
    dealer: st.dealer,
    turn: st.turn,
    viewerSeat: 0,
    myHand: ['7H', '7D', '7S', '2C'],
    opponentCounts: [0, 7],
    stockCount: 28,
    discardPile: ['9C'],
    tableMelds:
      st.phase === 'hand_summary'
        ? [{ id: 'm1', ownerSeat: 0, kind: 'set', cards: ['8H', '8D', '8S'] }]
        : [],
    meldedPoints: st.meldedPoints,
    scores: st.scores,
    lastRound:
      st.phase === 'hand_summary' || st.phase === 'finished'
        ? {
            handNumber: st.handNumber,
            outSeat: 0,
            rows: [
              {
                seat: 0,
                meldedPoints: 55,
                deadwood: 10,
                roundDelta: 45,
                totalAfter: st.scores[0]!,
              },
              { seat: 1, meldedPoints: 25, deadwood: 5, roundDelta: 20, totalAfter: st.scores[1]! },
            ],
          }
        : undefined,
    winnerSeat: st.winnerSeat,
    lastBanner: st.phase === 'hand_summary' ? 'Alex went out!' : 'Pick a card',
    seats: st.seats,
  };
}

describe('Rummy500Game progression & ergonomics', () => {
  it('shows centered Hand Complete modal with Deal Hand 2 and transitions cleanly to Hand 2', async () => {
    const hand1Summary = baseState('hand_summary', 1, [45, 20]);
    const hand2Draw = baseState('draw', 2, [45, 20]);

    const applyAction = vi.fn().mockResolvedValue({ state: hand2Draw, events: [] });
    const mockClient: Rummy500WasmClient = {
      newGame: vi.fn(),
      applyAction,
      computeBotAction: vi.fn(),
      snapshotForSeat: vi.fn(async (st) => snapshotFor(st)),
      dispose: vi.fn(),
    };

    const saved = JSON.stringify({
      state: hand1Summary,
      options: hand1Summary.options,
      elapsedMs: 0,
    });

    render(<Rummy500Game services={makeServices(saved)} wasmClientFactory={() => mockClient} />);

    expect(await screen.findByTestId('rummy500-hand-summary')).toBeInTheDocument();
    expect(screen.getByText('Hand 1 Complete')).toBeInTheDocument();
    const dealBtn = screen.getByTestId('rummy500-next-hand-btn');
    expect(dealBtn).toHaveTextContent('Deal Hand 2');

    fireEvent.click(dealBtn);

    await waitFor(() => {
      expect(applyAction).toHaveBeenCalledWith(hand1Summary, 0, { type: 'next_hand' });
    });
    expect(await screen.findByTestId('rummy500-hand-badge')).toHaveTextContent('Hand 2');
    expect(screen.queryByTestId('rummy500-hand-summary')).not.toBeInTheDocument();
    expect(screen.getByTestId('rummy500-turn-prompt')).toHaveTextContent(
      'Tap Stock or Discard to draw',
    );
    expect(screen.getByText('You: 45/500')).toBeInTheDocument();
    expect(screen.getByText('No melds on the table yet')).toBeInTheDocument();
  });

  it('supports View Final Results gate when target score is reached', async () => {
    const activePlay = baseState('meld_and_layoff', 3, [470, 210]);
    const finished = baseState('finished', 3, [515, 210]);
    const applyAction = vi.fn().mockResolvedValue({ state: finished, events: [] });
    const mockClient: Rummy500WasmClient = {
      newGame: vi.fn(),
      applyAction,
      computeBotAction: vi.fn(),
      snapshotForSeat: vi.fn(async (st) => snapshotFor(st)),
      dispose: vi.fn(),
    };

    const saved = JSON.stringify({
      state: activePlay,
      options: activePlay.options,
      elapsedMs: 0,
    });
    render(<Rummy500Game services={makeServices(saved)} wasmClientFactory={() => mockClient} />);

    await screen.findByTestId('rummy500-turn-prompt');
    fireEvent.click(screen.getByRole('button', { name: /Seven of Hearts/i }));
    fireEvent.click(screen.getByTestId('rummy500-discard-btn'));

    // Finishing a hand with target score reached shows Hand Complete modal -> View Final Results
    expect(await screen.findByTestId('rummy500-hand-summary')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('rummy500-view-final-btn'));
    expect(await screen.findByTestId('rummy500-match-complete')).toBeInTheDocument();
  });

  it('shows contextual Meld (+pts) and Sort toggle in meld_and_layoff phase', async () => {
    const playState = baseState('meld_and_layoff', 1, [0, 0]);
    const mockClient: Rummy500WasmClient = {
      newGame: vi.fn(),
      applyAction: vi.fn(),
      computeBotAction: vi.fn(),
      snapshotForSeat: vi.fn(async (st) => snapshotFor(st)),
      dispose: vi.fn(),
    };

    const saved = JSON.stringify({ state: playState, options: playState.options, elapsedMs: 0 });
    render(<Rummy500Game services={makeServices(saved)} wasmClientFactory={() => mockClient} />);

    expect(await screen.findByTestId('rummy500-turn-prompt')).toHaveTextContent(
      'Meld, Lay Off, or pick 1 card to Discard',
    );

    const sortBtn = screen.getByTestId('rummy500-sort-btn');
    expect(sortBtn).toHaveTextContent('Sort: Rank');
    fireEvent.click(sortBtn);
    expect(sortBtn).toHaveTextContent('Sort: Suit');

    // Selecting 1 card enables Discard [label]
    fireEvent.click(screen.getByRole('button', { name: /Seven of Hearts/i }));
    expect(screen.getByTestId('rummy500-discard-btn')).toBeEnabled();
    expect(screen.getByTestId('rummy500-discard-btn')).toHaveTextContent('Discard 7♥');

    // Selecting 3 Sevens lights up Meld (+15 pts) and shows live selection + Clear button
    fireEvent.click(screen.getByRole('button', { name: /Seven of Diamonds/i }));
    fireEvent.click(screen.getByRole('button', { name: /Seven of Spades/i }));
    const meldBtn = screen.getByTestId('rummy500-meld-btn');
    expect(meldBtn).toBeEnabled();
    expect(meldBtn).toHaveTextContent('Meld (+15 pts)');
    expect(screen.getByTestId('rummy500-turn-prompt')).toHaveTextContent(/^Selected \(3\):/);

    fireEvent.click(screen.getByTestId('rummy500-clear-btn'));
    expect(meldBtn).toBeDisabled();
    expect(screen.getByTestId('rummy500-turn-prompt')).toHaveTextContent(
      'Meld, Lay Off, or pick 1 card to Discard',
    );
  });
});
