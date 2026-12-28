import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FannedDiscardPile } from './FannedDiscardPile';
import type { Card } from './types';

const SAMPLE_DISCARD: readonly Card[] = [
  { rank: 7, suit: 'S' },
  { rank: 9, suit: 'C' },
  { rank: 14, suit: 'H', joker: 'red' },
];

describe('FannedDiscardPile', () => {
  it('highlights buried card and cards above it on hover and calls onPickupFromIndex', () => {
    const onPickup = vi.fn();
    render(<FannedDiscardPile cards={SAMPLE_DISCARD} canPickup onPickupFromIndex={onPickup} />);

    const buriedBtn = screen.getByRole('button', {
      name: /Pick up Seven of Spades and 2 cards above it/i,
    });
    fireEvent.mouseEnter(buriedBtn);
    expect(screen.getByText(/Take 3 cards/i)).toBeInTheDocument();

    fireEvent.click(buriedBtn);
    expect(onPickup).toHaveBeenCalledWith(0);
  });

  it('disables pickup buttons when canPickup is false', () => {
    render(<FannedDiscardPile cards={SAMPLE_DISCARD} canPickup={false} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(3);
    for (const btn of buttons) {
      expect(btn).toBeDisabled();
    }
  });

  it('does not crash when discard pile shrinks while a card is hovered', () => {
    const { rerender } = render(<FannedDiscardPile cards={SAMPLE_DISCARD} canPickup />);
    const buttons = screen.getAllByRole('button');
    fireEvent.mouseEnter(buttons[2]!);
    expect(() =>
      rerender(<FannedDiscardPile cards={[SAMPLE_DISCARD[0]!]} canPickup />),
    ).not.toThrow();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
