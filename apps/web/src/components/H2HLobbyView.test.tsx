import type { RoomSnapshot } from '@hearthside/game-core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { H2HLobbyView } from './H2HLobbyView';

function buildRoom(overrides: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    code: 'K7M4P2',
    state: 'lobby',
    hostProfileId: 'host-1',
    difficulty: 'medium',
    hintsAllowed: false,
    maxPlayers: 4,
    minPlayers: 2,
    matchNumber: 0,
    createdAt: '2026-12-12T15:00:00.000000Z',
    serverTime: '2026-12-12T15:00:00.000000Z',
    players: [
      {
        profileId: 'host-1',
        nickname: 'Cozy Fox',
        avatarId: 'fox',
        accentColor: 'terracotta',
        isChild: false,
        isHost: true,
        connected: true,
        ready: false,
        progress: 0,
        status: 'active',
      },
      {
        profileId: 'guest-1',
        nickname: 'Sunny Otter',
        avatarId: 'otter',
        accentColor: 'sage',
        isChild: true,
        isHost: false,
        connected: true,
        ready: false,
        progress: 0,
        status: 'active',
      },
    ],
    ...overrides,
  };
}

describe('H2HLobbyView', () => {
  it('renders formatted room code, host controls, and gates Start Race until guests are ready', () => {
    const onUpdateSettings = vi.fn();
    const onStartMatch = vi.fn();
    const onLeave = vi.fn();

    const { rerender } = render(
      <H2HLobbyView
        roomCode="K7M4P2"
        room={buildRoom()}
        localRemoteProfileId="host-1"
        connectionStatus="connected"
        lastError={null}
        terminalError={null}
        onSetReady={vi.fn()}
        onUpdateSettings={onUpdateSettings}
        onStartMatch={onStartMatch}
        onLeave={onLeave}
      />,
    );

    expect(screen.getByTestId('h2h-room-code')).toHaveTextContent('K7M-4P2');
    const startBtn = screen.getByRole('button', { name: 'Start Race' });
    expect(startBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Hard' }));
    expect(onUpdateSettings).toHaveBeenCalledWith({ difficulty: 'hard' });

    fireEvent.click(screen.getByRole('button', { name: 'Hints Allowed: OFF' }));
    expect(onUpdateSettings).toHaveBeenCalledWith({ hintsAllowed: true });

    const readyRoom = buildRoom({
      players: [buildRoom().players[0]!, { ...buildRoom().players[1]!, ready: true }],
    });
    rerender(
      <H2HLobbyView
        roomCode="K7M4P2"
        room={readyRoom}
        localRemoteProfileId="host-1"
        connectionStatus="connected"
        lastError={null}
        terminalError={null}
        onSetReady={vi.fn()}
        onUpdateSettings={onUpdateSettings}
        onStartMatch={onStartMatch}
        onLeave={onLeave}
      />,
    );

    const enabledStart = screen.getByRole('button', { name: 'Start Race' });
    expect(enabledStart).toBeEnabled();
    fireEvent.click(enabledStart);
    expect(onStartMatch).toHaveBeenCalledTimes(1);
  });

  it('shows Ready Up toggle and read-only rules for guest players', () => {
    const onSetReady = vi.fn();
    render(
      <H2HLobbyView
        roomCode="K7M4P2"
        room={buildRoom()}
        localRemoteProfileId="guest-1"
        connectionStatus="connected"
        lastError={null}
        terminalError={null}
        onSetReady={onSetReady}
        onUpdateSettings={vi.fn()}
        onStartMatch={vi.fn()}
        onLeave={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Start Race' })).not.toBeInTheDocument();
    expect(screen.getByText('Hints Off')).toBeInTheDocument();

    const readyBtn = screen.getByRole('button', { name: 'Ready Up' });
    fireEvent.click(readyBtn);
    expect(onSetReady).toHaveBeenCalledWith(true);
  });

  it('renders Wordtiles Race Room and dispatches Wordtiles mode and Hard Mode updates', () => {
    const onUpdateSettings = vi.fn();
    const wordtilesRoom = buildRoom({
      gameId: 'wordtiles',
      wordtilesMode: '5-letter',
      hardMode: false,
    });

    render(
      <H2HLobbyView
        roomCode="K7M4P2"
        room={wordtilesRoom}
        localRemoteProfileId="host-1"
        connectionStatus="connected"
        lastError={null}
        terminalError={null}
        onSetReady={vi.fn()}
        onUpdateSettings={onUpdateSettings}
        onStartMatch={vi.fn()}
        onLeave={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Word Tiles Race Room' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quordle' }));
    expect(onUpdateSettings).toHaveBeenCalledWith({ wordtilesMode: 'quordle' });

    fireEvent.click(screen.getByRole('button', { name: 'Hard Mode: OFF' }));
    expect(onUpdateSettings).toHaveBeenCalledWith({ hardMode: true });
  });
});
