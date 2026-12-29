import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PassAndPlayCurtain } from './PassAndPlayCurtain';

describe('PassAndPlayCurtain', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <PassAndPlayCurtain open={false} nextPlayerName="Maya" onReady={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('shows next player prompt and invokes onReady', () => {
    const onReady = vi.fn();
    render(
      <PassAndPlayCurtain open nextPlayerName="Player 2" playerBadge="Turn 4" onReady={onReady} />,
    );
    expect(screen.getByRole('dialog', { name: 'Pass device to Player 2' })).toBeInTheDocument();
    expect(screen.getByText('Turn 4')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Show Turn/i }));
    expect(onReady).toHaveBeenCalledTimes(1);
  });
});
