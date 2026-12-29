import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BoardTableSetup } from './BoardTableSetup';

describe('BoardTableSetup', () => {
  it('hides online button in guest mode and launches Solo on Start Game', () => {
    const onStartSolo = vi.fn();
    const { rerender } = render(
      <BoardTableSetup
        testId="test-setup"
        title="Checkers"
        defaultDifficulty="easy"
        initialOpponents={['barnaby']}
        isGuest
        onExit={vi.fn()}
        onStartSolo={onStartSolo}
        onOpenOnline={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Host / Join Table' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));
    expect(onStartSolo).toHaveBeenCalledTimes(1);

    rerender(
      <BoardTableSetup
        testId="test-setup"
        title="Checkers"
        defaultDifficulty="easy"
        initialOpponents={['barnaby']}
        isGuest={false}
        onExit={vi.fn()}
        onStartSolo={onStartSolo}
        onOpenOnline={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Host / Join Table' })).toBeInTheDocument();
  });

  it('supports Pass & Play mode with editable names and pawn selection', () => {
    const onStartPassAndPlay = vi.fn();
    render(
      <BoardTableSetup
        testId="wt-setup"
        title="Wonder Trail"
        defaultDifficulty="easy"
        initialOpponents={['pip']}
        minOpponents={1}
        maxOpponents={3}
        defaultOpponentCount={2}
        passAndPlay={{
          minPlayers: 2,
          maxPlayers: 4,
          defaultPlayerCount: 2,
          defaultFirstPlayerName: 'Greg',
          pawnOptions: [
            { id: 'gingerbread', label: 'Gingerbread' },
            { id: 'cupcake', label: 'Cupcake' },
          ],
          onStartPassAndPlay,
        }}
        onExit={vi.fn()}
        onStartSolo={vi.fn()}
        onOpenOnline={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Pass & Play' }));
    const seat2Input = screen.getByLabelText('Seat 2');
    fireEvent.change(seat2Input, { target: { value: 'Sam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gingerbread for Seat 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));

    expect(onStartPassAndPlay).toHaveBeenCalledWith([
      { name: 'Greg', pawnId: 'gingerbread' },
      { name: 'Sam', pawnId: 'gingerbread' },
    ]);
  });

  it('renders savedMatch resume banner and invokes Resume Match / Discard callbacks', () => {
    const onResume = vi.fn();
    const onDiscard = vi.fn();
    render(
      <BoardTableSetup
        testId="resume-setup"
        title="Dominoes"
        defaultDifficulty="easy"
        initialOpponents={['pip']}
        savedMatch={{
          modeLabel: 'Solo vs. CPU',
          progressLabel: 'Round 2 · 15–20',
          onResume,
          onDiscard,
        }}
        onExit={vi.fn()}
        onStartSolo={vi.fn()}
        onOpenOnline={vi.fn()}
      />,
    );

    const banner = screen.getByTestId('setup-resume-banner');
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveTextContent('Solo vs. CPU · Round 2 · 15–20');

    fireEvent.click(screen.getByRole('button', { name: 'Resume Match' }));
    expect(onResume).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });
});
