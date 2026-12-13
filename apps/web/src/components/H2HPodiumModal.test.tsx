import { useState } from 'react';
import type { RoomSnapshot } from '@hearthside/game-core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { H2HPodiumModal } from './H2HPodiumModal';

const finishedRoom: RoomSnapshot = {
  code: 'K7M4P2',
  state: 'finished',
  hostProfileId: 'rp-1',
  difficulty: 'medium',
  hintsAllowed: false,
  maxPlayers: 4,
  minPlayers: 2,
  matchNumber: 1,
  createdAt: '2026-12-12T15:00:00.000000Z',
  startAt: '2026-12-12T15:00:03.000000Z',
  finishedAt: '2026-12-12T15:02:10.000000Z',
  serverTime: '2026-12-12T15:02:10.000000Z',
  players: [
    {
      profileId: 'rp-1',
      nickname: 'Cozy Fox',
      avatarId: 'fox',
      accentColor: 'terracotta',
      isChild: false,
      isHost: true,
      connected: true,
      ready: true,
      progress: 100,
      status: 'finished',
      rank: 2,
      elapsedMs: 127_000,
    },
    {
      profileId: 'rp-2',
      nickname: 'Sunny Otter',
      avatarId: 'otter',
      accentColor: 'sage',
      isChild: true,
      isHost: false,
      connected: true,
      ready: true,
      progress: 100,
      status: 'finished',
      rank: 1,
      elapsedMs: 92_000,
    },
  ],
};

describe('H2HPodiumModal', () => {
  it('renders ordered standings and lets the host trigger Rematch', () => {
    const onRematch = vi.fn();
    const onLeaveToPlay = vi.fn();

    render(
      <H2HPodiumModal
        open={true}
        room={finishedRoom}
        localRemoteProfileId="rp-1"
        connectionStatus="connected"
        onRematch={onRematch}
        onLeaveToPlay={onLeaveToPlay}
      />,
    );

    expect(screen.getByRole('dialog', { name: 'Race Results' })).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('#1');
    expect(items[0]).toHaveTextContent('Sunny Otter');
    expect(items[0]).toHaveTextContent('01:32');

    expect(items[1]).toHaveTextContent('#2');
    expect(items[1]).toHaveTextContent('Cozy Fox (You)');
    expect(items[1]).toHaveTextContent('02:07');

    fireEvent.click(screen.getByRole('button', { name: 'Rematch' }));
    expect(onRematch).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Back to Play' }));
    expect(onLeaveToPlay).toHaveBeenCalledTimes(1);
  });

  it('shows waiting status and ongoing opponent percentage when guest is viewing partial standings', () => {
    const partialRoom: RoomSnapshot = {
      ...finishedRoom,
      state: 'playing',
      players: [
        { ...finishedRoom.players[1]!, rank: 1, elapsedMs: 92_000 },
        {
          profileId: 'rp-1',
          nickname: 'Cozy Fox',
          avatarId: 'fox',
          accentColor: 'terracotta',
          isChild: false,
          isHost: true,
          connected: true,
          ready: true,
          progress: 72,
          status: 'active',
        },
      ],
    };

    render(
      <H2HPodiumModal
        open={true}
        room={partialRoom}
        localRemoteProfileId="rp-2"
        connectionStatus="connected"
        onRematch={vi.fn()}
        onLeaveToPlay={vi.fn()}
      />,
    );

    expect(screen.getByRole('dialog', { name: 'Puzzle Solved!' })).toBeInTheDocument();
    expect(screen.getByText('Racing… (72%)')).toBeInTheDocument();
    expect(screen.getByText('Waiting for other racers to finish…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rematch' })).not.toBeInTheDocument();
  });

  it('shows reconnecting status notice and disables Rematch while reconnecting', () => {
    render(
      <H2HPodiumModal
        open={true}
        room={finishedRoom}
        localRemoteProfileId="rp-1"
        connectionStatus="reconnecting"
        onRematch={vi.fn()}
        onLeaveToPlay={vi.fn()}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Reconnecting for live standings…');
    expect(screen.getByRole('button', { name: 'Rematch' })).toBeDisabled();
  });

  it('traps focus inside the dialog and restores focus to trigger when closed or Escape pressed', () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Podium
          </button>
          <H2HPodiumModal
            open={open}
            room={finishedRoom}
            localRemoteProfileId="rp-1"
            connectionStatus="connected"
            onRematch={vi.fn()}
            onLeaveToPlay={() => setOpen(false)}
          />
        </div>
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open Podium' });
    trigger.focus();
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Race Results' });
    const rematchBtn = screen.getByRole('button', { name: 'Rematch' });
    const backBtn = screen.getByRole('button', { name: 'Back to Play' });

    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(rematchBtn).toHaveFocus();

    // Tab forward from last focusable button wraps to first focusable button inside dialog.
    backBtn.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(rematchBtn).toHaveFocus();

    // Shift+Tab from first focusable button wraps to last focusable button inside dialog.
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(backBtn).toHaveFocus();

    // Pressing Escape dismisses and restores focus to triggering button.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Race Results' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('renders Wordtiles podium with guessesUsed/maxGuesses, DNF below finishers, and target reveal', () => {
    const wtRoom: RoomSnapshot = {
      ...finishedRoom,
      gameId: 'wordtiles',
      wordtilesMode: '5-letter',
      hardMode: true,
      wordtilesPuzzle: {
        puzzleId: 'wt-1',
        mode: '5-letter',
        wordLength: 5,
        boardCount: 1,
        maxGuesses: 6,
        hardMode: true,
      },
      myWordtiles: {
        guesses: ['SLATE', 'CRANE'],
        rows: [],
        boards: [],
        targets: ['CRANE'],
      },
      players: [
        {
          ...finishedRoom.players[1]!,
          rank: 1,
          guessesUsed: 2,
          maxGuesses: 6,
          elapsedMs: 92_000,
          status: 'finished',
        },
        {
          ...finishedRoom.players[0]!,
          rank: 2,
          guessesUsed: 6,
          maxGuesses: 6,
          elapsedMs: 120_000,
          status: 'dnf',
        },
      ],
    };

    render(
      <H2HPodiumModal
        open={true}
        room={wtRoom}
        localRemoteProfileId="rp-1"
        connectionStatus="connected"
        onRematch={vi.fn()}
        onLeaveToPlay={vi.fn()}
      />,
    );

    expect(screen.getByText('CRANE')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('#1');
    expect(items[0]).toHaveTextContent('Sunny Otter');
    expect(items[0]).toHaveTextContent('2/6 · 01:32');

    expect(items[1]).toHaveTextContent('DNF');
    expect(items[1]).toHaveTextContent('Cozy Fox (You)');
    expect(items[1]).toHaveTextContent('DNF (6/6)');
  });
});
