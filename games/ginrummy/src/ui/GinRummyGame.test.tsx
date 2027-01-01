import {
  createDefaultProfileSettings,
  type AudioService,
  type GameStorageService,
  type Profile,
  type ShellServices,
} from '@hearthside/game-core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { formatOutcomeLabel, sortGinRummyHand } from '../types';
import { GinRummyGame } from './GinRummyGame';
import { HandSummaryModal } from './HandSummaryModal';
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
    createdAt: '2026-12-23T00:00:00.000Z',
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

describe('Gin Rummy helpers', () => {
  it('groups melds before deadwood in melds sort mode', () => {
    const res = sortGinRummyHand(
      ['KC', '2H', '7D', '7S', '7C'],
      { melds: [['7C', '7D', '7S']], deadwood: ['KC', '2H'], deadwoodPoints: 12 },
      'melds',
    );
    expect(res.codes).toEqual(['7C', '7D', '7S', '2H', 'KC']);
    expect(res.meldCardSet.has('7C')).toBe(true);
    expect(res.meldCardSet.has('KC')).toBe(false);
  });

  it('sorts by rank and suit', () => {
    const evalData = { melds: [], deadwood: ['AS', '2C', 'AH'], deadwoodPoints: 4 };
    expect(sortGinRummyHand(['AS', '2C', 'AH'], evalData, 'rank').codes).toEqual([
      '2C',
      'AH',
      'AS',
    ]);
    expect(sortGinRummyHand(['AS', '2C', 'AH'], evalData, 'suit').codes).toEqual([
      '2C',
      'AH',
      'AS',
    ]);
  });

  it('formats outcome labels cleanly', () => {
    expect(formatOutcomeLabel('big_gin')).toBe('Big Gin!');
    expect(formatOutcomeLabel('gin')).toBe('Gin!');
    expect(formatOutcomeLabel('undercut')).toBe('Undercut!');
    expect(formatOutcomeLabel('wall_draw')).toBe('Wall Draw');
    expect(formatOutcomeLabel('knock')).toBe('Knock');
  });
});

describe('GinRummyGame & modals', () => {
  it('shows Host / Join Table for signed-in users and hides it for guests', () => {
    const { rerender } = render(<GinRummyGame services={makeServices(false)} />);
    expect(screen.getByRole('button', { name: 'Host / Join Table' })).toBeInTheDocument();

    rerender(<GinRummyGame services={makeServices(true)} />);
    expect(screen.queryByRole('button', { name: 'Host / Join Table' })).not.toBeInTheDocument();
  });

  it('renders laid-off cards and outcome in HandSummaryModal', () => {
    render(
      <HandSummaryModal
        open={true}
        handNumber={2}
        targetScore={100}
        viewerSeat={0}
        scores={[38, 12]}
        seats={[
          {
            index: 0,
            kind: 'human',
            displayName: 'Alex',
            connected: true,
            expression: 'happy',
            handCount: 10,
            score: 38,
          },
          {
            index: 1,
            kind: 'cpu',
            characterId: 'zorp',
            displayName: 'Zorp',
            difficulty: 'medium',
            connected: true,
            expression: 'shocked',
            handCount: 10,
            score: 12,
          },
        ]}
        result={{
          outcome: 'knock',
          knockerSeat: 0,
          scoringSeat: 0,
          pointsAwarded: 16,
          knockerMelds: [['7C', '7D', '7S']],
          knockerDeadwood: ['2H', '3H'],
          knockerDWPoints: 5,
          defenderMelds: [['10H', 'JH', 'QH']],
          defenderDeadwood: ['KC', 'KD', 'AS'],
          defenderDWPoints: 21,
          laidOff: ['7H'],
        }}
        onNextHand={vi.fn()}
      />,
    );
    expect(screen.getByText(/Hand 2: Knock/i)).toBeInTheDocument();
    expect(screen.getByText(/Laid off: 7H/i)).toBeInTheDocument();
    expect(screen.getByText(/Alex scores \+16 pts/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deal Hand 3' })).toBeInTheDocument();
  });

  it('renders winner in MatchEndModal', () => {
    render(
      <MatchEndModal
        open={true}
        winnerSeat={0}
        scores={[112, 64]}
        viewerSeat={0}
        seats={[
          {
            index: 0,
            kind: 'human',
            displayName: 'Alex',
            connected: true,
            expression: 'celebrating',
            handCount: 10,
            score: 112,
          },
          {
            index: 1,
            kind: 'cpu',
            characterId: 'zorp',
            displayName: 'Zorp',
            difficulty: 'medium',
            connected: true,
            expression: 'shocked',
            handCount: 10,
            score: 64,
          },
        ]}
        onPlayAgain={vi.fn()}
        onBackToPlay={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'You Won!' })).toBeInTheDocument();
  });

  it('renders wall_draw HandSummaryModal without throwing', () => {
    render(
      <HandSummaryModal
        open={true}
        handNumber={3}
        targetScore={100}
        viewerSeat={0}
        scores={[25, 40]}
        seats={[
          {
            index: 0,
            kind: 'human',
            displayName: 'Alex',
            connected: true,
            expression: 'idle',
            handCount: 10,
            score: 25,
          },
          {
            index: 1,
            kind: 'cpu',
            characterId: 'zorp',
            displayName: 'Zorp',
            difficulty: 'medium',
            connected: true,
            expression: 'idle',
            handCount: 10,
            score: 40,
          },
        ]}
        result={{
          outcome: 'wall_draw',
          knockerSeat: -1,
          scoringSeat: -1,
          pointsAwarded: 0,
          knockerMelds: [],
          knockerDeadwood: [],
          knockerDWPoints: 0,
          defenderMelds: [],
          defenderDeadwood: [],
          defenderDWPoints: 0,
        }}
        onNextHand={vi.fn()}
      />,
    );
    expect(screen.getByText(/Hand 3: Wall Draw/i)).toBeInTheDocument();
    expect(screen.queryByText(/\(Knocker\)/)).not.toBeInTheDocument();
  });
});
