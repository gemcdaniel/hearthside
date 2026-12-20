import {
  createDefaultProfileSettings,
  type AudioService,
  type GameStorageService,
  type Profile,
  type ShellServices,
} from '@hearthside/game-core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { formatHandOutcome, sortEuchreHandCodes } from '../types';
import { EuchreGame } from './EuchreGame';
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

describe('Euchre helpers', () => {
  it('groups Left Bower with trump ahead of Ace of trump', () => {
    expect(sortEuchreHandCodes(['9D', 'AS', 'JC', 'JS', 'KC'], 'S')).toEqual([
      'JS',
      'JC',
      'AS',
      'KC',
      '9D',
    ]);
  });

  it('formats Lone March and Euchre outcomes cleanly', () => {
    expect(
      formatHandOutcome(
        {
          makerTeam: 0,
          goingAlone: true,
          tricksWon: [5, 0],
          scoringTeam: 0,
          pointsAwarded: 4,
          euchred: false,
          march: true,
        },
        0,
      ),
    ).toBe('Lone March! We +4 pts');

    expect(
      formatHandOutcome(
        {
          makerTeam: 0,
          goingAlone: false,
          tricksWon: [2, 3],
          scoringTeam: 1,
          pointsAwarded: 2,
          euchred: true,
          march: false,
        },
        0,
      ),
    ).toBe('Euchred! Opponents +2 pts');
  });
});

describe('EuchreGame & modals', () => {
  it('shows Host / Join Table for signed-in users and hides it for guests', () => {
    const { rerender } = render(<EuchreGame services={makeServices(false)} />);
    expect(screen.getByRole('button', { name: 'Host / Join Table' })).toBeInTheDocument();

    rerender(<EuchreGame services={makeServices(true)} />);
    expect(screen.queryByRole('button', { name: 'Host / Join Table' })).not.toBeInTheDocument();
  });

  it('renders HandSummaryModal outcome and Next Hand button', () => {
    render(
      <HandSummaryModal
        open={true}
        handNumber={1}
        targetScore={10}
        viewerTeam={0}
        teamScores={[4, 0]}
        lastHandResult={{
          makerTeam: 0,
          goingAlone: true,
          tricksWon: [5, 0],
          scoringTeam: 0,
          pointsAwarded: 4,
          euchred: false,
          march: true,
        }}
        onNextHand={vi.fn()}
      />,
    );
    expect(screen.getByText('Lone March! We +4 pts')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next Hand' })).toBeInTheDocument();
  });

  it('renders winning team in MatchEndModal', () => {
    render(
      <MatchEndModal
        open={true}
        winnerTeam={0}
        teamScores={[10, 6]}
        viewerTeam={0}
        seats={[
          {
            index: 0,
            team: 0,
            kind: 'human',
            displayName: 'Alex',
            connected: true,
            expression: 'celebrating',
            handCount: 0,
            sittingOut: false,
          },
          {
            index: 1,
            team: 1,
            kind: 'cpu',
            characterId: 'zorp',
            displayName: 'Zorp',
            difficulty: 'medium',
            connected: true,
            expression: 'shocked',
            handCount: 0,
            sittingOut: false,
          },
        ]}
        onPlayAgain={vi.fn()}
        onBackToPlay={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Your Team Won!' })).toBeInTheDocument();
  });
});
