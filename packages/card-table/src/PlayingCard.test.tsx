import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { JokerCard, PlayingCard } from './PlayingCard';

describe('PlayingCard court & Joker artwork', () => {
  it('renders classic court SVG illustrations for Jack, Queen, and King', () => {
    const courts = [
      { rank: 11 as const, suit: 'H' as const, label: 'Jack of Hearts' },
      { rank: 12 as const, suit: 'S' as const, label: 'Queen of Spades' },
      { rank: 13 as const, suit: 'D' as const, label: 'King of Diamonds' },
    ];

    for (const card of courts) {
      const { container, unmount } = render(
        <PlayingCard card={{ suit: card.suit, rank: card.rank }} />,
      );
      expect(screen.getByRole('img', { name: card.label })).toBeInTheDocument();
      const svg = container.querySelector('.hs-ct-court-svg');
      expect(svg).not.toBeNull();
      expect(svg).toHaveAttribute('data-court-rank', String(card.rank));
      unmount();
    }
  });

  it('renders JokerCard with classic SVG illustration', () => {
    const { container } = render(<JokerCard color="red" />);
    expect(screen.getByRole('img', { name: 'Joker' })).toHaveAttribute('data-card', 'JOKER-RED');
    const svg = container.querySelector('.hs-ct-joker-svg');
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute('data-court-rank', 'joker');
  });
});
