import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Avatar, getAvatarInitials } from './Avatar';

describe('Avatar', () => {
  it('computes initials cleanly', () => {
    expect(getAvatarInitials('Alex Mercer')).toBe('AM');
    expect(getAvatarInitials('Fox')).toBe('FO');
    expect(getAvatarInitials('')).toBe('?');
  });

  it('renders image and falls back to initials on error', () => {
    const { container } = render(
      <Avatar src="/api/v1/users/u1/avatar" name="Sam Carter" accentColor="teal" size="md" />,
    );
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe('/api/v1/users/u1/avatar');

    fireEvent.error(img!);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('SC')).toBeInTheDocument();
  });
});
