import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BoardTableShell } from './BoardTableShell';

describe('BoardTableShell', () => {
  it('renders opponent portrait, turn pill, board stage, Undo, and New Game controls', () => {
    const onExit = vi.fn();
    const onUndo = vi.fn();
    const onNewGame = vi.fn();
    render(
      <BoardTableShell
        ariaLabel="Test board table"
        title="Connect Four"
        turnLabel="Your turn"
        opponent={{
          seatIndex: 1,
          kind: 'cpu',
          displayName: 'Zorp',
          characterId: 'zorp',
          difficulty: 'medium',
          scoreLabel: 'Gold',
        }}
        canUndo
        onUndo={onUndo}
        onNewGame={onNewGame}
        onExit={onExit}
        howToPlay={{
          title: 'Connect Four',
          summary: 'Drop discs to connect four.',
          sections: [{ heading: 'Goal', bullets: ['Align 4 discs in a row.'] }],
        }}
      >
        <div data-testid="board-child">Board</div>
      </BoardTableShell>,
    );

    expect(screen.getByRole('region', { name: 'Test board table' })).toBeInTheDocument();
    expect(screen.getByText('Zorp')).toBeInTheDocument();
    expect(screen.getByText('Medium')).toBeInTheDocument();
    expect(screen.getByText('Gold')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Zorp/i })).toHaveAttribute('data-character-id', 'zorp');
    expect(document.querySelector('.hs-bt-opponent-bar .hs-ct-seat')).toBeNull();
    expect(screen.getByTestId('board-child')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'New Game' }));
    expect(onNewGame).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});
