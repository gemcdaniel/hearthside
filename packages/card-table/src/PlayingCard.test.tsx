import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CardBack, PlayingCard } from './PlayingCard';
import { formatCardCode, formatCardLabel, parseCardCode } from './types';

describe('PlayingCard', () => {
  it('parses and formats card codes cleanly', () => {
    const qs = parseCardCode('qs');
    expect(qs).toEqual({ rank: 12, suit: 'S' });
    expect(formatCardCode(qs!)).toBe('QS');
    expect(formatCardLabel(qs!)).toBe('Queen of Spades');
    expect(parseCardCode('10h')).toEqual({ rank: 10, suit: 'H' });
    expect(parseCardCode('ZZ')).toBeNull();
  });

  it('renders rank, suit, and accessible label for face-up card', () => {
    render(<PlayingCard card={{ rank: 12, suit: 'S' }} playable />);
    const cardEl = screen.getByRole('img', { name: 'Queen of Spades, playable' });
    expect(cardEl).toHaveAttribute('data-card', 'QS');
    expect(cardEl).toHaveAttribute('data-playable', 'true');
  });

  it('renders CardBack when faceDown', () => {
    const { container } = render(<PlayingCard card={{ rank: 14, suit: 'H' }} faceDown />);
    expect(screen.getByRole('img', { name: 'Face-down card' })).toBeInTheDocument();
    expect(container.querySelector('.hs-ct-card-back-svg')).toBeInTheDocument();
  });

  it('supports interactive playable, selected, and disabled button states', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <PlayingCard card={{ rank: 14, suit: 'H' }} playable selected onClick={onClick} />,
    );
    const btn = screen.getByRole('button', { name: 'Ace of Hearts, selected, playable' });
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(btn).toHaveAttribute('data-selected', 'true');
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(<PlayingCard card={{ rank: 14, suit: 'H' }} disabled onClick={onClick} />);
    const disabledBtn = screen.getByRole('button', { name: 'Ace of Hearts, disabled' });
    expect(disabledBtn).toBeDisabled();
  });

  it('renders standalone CardBack with optional label', () => {
    render(<CardBack size="sm" label="Draw pile" />);
    expect(screen.getByRole('img', { name: 'Draw pile' })).toHaveClass('hs-ct-card-sm');
  });

  it.each(['botanical', 'geometric_quilt', 'midnight_star', 'holiday_seasonal'] as const)(
    'renders CardBack SVG pattern %s',
    (pattern) => {
      const { container } = render(<CardBack pattern={pattern} label={`${pattern} back`} />);
      expect(screen.getByRole('img', { name: `${pattern} back` })).toHaveAttribute(
        'data-card-back',
        pattern,
      );
      expect(container.querySelector(`[data-back-pattern="${pattern}"]`)).toBeInTheDocument();
    },
  );

  it.each(['classic', 'crisp'] as const)('applies card face style %s', (faceStyle) => {
    render(<PlayingCard card={{ rank: 14, suit: 'S' }} faceStyle={faceStyle} />);
    expect(screen.getByRole('img', { name: 'Ace of Spades' })).toHaveAttribute(
      'data-card-face',
      faceStyle,
    );
  });
});
