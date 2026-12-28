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
});
