import type { RoomSnapshot } from '@hearthside/game-core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { H2HOpponentStrip } from './H2HOpponentStrip';

const baseRoom: RoomSnapshot = {
  code: 'K7M4P2',
  state: 'playing',
  hostProfileId: 'rp-1',
  difficulty: 'easy',
  hintsAllowed: false,
  maxPlayers: 4,
  minPlayers: 2,
  matchNumber: 1,
  createdAt: '2026-12-12T15:00:00.000000Z',
  startAt: '2026-12-12T15:00:03.000000Z',
  serverTime: '2026-12-12T15:00:40.000000Z',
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
      progress: 50,
      status: 'active',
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
      progress: 64,
      status: 'active',
    },
    {
      profileId: 'rp-3',
      nickname: 'Clever Owl',
      avatarId: 'owl',
      accentColor: 'cobalt',
      isChild: false,
      isHost: false,
      connected: true,
      ready: true,
      progress: 100,
      status: 'finished',
      rank: 1,
      elapsedMs: 65_000,
    },
  ],
};

describe('H2HOpponentStrip', () => {
  it('renders spoiler-free progress bars, rank badges, and reconnecting pill without leaking local board details', () => {
    render(
      <H2HOpponentStrip
        room={baseRoom}
        localRemoteProfileId="rp-1"
        connectionStatus="reconnecting"
      />,
    );

    expect(screen.getByText('K7M-4P2')).toBeInTheDocument();
    expect(screen.getByText('Reconnecting…')).toBeInTheDocument();

    // Only opponents appear in the strip (not Cozy Fox).
    expect(screen.queryByText('Cozy Fox')).not.toBeInTheDocument();
    expect(screen.getByText('Sunny Otter')).toBeInTheDocument();
    expect(screen.getByText('64%')).toBeInTheDocument();

    const otterBar = screen.getByRole('progressbar', { name: 'Sunny Otter progress' });
    expect(otterBar).toHaveAttribute('aria-valuenow', '64');

    expect(screen.getByText('Clever Owl')).toBeInTheDocument();
    expect(screen.getByText('#1 · 01:05')).toBeInTheDocument();
  });
});
