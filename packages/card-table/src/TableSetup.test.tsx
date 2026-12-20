import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TableSetup } from './TableSetup';

describe('TableSetup', () => {
  it('configures opponent count, difficulty, and CPU characters', () => {
    const onStart = vi.fn();
    render(
      <TableSetup
        title="New Card Match"
        minOpponents={1}
        maxOpponents={3}
        defaultOpponentCount={2}
        defaultDifficulty="easy"
        onStart={onStart}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '3 CPU (4P)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hard' }));

    // Pick Zorp for Seat 1
    fireEvent.click(screen.getByRole('button', { name: /Zorp/i }));
    // Switch to Seat 2 and pick Pip
    fireEvent.click(screen.getByRole('tab', { name: /Seat 2/i }));
    fireEvent.click(screen.getByRole('button', { name: /Pip/i }));

    fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));
    expect(onStart).toHaveBeenCalledWith({
      opponentCount: 3,
      difficulty: 'hard',
      opponents: ['zorp', 'pip', 'random'],
    });
  });

  it('resets seats to random via Randomize All', () => {
    const onStart = vi.fn();
    render(
      <TableSetup
        title="Crazy Eights"
        minOpponents={1}
        maxOpponents={2}
        defaultOpponentCount={2}
        onStart={onStart}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Barnaby/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Randomize All' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start Game' }));

    expect(onStart).toHaveBeenCalledWith({
      opponentCount: 2,
      difficulty: 'medium',
      opponents: ['random', 'random'],
    });
  });
});
