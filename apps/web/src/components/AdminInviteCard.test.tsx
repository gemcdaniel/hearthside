import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InvitedEmailRecord } from '../api/types';
import { AdminInviteCard } from './AdminInviteCard';

describe('AdminInviteCard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders Open Sign-In status, validates email, adds invite, handles duplicates, and confirms removal', async () => {
    let invites: InvitedEmailRecord[] = [
      {
        id: 1,
        email: 'joined@example.com',
        note: 'Kitchen tablet',
        invitedBy: 'boss@example.com',
        createdAt: '2026-12-30T10:00:00Z',
        usedAt: '2026-12-30T12:00:00Z',
      },
    ];

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      if (url === '/api/admin/invites' && method === 'GET') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              inviteOnly: false,
              adminEmails: ['boss@example.com'],
              invites,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url === '/api/admin/invites' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { email: string; note?: string };
        if (body.email === 'joined@example.com') {
          return Promise.resolve(
            new Response(
              JSON.stringify({ error: { code: 'conflict', message: 'already invited' } }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        const created = {
          id: 2,
          email: body.email,
          note: body.note ?? '',
          invitedBy: 'boss@example.com',
          createdAt: '2026-12-31T10:00:00Z',
          usedAt: null,
        };
        invites = [created, ...invites];
        return Promise.resolve(
          new Response(JSON.stringify(created), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url === '/api/admin/invites/2' && method === 'DELETE') {
        invites = invites.filter((i) => i.id !== 2);
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, revokedSessions: 1 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<AdminInviteCard />);

    expect(await screen.findByText('Open Sign-In')).toBeInTheDocument();
    expect(screen.getByText(/pre-stage invited emails/i)).toBeInTheDocument();
    expect(screen.getByText('boss@example.com')).toBeInTheDocument();
    expect(screen.getByText('Joined')).toBeInTheDocument();

    // Invalid email validation
    fireEvent.change(screen.getByLabelText('Google Email'), { target: { value: 'not-an-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Invite' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();

    // Duplicate email error
    fireEvent.change(screen.getByLabelText('Google Email'), {
      target: { value: 'joined@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add Invite' }));
    expect(
      await screen.findByText('That email is already on the invite list.'),
    ).toBeInTheDocument();

    // Add valid invite
    fireEvent.change(screen.getByLabelText('Google Email'), {
      target: { value: 'Kid@Example.com' },
    });
    fireEvent.change(screen.getByLabelText('Note (optional)'), {
      target: { value: 'Living room' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add Invite' }));
    expect(await screen.findByText('kid@example.com')).toBeInTheDocument();
    expect(screen.getByText('Pending')).toBeInTheDocument();

    // Inline remove confirmation
    const inviteList = screen.getByRole('list', { name: 'Invited emails' });
    const kidRow = within(inviteList).getByText('kid@example.com').closest('li');
    expect(kidRow).not.toBeNull();
    fireEvent.click(within(kidRow!).getByRole('button', { name: 'Remove' }));
    expect(within(kidRow!).getByText(/Saved game history will be kept/i)).toBeInTheDocument();
    fireEvent.click(within(kidRow!).getByRole('button', { name: 'Confirm Remove' }));

    await waitFor(() => {
      expect(within(inviteList).queryByText('kid@example.com')).not.toBeInTheDocument();
    });
  });

  it('shows Invite-Only Active pill when inviteOnly is true', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            inviteOnly: true,
            adminEmails: ['admin@example.com'],
            invites: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    render(<AdminInviteCard />);
    expect(await screen.findByText('Invite-Only Active')).toBeInTheDocument();
    expect(screen.getByText('No invited emails added yet.')).toBeInTheDocument();
  });
});
