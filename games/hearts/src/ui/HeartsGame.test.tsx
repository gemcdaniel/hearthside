import {
  createDefaultProfileSettings,
  type AudioService,
  type GameStorageService,
  type Profile,
  type ShellServices,
} from '@hearthside/game-core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { formatPassDirection, sortHeartsHandCodes } from '../types';
import { HandSummaryModal } from './HandSummaryModal';
import { HeartsGame } from './HeartsGame';
import { MatchEndModal } from './MatchEndModal';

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

describe('Hearts helpers', () => {
  it('sorts hands by suit (clubs, diamonds, spades, hearts) then rank', () => {
    expect(sortHeartsHandCodes(['2H', 'AS', '3D', '2C', 'KS', 'AH'])).toEqual([
      '2C',
      '3D',
      'KS',
      'AS',
      '2H',
      'AH',
    ]);
  });

  it('formats pass directions cleanly', () => {
    expect(formatPassDirection('left')).toBe('Pass 3 Left');
    expect(formatPassDirection('right')).toBe('Pass 3 Right');
    expect(formatPassDirection('across')).toBe('Pass 3 Across');
    expect(formatPassDirection('hold')).toBe('No Pass (Hold)');
  });
});

describe('HeartsGame & modals', () => {
  it('shows Host / Join Table for signed-in users and hides it for guests', () => {
    const { rerender } = render(<HeartsGame services={makeServices(false)} />);
    expect(screen.getByRole('button', { name: 'Host / Join Table' })).toBeInTheDocument();

    rerender(<HeartsGame services={makeServices(true)} />);
    expect(screen.queryByRole('button', { name: 'Host / Join Table' })).not.toBeInTheDocument();
  });

  it('renders Shot the Moon callout in HandSummaryModal', () => {
    render(
      <HandSummaryModal
        open={true}
        handNumber={2}
        targetScore={100}
        moonShooterSeat={0}
        viewerSeat={0}
        seats={[
          {
            index: 0,
            kind: 'human',
            displayName: 'Alex',
            connected: true,
            expression: 'celebrating',
            handCount: 0,
            handPoints: 26,
            totalScore: 10,
            hasSubmittedPass: false,
          },
          {
            index: 1,
            kind: 'cpu',
            characterId: 'zorp',
            displayName: 'Zorp',
            difficulty: 'medium',
            connected: true,
            expression: 'idle',
            handCount: 0,
            handPoints: 0,
            totalScore: 36,
            hasSubmittedPass: false,
          },
        ]}
        onNextHand={vi.fn()}
      />,
    );
    expect(screen.getByText(/You Shot the Moon!/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next Hand' })).toBeInTheDocument();
  });

  it('renders tie winners in MatchEndModal', () => {
    render(
      <MatchEndModal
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
            handPoints: 2,
            totalScore: 24,
            hasSubmittedPass: false,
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
            handPoints: 3,
            totalScore: 24,
            hasSubmittedPass: false,
          },
        ]}
        onPlayAgain={vi.fn()}
        onBackToPlay={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Tie Game: You & Pip!' })).toBeInTheDocument();
    expect(screen.getAllByText(/Tied for 1st · 24 pts/)).toHaveLength(2);
    expect(screen.queryByText(/Winner ·/)).not.toBeInTheDocument();
  });

  it('does not double-subtract J♦ on non-moon HandSummaryModal', () => {
    render(
      <HandSummaryModal
        open={true}
        handNumber={1}
        targetScore={100}
        moonShooterSeat={-1}
        jackOfDiamonds={true}
        jackWinnerSeat={0}
        viewerSeat={0}
        seats={[
          {
            index: 0,
            kind: 'human',
            displayName: 'Alex',
            connected: true,
            expression: 'idle',
            handCount: 0,
            handPoints: -7,
            totalScore: -7,
            hasSubmittedPass: false,
          },
        ]}
        onNextHand={vi.fn()}
      />,
    );
    expect(screen.getByText('-7 · -7 pts')).toBeInTheDocument();
    expect(screen.getByText(/J♦ \(-10 pts\): You/)).toBeInTheDocument();
  });
});
