import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CardTableShell } from './CardTableShell';
import { PlayerHand } from './PlayerHand';
import type { SeatDisplayInfo } from './types';

function makeOpponents(count: number): SeatDisplayInfo[] {
  const roster = [
    { id: 'zorp' as const, name: 'Zorp' },
    { id: 'pip' as const, name: 'Pip' },
    { id: 'aurelia' as const, name: 'Aurelia' },
  ];
  return roster.slice(0, count).map((entry, idx) => ({
    seatIndex: idx + 1,
    kind: 'cpu' as const,
    characterId: entry.id,
    displayName: entry.name,
    cardCount: 5,
    difficulty: 'medium' as const,
  }));
}

describe('CardTableShell', () => {
  it.each([
    [1, ['north']],
    [2, ['west', 'east']],
    [3, ['west', 'north', 'east']],
  ])('renders %i opponent seat(s) at compass positions with face-down fans', (count, expected) => {
    const { container } = render(
      <CardTableShell
        opponents={makeOpponents(count)}
        cardBack="midnight_star"
        centerContent={<div>Center felt</div>}
        hand={<div>Hand slot</div>}
      />,
    );
    expect(container.querySelector('.hs-ct-shell')).toHaveAttribute(
      'data-opponent-count',
      String(count),
    );
    for (const pos of expected) {
      const slot = container.querySelector(`[data-compass-seat="${pos}"]`);
      expect(slot).toBeInTheDocument();
      const fan = slot?.querySelector('.hs-ct-opp-fan');
      expect(fan).toHaveAttribute('data-hand-count', '5');
      expect(fan).toHaveAttribute('data-orientation', pos);
      expect(slot?.querySelector('[data-card-back="midnight_star"]')).toBeInTheDocument();
    }
    expect(container.querySelector('[data-compass-seat="south"]')).toBeInTheDocument();
    expect(screen.getByText('Center felt')).toBeInTheDocument();
    expect(screen.getByText('Hand slot')).toBeInTheDocument();
  });

  it('supports keyboard navigation and activation in PlayerHand', () => {
    const onActivate = vi.fn();
    render(
      <PlayerHand
        cards={[
          { rank: 2, suit: 'C' },
          { rank: 8, suit: 'H' },
          { rank: 14, suit: 'S' },
        ]}
        onCardActivate={onActivate}
      />,
    );

    const twoClubs = screen.getByRole('button', { name: 'Two of Clubs, playable' });
    const eightHearts = screen.getByRole('button', { name: 'Eight of Hearts, playable' });
    const aceSpades = screen.getByRole('button', { name: 'Ace of Spades, playable' });

    twoClubs.focus();
    fireEvent.keyDown(twoClubs, { key: 'ArrowRight' });
    expect(eightHearts).toHaveFocus();

    fireEvent.keyDown(eightHearts, { key: 'End' });
    expect(aceSpades).toHaveFocus();

    fireEvent.keyDown(aceSpades, { key: 'ArrowLeft' });
    expect(eightHearts).toHaveFocus();

    fireEvent.keyDown(eightHearts, { key: 'Enter' });
    expect(onActivate).toHaveBeenCalledWith({ rank: 8, suit: 'H' }, 1);
  });

  it('toggles SFX, Music, Voices, and Captions from the quick-audio header popover and marks speaking seat', () => {
    const onToggleSfx = vi.fn();
    const onToggleMusic = vi.fn();
    const onToggleVoice = vi.fn();
    const onToggleCaptions = vi.fn();
    const { container } = render(
      <CardTableShell
        opponents={makeOpponents(1)}
        speakingSeatIndex={1}
        audioControls={{
          sfxEnabled: true,
          musicEnabled: false,
          voiceEnabled: true,
          captionsEnabled: true,
          onToggleSfx,
          onToggleMusic,
          onToggleVoice,
          onToggleCaptions,
        }}
        centerContent={<div>Felt</div>}
      />,
    );

    expect(container.querySelector('[data-speaking="true"]')).toBeInTheDocument();

    const audioBtn = screen.getByRole('button', { name: 'Audio settings' });
    fireEvent.click(audioBtn);
    expect(screen.getByRole('menu', { name: 'Quick audio controls' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'SFX: On' }));
    expect(onToggleSfx).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Music: Off' }));
    expect(onToggleMusic).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Voices: On' }));
    expect(onToggleVoice).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Captions: On' }));
    expect(onToggleCaptions).toHaveBeenCalledTimes(1);
  });
});
