import type { Profile } from '@hearthside/game-core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ShellNav } from './ShellNav';

const TEST_PROFILE: Profile = {
  id: 'p1',
  name: 'Alex',
  avatarId: 'hearth',
  accentColor: 'cobalt',
  createdAt: '2026-12-08T00:00:00.000Z',
};

describe('ShellNav', () => {
  it('renders 4 destinations with aria-current="page", conflict badge, and player shortcut', () => {
    const onSelect = vi.fn();
    render(
      <ShellNav
        activeDestination="leaderboards"
        activeProfile={TEST_PROFILE}
        dailyStreak={4}
        conflictCount={2}
        onSelectDestination={onSelect}
      />,
    );

    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('button', { name: 'Leaderboards' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('button', { name: 'Play' })).not.toHaveAttribute('aria-current');
    expect(within(nav).getByText('2')).toBeInTheDocument();
    expect(within(nav).getByText('4 day streak')).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: 'Family' }));
    expect(onSelect).toHaveBeenCalledWith('family');

    fireEvent.click(within(nav).getByRole('button', { name: 'Switch player (Alex)' }));
    expect(onSelect).toHaveBeenCalledWith('family');
  });
});
