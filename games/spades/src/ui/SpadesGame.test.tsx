import {
  createDefaultProfileSettings,
  type AudioService,
  type GameStorageService,
  type Profile,
  type ShellServices,
} from '@hearthside/game-core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { formatBidLabel, sortSpadesHandCodes } from '../types';
import { HandSummaryModal } from './HandSummaryModal';
import { MatchEndModal } from './MatchEndModal';
import { SpadesGame } from './SpadesGame';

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

describe('Spades helpers', () => {
  it('sorts hands by suit (clubs, diamonds, hearts, spades) then rank', () => {
    expect(sortSpadesHandCodes(['2S', 'AH', '3D', '2C', 'AS'])).toEqual([
      '2C',
      '3D',
      'AH',
      '2S',
      'AS',
    ]);
  });

  it('formats bid labels cleanly', () => {
    expect(formatBidLabel(-1)).toBe('—');
    expect(formatBidLabel(0)).toBe('Nil');
    expect(formatBidLabel(4)).toBe('4');
  });
});

describe('SpadesGame & modals', () => {
  it('shows Host / Join Table for signed-in users and hides it for guests', () => {
    const { rerender } = render(<SpadesGame services={makeServices(false)} />);
    expect(screen.getByRole('button', { name: 'Host / Join Table' })).toBeInTheDocument();

    rerender(<SpadesGame services={makeServices(true)} />);
    expect(screen.queryByRole('button', { name: 'Host / Join Table' })).not.toBeInTheDocument();
  });

  it('renders Nil, Set, and Sandbag Penalty details in HandSummaryModal', () => {
    render(
      <HandSummaryModal
        open={true}
        handNumber={3}
        targetScore={500}
        viewerTeam={0}
        teamScores={[140, -60]}
        teamBags={[1, 2]}
        breakdown={[
          {
            team: 0,
            contractBid: 4,
            contractTricks: 5,
            contractPoints: 41,
            nilBonus: 100,
            bagsGained: 1,
            bagPenalty: -100,
            totalDelta: 41,
            set: false,
          },
          {
            team: 1,
            contractBid: 6,
            contractTricks: 4,
            contractPoints: -60,
            nilBonus: 0,
            bagsGained: 0,
            bagPenalty: 0,
            totalDelta: -60,
            set: true,
          },
        ]}
        onNextHand={vi.fn()}
      />,
    );
    expect(screen.getByText(/Nil Made \(\+100\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Sandbag Penalty \(-100\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Set \(4\/6, -60\)/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next Hand' })).toBeInTheDocument();
  });

  it('renders winning team in MatchEndModal', () => {
    render(
      <MatchEndModal
        open={true}
        winnerTeam={0}
        teamScores={[510, 320]}
        teamBags={[2, 4]}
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
            bid: 3,
            tricksWon: 3,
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
            bid: 4,
            tricksWon: 3,
          },
        ]}
        onPlayAgain={vi.fn()}
        onBackToPlay={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Your Team Won!' })).toBeInTheDocument();
  });

  it('renders Double Nil (Split) and avoids winner styling on negative totalDelta', () => {
    const { container } = render(
      <HandSummaryModal
        open={true}
        handNumber={2}
        targetScore={500}
        viewerTeam={0}
        teamScores={[0, -100]}
        teamBags={[0, 1]}
        breakdown={[
          {
            team: 0,
            contractBid: 0,
            contractTricks: 0,
            contractPoints: 0,
            nilBonus: 0,
            bagsGained: 0,
            bagPenalty: 0,
            totalDelta: 0,
            set: false,
          },
          {
            team: 1,
            contractBid: 0,
            contractTricks: 0,
            contractPoints: 0,
            nilBonus: -100,
            bagsGained: 1,
            bagPenalty: 0,
            totalDelta: -100,
            set: false,
          },
        ]}
        onNextHand={vi.fn()}
      />,
    );
    expect(screen.getByText(/Double Nil \(Split\)/i)).toBeInTheDocument();
    expect(container.querySelectorAll('.hs-sp-score-winner')).toHaveLength(0);
  });
});
