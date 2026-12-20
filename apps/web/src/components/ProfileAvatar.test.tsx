import { CHARACTER_AVATAR_IDS, LEGACY_AVATAR_IDS } from '@hearthside/game-core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ProfileAvatar } from './ProfileAvatar';

describe('ProfileAvatar', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders bundled WebP character portraits for all 10 character avatar IDs', () => {
    for (const avatarId of CHARACTER_AVATAR_IDS) {
      const { container, unmount } = render(
        <ProfileAvatar avatarId={avatarId} accentColor="terracotta" size="md" />,
      );
      const wrapper = container.querySelector('.hs-avatar');
      expect(wrapper).toHaveAttribute('data-kind', 'portrait');
      expect(wrapper).toHaveAttribute('data-accent', 'terracotta');
      expect(wrapper).toHaveAttribute('data-size', 'md');

      const img = container.querySelector('img.hs-avatar-img');
      expect(img).toBeInTheDocument();
      expect(img?.getAttribute('src')).toBeTruthy();
      expect(img).toHaveAttribute('alt', '');
      unmount();
    }
  });

  it('retains vector SVG fallback for legacy avatar IDs', () => {
    for (const avatarId of LEGACY_AVATAR_IDS) {
      const { container, unmount } = render(
        <ProfileAvatar avatarId={avatarId} accentColor="cobalt" size="lg" />,
      );
      const wrapper = container.querySelector('.hs-avatar');
      expect(wrapper).toHaveAttribute('data-kind', 'glyph');
      expect(wrapper).toHaveAttribute('data-size', 'lg');
      expect(container.querySelector('svg.hs-avatar-svg')).toBeInTheDocument();
      expect(container.querySelector('img')).not.toBeInTheDocument();
      unmount();
    }
  });

  it('renders Google profile picture when avatarSource is google and falls back to initials on error', () => {
    const { container } = render(
      <ProfileAvatar
        avatarId="fox"
        accentColor="cobalt"
        avatarSource="google"
        avatarUrl="/api/v1/users/u1/avatar"
        name="Jordan Lee"
        size="md"
      />,
    );

    const img = container.querySelector('img.hs-avatar-img');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', '/api/v1/users/u1/avatar');

    fireEvent.error(img!);
    expect(container.querySelector('img.hs-avatar-img')).not.toBeInTheDocument();
    expect(screen.getByText('JL')).toBeInTheDocument();
  });
});
