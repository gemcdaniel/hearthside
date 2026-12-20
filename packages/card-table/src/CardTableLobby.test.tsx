import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CardTableLobby } from './CardTableLobby';
import type { CardRoomSnapshot } from './useCardRoom';

const HOST_ROOM: CardRoomSnapshot = {
  code: 'K7M4P2',
  gameId: 'crazy-eights',
  status: 'lobby',
  seatCount: 3,
  hostUserId: 'u-host',
  viewerSeat: 0,
  activeSeat: -1,
  seats: [
    {
      index: 0,
      kind: 'human',
      userId: 'u-host',
      displayName: 'Alice',
      difficulty: 'medium',
      connected: true,
      expression: 'idle',
      isHost: true,
    },
    {
      index: 1,
      kind: 'cpu',
      displayName: 'Random CPU',
      difficulty: 'medium',
      connected: true,
      expression: 'idle',
      randomCharacter: true,
    },
    {
      index: 2,
      kind: 'cpu',
      characterId: 'zorp',
      displayName: 'Zorp',
      difficulty: 'easy',
      connected: true,
      expression: 'idle',
    },
  ],
};

describe('CardTableLobby', () => {
  it('renders room code, host CPU assignment controls, Start Table, and Leave', () => {
    const onConfigureCpu = vi.fn();
    const onStart = vi.fn();
    const onLeave = vi.fn();

    render(
      <CardTableLobby
        title="Crazy Eights"
        room={HOST_ROOM}
        connectionStatus="connected"
        onConfigureCpu={onConfigureCpu}
        onStart={onStart}
        onLeave={onLeave}
      />,
    );

    expect(screen.getByText('K7M-4P2')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Seat 2 character'), { target: { value: 'pip' } });
    expect(onConfigureCpu).toHaveBeenCalledWith(1, 'pip', 'medium');

    fireEvent.change(screen.getByLabelText('Seat 3 difficulty'), { target: { value: 'hard' } });
    expect(onConfigureCpu).toHaveBeenCalledWith(2, 'zorp', 'hard');

    fireEvent.click(screen.getByRole('button', { name: 'Start Table' }));
    expect(onStart).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('gates online lobby controls in guest mode and offers Solo vs. CPU', () => {
    const onPlaySolo = vi.fn();
    render(
      <CardTableLobby
        title="Crazy Eights"
        room={null}
        connectionStatus="idle"
        isGuest
        onPlaySolo={onPlaySolo}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Copy Code' })).not.toBeInTheDocument();
    expect(screen.getByText(/Online multiplayer tables require signing in/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Play Solo vs. CPU' }));
    expect(onPlaySolo).toHaveBeenCalledTimes(1);
  });
});
