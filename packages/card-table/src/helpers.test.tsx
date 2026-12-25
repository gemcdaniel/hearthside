import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HowToPlayDrawer } from './HowToPlayDrawer';
import { LastTrickPopover } from './LastTrickPopover';
import { PlayerHand } from './PlayerHand';

describe('HowToPlayDrawer', () => {
  it('renders rules and active house rules chips and closes on button click', () => {
    const onClose = vi.fn();
    render(
      <HowToPlayDrawer
        open
        content={{
          title: 'Hearts',
          summary: 'Avoid Hearts and the Queen of Spades.',
          activeHouseRules: ['Jack of Diamonds (-10)', 'Shoot the Moon: -26 Self'],
          sections: [
            {
              heading: 'Scoring',
              bullets: ['Heart = 1 pt', 'Queen of Spades = 13 pts'],
            },
          ],
        }}
        onClose={onClose}
      />,
    );

    expect(screen.getByRole('dialog', { name: 'How to Play: Hearts' })).toBeInTheDocument();
    expect(screen.getByText('Jack of Diamonds (-10)')).toBeInTheDocument();
    expect(screen.getByText('Shoot the Moon: -26 Self')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close How to Play' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('LastTrickPopover', () => {
  it('toggles popover showing previous trick cards and winner', () => {
    render(
      <LastTrickPopover
        lastTrick={{
          winnerLabel: 'You',
          points: 2,
          entries: [
            { seatIndex: 0, seatLabel: 'You', card: { rank: 14, suit: 'H' }, isWinner: true },
            { seatIndex: 1, seatLabel: 'Zorp', card: { rank: 9, suit: 'H' }, isWinner: false },
          ],
        }}
      />,
    );

    const toggle = screen.getByRole('button', { name: 'Last trick' });
    fireEvent.click(toggle);
    expect(screen.getByRole('dialog', { name: 'Last trick' })).toBeInTheDocument();
    expect(screen.getByText('Won by You')).toBeInTheDocument();
    expect(screen.getByText('+2 pts')).toBeInTheDocument();
    expect(screen.getByText('You ★')).toBeInTheDocument();
  });
});

describe('PlayerHand tap-to-confirm', () => {
  it('requires two taps or confirm button when tapToConfirmMode is on', () => {
    const onCardActivate = vi.fn();
    render(
      <PlayerHand
        cards={[
          { rank: 7, suit: 'C' },
          { rank: 10, suit: 'D' },
        ]}
        tapToConfirmMode="on"
        onCardActivate={onCardActivate}
      />,
    );

    const firstCard = screen.getByRole('button', { name: /Seven of Clubs/i });
    fireEvent.click(firstCard);
    expect(onCardActivate).not.toHaveBeenCalled();

    const confirmBtn = screen.getByRole('button', { name: /Play Seven of Clubs/i });
    expect(confirmBtn).toBeInTheDocument();

    fireEvent.click(confirmBtn);
    expect(onCardActivate).toHaveBeenCalledTimes(1);
    expect(onCardActivate).toHaveBeenCalledWith({ rank: 7, suit: 'C' }, 0);
  });
});
