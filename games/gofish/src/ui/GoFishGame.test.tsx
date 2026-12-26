import {
  createDefaultProfileSettings,
  type AudioService,
  type GameStorageService,
  type Profile,
  type ShellServices,
} from '@hearthside/game-core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { formatTurnEvent, sortHandCodes } from '../types';
import { GoFishGame } from './GoFishGame';
import { RoundEndModal } from './RoundEndModal';

const NOOP_AUDIO: AudioService = {
  unlock: async () => {},
  playSfx: () => {},
  setSfxEnabled: () => {},
  setSfxVolume: () => {},
  setMusicEnabled: () => {},
  setMusicVolume: () => {},
  playMusicTrack: () => {},
  stopMusic: () => {},
};

const NOOP_STORAGE: GameStorageService = {
  loadSave: async () => null,
  saveGame: async () => {},
  deleteSave: async () => {},
  listSaves: async () => [],
  loadStats: async () => null,
  saveStats: async () => {},
  recordCompletedPuzzle: async () => {},
  listCompletedPuzzles: async () => [],
  loadCachedPuzzle: async () => null,
  saveCachedPuzzle: async () => {},
};

function makeServices(isGuest = false): ShellServices {
  const profile: Profile = {
    id: isGuest ? 'guest' : 'u-1',
    name: isGuest ? 'Guest' : 'Alex',
    avatarId: 'fox',
    accentColor: 'cobalt',
    createdAt: '2026-12-20T00:00:00.000Z',
    isGuest,
  };
  return {
    activeProfile: profile,
    settings: createDefaultProfileSettings('light'),
    storage: NOOP_STORAGE,
    audio: NOOP_AUDIO,
    onExitToLibrary: vi.fn(),
  };
}

describe('GoFish helpers', () => {
  it('sorts hands by rank then suit', () => {
    expect(sortHandCodes(['AS', '2H', '2C', '10D', '10C'])).toEqual([
      '2C',
      '2H',
      '10C',
      '10D',
      'AS',
    ]);
  });

  it('formats turn events cleanly for hits, Go Fish, wish, and books', () => {
    const seats = [
      { index: 0, displayName: 'Alex' },
      { index: 1, displayName: 'Pip' },
    ];
    expect(
      formatTurnEvent(
        {
          askerSeat: 0,
          targetSeat: 1,
          rank: 7,
          cardsTransferred: 2,
          wentFishing: false,
          fishedWish: false,
          booksCompleted: [7],
        },
        seats,
        0,
      ),
    ).toBe('You asked Pip for 7s — got 2! Book of 7s!');

    expect(
      formatTurnEvent(
        {
          askerSeat: 1,
          targetSeat: 0,
          rank: 14,
          cardsTransferred: 0,
          wentFishing: true,
          fishedWish: false,
        },
        seats,
        0,
      ),
    ).toBe('Pip asked you for Aces — Go Fish!');

    expect(
      formatTurnEvent(
        {
          askerSeat: 0,
          targetSeat: 1,
          rank: 12,
          cardsTransferred: 0,
          wentFishing: true,
          fishedWish: true,
        },
        seats,
        0,
      ),
    ).toBe('You asked Pip for Queens — fished a wish!');
  });
});

describe('GoFishGame', () => {
  it('shows Host / Join Table for signed-in users and hides it for guests', () => {
    const { rerender } = render(<GoFishGame services={makeServices(false)} />);
    expect(screen.getByRole('button', { name: 'Host / Join Table' })).toBeInTheDocument();

    rerender(<GoFishGame services={makeServices(true)} />);
    expect(screen.queryByRole('button', { name: 'Host / Join Table' })).not.toBeInTheDocument();
  });

  it('renders tie winners in RoundEndModal', () => {
    render(
      <RoundEndModal
        open={true}
        winnerSeats={[0, 1]}
        viewerSeat={0}
        seats={[
          {
            index: 0,
            kind: 'human',
            displayName: 'Alex',
            connected: true,
            expression: 'celebrating',
            handCount: 0,
            books: [2, 3, 4, 5, 6, 7],
          },
          {
            index: 1,
            kind: 'cpu',
            characterId: 'pip',
            displayName: 'Pip',
            difficulty: 'medium',
            connected: true,
            expression: 'celebrating',
            handCount: 0,
            books: [8, 9, 10, 11, 12, 13],
          },
        ]}
        onPlayAgain={vi.fn()}
        onBackToPlay={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Tie Game: You & Pip!' })).toBeInTheDocument();
    expect(screen.getAllByText(/Tied for 1st · 6 books/)).toHaveLength(2);
    expect(screen.queryByText(/Winner ·/)).not.toBeInTheDocument();
  });
});
