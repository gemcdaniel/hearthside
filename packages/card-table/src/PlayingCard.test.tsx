import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CardBack, JokerCard, PlayingCard } from './PlayingCard';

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

  it('renders Woodland Cozy courts, Raccoon Jester, and woodland_quilt card back', () => {
    const courts = [
      { rank: 11 as const, suit: 'S' as const, character: 'fox-squire' },
      { rank: 12 as const, suit: 'H' as const, character: 'owl-queen' },
      { rank: 13 as const, suit: 'C' as const, character: 'bear-monarch' },
    ];

    for (const court of courts) {
      const { container, unmount } = render(
        <PlayingCard card={{ suit: court.suit, rank: court.rank }} faceStyle="woodland_cozy" />,
      );
      const cardEl = container.querySelector('[data-card-face="woodland_cozy"]');
      expect(cardEl).not.toBeNull();
      const svg = container.querySelector('.hs-ct-court-svg');
      expect(svg).toHaveAttribute('data-court-character', court.character);
      unmount();
    }

    const { container: aceContainer, unmount: unmountAce } = render(
      <PlayingCard card={{ suit: 'S', rank: 14 }} faceStyle="woodland_cozy" />,
    );
    expect(aceContainer.querySelector('[data-card-face="woodland_cozy"]')).not.toBeNull();
    expect(aceContainer.querySelector('.hs-ct-card-suit-lg')).not.toBeNull();
    unmountAce();

    const { container: jokerContainer, unmount: unmountJoker } = render(
      <JokerCard color="black" faceStyle="woodland_cozy" />,
    );
    expect(jokerContainer.querySelector('[data-card-face="woodland_cozy"]')).not.toBeNull();
    expect(jokerContainer.querySelector('.hs-ct-joker-svg')).toHaveAttribute(
      'data-court-character',
      'raccoon-jester',
    );
    unmountJoker();

    const { container: backContainer } = render(
      <CardBack pattern="woodland_quilt" deckId="woodland_cozy" />,
    );
    expect(backContainer.querySelector('[data-back-pattern="woodland_quilt"]')).not.toBeNull();
  });

  it('renders Retro Arcade crispEdges pixel courts, jester, monospace corner font, and arcade_cabinet back', () => {
    const courts = [
      { rank: 11 as const, suit: 'S' as const, character: 'pixel-knight' },
      { rank: 12 as const, suit: 'H' as const, character: 'pixel-queen' },
      { rank: 13 as const, suit: 'C' as const, character: 'pixel-king' },
    ];

    for (const court of courts) {
      const { container, unmount } = render(
        <PlayingCard card={{ suit: court.suit, rank: court.rank }} faceStyle="retro_arcade" />,
      );
      const cardEl = container.querySelector('[data-card-face="retro_arcade"]') as HTMLElement;
      expect(cardEl).not.toBeNull();
      expect(cardEl.style.getPropertyValue('--hs-ct-corner-font')).toBe('var(--hs-font-mono)');
      const svg = container.querySelector('.hs-ct-court-svg');
      expect(svg).toHaveAttribute('data-court-character', court.character);
      expect(svg).toHaveAttribute('shape-rendering', 'crispEdges');
      unmount();
    }

    const { container: aceContainer, unmount: unmountAce } = render(
      <PlayingCard card={{ suit: 'S', rank: 14 }} faceStyle="retro_arcade" />,
    );
    expect(aceContainer.querySelector('.hs-ct-card-suit-lg')).toHaveAttribute(
      'shape-rendering',
      'crispEdges',
    );
    unmountAce();

    const { container: jokerContainer, unmount: unmountJoker } = render(
      <JokerCard color="red" faceStyle="retro_arcade" />,
    );
    expect(jokerContainer.querySelector('[data-card-face="retro_arcade"]')).not.toBeNull();
    const jokerSvg = jokerContainer.querySelector('.hs-ct-joker-svg');
    expect(jokerSvg).toHaveAttribute('data-court-character', 'pixel-jester');
    expect(jokerSvg).toHaveAttribute('shape-rendering', 'crispEdges');
    unmountJoker();

    const { container: backContainer } = render(
      <CardBack pattern="arcade_cabinet" deckId="retro_arcade" />,
    );
    const backSvg = backContainer.querySelector('[data-back-pattern="arcade_cabinet"]');
    expect(backSvg).not.toBeNull();
    expect(backSvg).toHaveAttribute('shape-rendering', 'crispEdges');
  });

  it('respects document data-card-back on CardBack when pattern prop is omitted', () => {
    document.documentElement.dataset.cardBack = 'arcade_cabinet';
    try {
      const { container } = render(<CardBack size="sm" />);
      expect(container.querySelector('[data-back-pattern="arcade_cabinet"]')).not.toBeNull();
    } finally {
      delete document.documentElement.dataset.cardBack;
    }
  });

  it('forwards onKeyDown, tabIndex, and buttonRef to interactive Joker cards', () => {
    const onKeyDown = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <PlayingCard
        card={{ rank: 14, suit: 'H', joker: 'red' }}
        onClick={() => {}}
        onKeyDown={onKeyDown}
        tabIndex={0}
        buttonRef={ref}
      />,
    );
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
    expect(ref.current).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(ref.current!, { key: 'ArrowRight' });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });
});
