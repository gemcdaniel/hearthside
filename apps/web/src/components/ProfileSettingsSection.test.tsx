import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RemoteUser } from '../api/types';
import { ProfileSettingsSection } from './ProfileSettingsSection';

const updateMeMock = vi.fn();

vi.mock('../api/client', () => ({
  updateMe: (...args: unknown[]) => updateMeMock(...args),
}));

const BASE_USER: RemoteUser = {
  id: 'u-1',
  email: 'alex@family.example',
  nickname: 'Alex',
  role: 'member',
  status: 'approved',
  isChild: false,
  avatarSource: 'google',
  presetAvatarId: 'fox',
  avatarUrl: '/api/v1/users/u-1/avatar',
  accent: 'terracotta',
  createdAt: '2026-12-20T00:00:00Z',
  updatedAt: '2026-12-20T00:00:00Z',
};

describe('ProfileSettingsSection', () => {
  beforeEach(() => {
    updateMeMock.mockReset();
  });

  it('switches from Google Photo to Preset Avatar and saves via PATCH /api/v1/me', async () => {
    const updatedUser: RemoteUser = {
      ...BASE_USER,
      avatarSource: 'preset',
      presetAvatarId: 'owl',
      avatarUrl: undefined,
    };
    updateMeMock.mockResolvedValue({ status: 'ok', data: updatedUser });
    const onUserUpdated = vi.fn(async () => {});

    render(
      <ProfileSettingsSection
        user={BASE_USER}
        onUserUpdated={onUserUpdated}
        onSyncNow={vi.fn(async () => {})}
        onSignOut={vi.fn(async () => {})}
      />,
    );

    expect(screen.getByRole('button', { name: 'Google Photo' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Preset Avatar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Avatar owl' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));

    await waitFor(() => {
      expect(updateMeMock).toHaveBeenCalledWith({
        nickname: 'Alex',
        avatarSource: 'preset',
        presetAvatarId: 'owl',
        accent: 'terracotta',
      });
      expect(onUserUpdated).toHaveBeenCalledWith(updatedUser);
    });
  });
});
