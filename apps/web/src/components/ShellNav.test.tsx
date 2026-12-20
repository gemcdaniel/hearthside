import type { Profile } from '@hearthside/game-core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ShellNav } from './ShellNav';

const SAMPLE_PROFILE: Profile = {
  id: 'p-1',
  name: 'Alex',
  avatarId: 'fox',
  accentColor: 'terracotta',
  createdAt: '2026-11-27T00:00:00.000Z',
};

describe('ShellNav', () => {
  it('renders Play, Leaderboards, and Settings tabs for signed-in users', () => {
    const onSelect = vi.fn();
    render(
      <ShellNav
        activeDestination="play"
        activeProfile={SAMPLE_PROFILE}
        dailyStreak={3}
        conflictCount={1}
        onSelectDestination={onSelect}
      />,
    );

    expect(screen.getByRole('button', { name: 'Play' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Leaderboards' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Family' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Settings/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Leaderboards' }));
    expect(onSelect).toHaveBeenCalledWith('leaderboards');
  });

  it('hides Leaderboards tab in guest mode', () => {
    render(
      <ShellNav
        activeDestination="play"
        activeProfile={{ ...SAMPLE_PROFILE, isGuest: true }}
        isGuest
        onSelectDestination={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leaderboards' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Settings/ })).toBeInTheDocument();
  });
});
