import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminUsersResponse } from '../api/types';
import { AdminSettingsSection } from './AdminSettingsSection';

const listAdminUsersMock = vi.fn();
const preapproveEmailMock = vi.fn();
const deletePreapprovedEmailMock = vi.fn();
const adminUpdateUserMock = vi.fn();

vi.mock('../api/client', () => ({
  listAdminUsers: (...args: unknown[]) => listAdminUsersMock(...args),
  preapproveEmail: (...args: unknown[]) => preapproveEmailMock(...args),
  deletePreapprovedEmail: (...args: unknown[]) => deletePreapprovedEmailMock(...args),
  adminUpdateUser: (...args: unknown[]) => adminUpdateUserMock(...args),
}));

const MOCK_ADMIN_DATA: AdminUsersResponse = {
  users: [
    {
      id: 'u-admin',
      email: 'admin@family.example',
      nickname: 'Admin',
      role: 'admin',
      status: 'approved',
      isChild: false,
      avatarSource: 'preset',
      presetAvatarId: 'fox',
      accent: 'terracotta',
      createdAt: '2026-12-20T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
    },
    {
      id: 'u-pending',
      email: 'kid@family.example',
      nickname: 'Kiddo',
      role: 'member',
      status: 'pending',
      isChild: false,
      avatarSource: 'preset',
      presetAvatarId: 'owl',
      accent: 'teal',
      createdAt: '2026-12-20T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
    },
  ],
  preapproved: [
    {
      email: 'grandma@family.example',
      isChild: false,
      addedBy: 'u-admin',
      createdAt: '2026-12-20T00:00:00Z',
    },
  ],
};

describe('AdminSettingsSection', () => {
  beforeEach(() => {
    listAdminUsersMock.mockReset().mockResolvedValue({ status: 'ok', data: MOCK_ADMIN_DATA });
    preapproveEmailMock.mockReset().mockResolvedValue({
      status: 'ok',
      data: { email: 'uncle@family.example', isChild: false, addedBy: 'u-admin', createdAt: '' },
    });
    deletePreapprovedEmailMock.mockReset().mockResolvedValue({ status: 'ok', data: { ok: true } });
    adminUpdateUserMock.mockReset().mockResolvedValue({
      status: 'ok',
      data: { ...MOCK_ADMIN_DATA.users[1], status: 'approved', isChild: true },
    });
  });

  it('approves pending user with isChild, manages preapproved emails, and disables self-revoke', async () => {
    render(<AdminSettingsSection currentUserId="u-admin" />);

    await screen.findByText('Kiddo');

    // Self-revoke button is disabled for the current admin.
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeDisabled();

    // Toggle Is Child on pending row and approve.
    const pendingList = screen.getByRole('list', { name: 'Pending approvals' });
    const isChildBox = pendingList.querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(isChildBox);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      expect(adminUpdateUserMock).toHaveBeenCalledWith('u-pending', {
        status: 'approved',
        isChild: true,
      });
    });

    // Add pre-approved email.
    fireEvent.change(screen.getByLabelText('Family email address'), {
      target: { value: 'uncle@family.example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => {
      expect(preapproveEmailMock).toHaveBeenCalledWith({
        email: 'uncle@family.example',
        isChild: false,
      });
    });

    // Remove existing pre-approved email.
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      expect(deletePreapprovedEmailMock).toHaveBeenCalledWith('grandma@family.example');
    });
  });
});
