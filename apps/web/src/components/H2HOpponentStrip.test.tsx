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

  it('renders spoiler-free Wordtiles color pips, guess count, and DNF without exposing letters', () => {
    const wordtilesRoom: RoomSnapshot = {
      ...baseRoom,
      gameId: 'wordtiles',
      wordtilesMode: '5-letter',
      hardMode: false,
      players: [
        {
          ...baseRoom.players[0]!,
          guessesUsed: 2,
          maxGuesses: 6,
          pips: [
            ['absent', 'present', 'absent', 'correct', 'absent'],
            ['correct', 'absent', 'present', 'correct', 'absent'],
          ],
        },
        {
          ...baseRoom.players[1]!,
          guessesUsed: 3,
          maxGuesses: 6,
          pips: [
            ['absent', 'absent', 'present', 'absent', 'absent'],
            ['present', 'correct', 'absent', 'absent', 'correct'],
            ['correct', 'correct', 'present', 'absent', 'correct'],
          ],
        },
        {
          ...baseRoom.players[2]!,
          status: 'dnf',
          rank: undefined,
          elapsedMs: 120_000,
          guessesUsed: 6,
          maxGuesses: 6,
          pips: [['absent', 'absent', 'absent', 'absent', 'absent']],
        },
      ],
    };

    const { container } = render(
      <H2HOpponentStrip
        room={wordtilesRoom}
        localRemoteProfileId="rp-1"
        connectionStatus="connected"
      />,
    );

    expect(screen.getByText('Sunny Otter')).toBeInTheDocument();
    expect(screen.getByText('3/6')).toBeInTheDocument();
    expect(screen.getByText(/DNF/)).toBeInTheDocument();
    expect(container.querySelectorAll('.hs-h2h-pip-grid').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.hs-h2h-pip[data-state="correct"]').length).toBe(5);
    expect(container.textContent).not.toMatch(/CRANE|SLATE|APPLE/);
  });
});
