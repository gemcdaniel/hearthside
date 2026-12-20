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
  it.each([1, 2, 3])('renders %i opponent seat(s) cleanly', (count) => {
    const { container } = render(
      <CardTableShell
        opponents={makeOpponents(count)}
        centerContent={<div>Center felt</div>}
        hand={<div>Hand slot</div>}
      />,
    );
    expect(container.querySelector('.hs-ct-shell')).toHaveAttribute(
      'data-opponent-count',
      String(count),
    );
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
});
