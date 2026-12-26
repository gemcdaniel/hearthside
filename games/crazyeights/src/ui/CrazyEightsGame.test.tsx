import {
  createDefaultProfileSettings,
  type AudioService,
  type GameStorageService,
  type Profile,
  type ShellServices,
} from '@hearthside/game-core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CrazyEightsGame } from './CrazyEightsGame';
import { RoundEndModal } from './RoundEndModal';
import { SuitPickerModal } from './SuitPickerModal';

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

function makeServices(isGuest: boolean): ShellServices {
  const profile: Profile = {
    id: isGuest ? 'guest' : 'u-1',
    name: isGuest ? 'Guest' : 'Alice',
    avatarId: 'bear',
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

describe('CrazyEightsGame UI', () => {
  it('hides online Host / Join Table entrypoint in guest mode', () => {
    render(<CrazyEightsGame services={makeServices(true)} initialMode="solo" />);
    expect(screen.getByRole('heading', { name: 'Crazy Eights' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deal Cards' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Host / Join Table' })).not.toBeInTheDocument();
  });

  it('shows online Host / Join Table entrypoint when signed in', () => {
    render(<CrazyEightsGame services={makeServices(false)} initialMode="solo" />);
    expect(screen.getByRole('button', { name: 'Host / Join Table' })).toBeInTheDocument();
  });

  it('picks a suit cleanly in SuitPickerModal', () => {
    const onPickSuit = vi.fn();
    const onCancel = vi.fn();
    render(<SuitPickerModal open onPickSuit={onPickSuit} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hearts' }));
    expect(onPickSuit).toHaveBeenCalledWith('H');
  });

  it('renders winner and scores in RoundEndModal', () => {
    const onPlayAgain = vi.fn();
    const onBackToPlay = vi.fn();
    render(
      <RoundEndModal
        open
        winnerSeat={1}
        finishReason="empty_hand"
        viewerSeat={0}
        seats={[
          {
            index: 0,
            kind: 'human',
            displayName: 'Alice',
            connected: true,
            expression: 'idle',
            handCount: 2,
            score: 60,
          },
          {
            index: 1,
            kind: 'cpu',
            characterId: 'zorp',
            displayName: 'Zorp',
            difficulty: 'medium',
            connected: true,
            expression: 'celebrating',
            handCount: 0,
            score: 0,
          },
        ]}
        onPlayAgain={onPlayAgain}
        onBackToPlay={onBackToPlay}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Zorp Won!' })).toBeInTheDocument();
    expect(screen.getByText('60 pts')).toBeInTheDocument();
    expect(screen.getByText('Winner · 0 pts')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Play Again' }));
    expect(onPlayAgain).toHaveBeenCalledTimes(1);
  });

  it('renders stalemate tie badges and actual scores in RoundEndModal', () => {
    render(
      <RoundEndModal
        open
        winnerSeat={-1}
        winnerSeats={[0, 1]}
        finishReason="blocked_tie"
        viewerSeat={0}
        seats={[
          {
            index: 0,
            kind: 'human',
            displayName: 'Alice',
            connected: true,
            expression: 'celebrating',
            handCount: 1,
            score: 12,
          },
          {
            index: 1,
            kind: 'cpu',
            characterId: 'zorp',
            displayName: 'Zorp',
            difficulty: 'medium',
            connected: true,
            expression: 'celebrating',
            handCount: 1,
            score: 12,
          },
        ]}
        onPlayAgain={vi.fn()}
        onBackToPlay={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Tie Game: You & Zorp!' })).toBeInTheDocument();
    expect(screen.getAllByText('Tied for 1st · 12 pts')).toHaveLength(2);
    expect(screen.queryByText(/Winner · 0 pts/)).not.toBeInTheDocument();
  });

  it('renders actual score for single stalemate winner in RoundEndModal', () => {
    render(
      <RoundEndModal
        open
        winnerSeat={0}
        winnerSeats={[0]}
        finishReason="blocked_lowest_points"
        viewerSeat={0}
        seats={[
          {
            index: 0,
            kind: 'human',
            displayName: 'Alice',
            connected: true,
            expression: 'celebrating',
            handCount: 1,
            score: 5,
          },
          {
            index: 1,
            kind: 'cpu',
            characterId: 'zorp',
            displayName: 'Zorp',
            difficulty: 'medium',
            connected: true,
            expression: 'shocked',
            handCount: 2,
            score: 15,
          },
        ]}
        onPlayAgain={vi.fn()}
        onBackToPlay={vi.fn()}
      />,
    );
    expect(screen.getByText('Winner · 5 pts')).toBeInTheDocument();
  });
});
