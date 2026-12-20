import { isAvatarId, isProfileAccentId, type UserStatus } from '@hearthside/game-core';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  adminUpdateUser,
  deletePreapprovedEmail,
  listAdminUsers,
  preapproveEmail,
} from '../api/client';
import type { PreapprovedEmail, RemoteUser } from '../api/types';
import { ProfileAvatar } from './ProfileAvatar';

export interface AdminSettingsSectionProps {
  readonly currentUserId: string;
}

export function AdminSettingsSection({ currentUserId }: AdminSettingsSectionProps) {
  const [users, setUsers] = useState<readonly RemoteUser[]>([]);
  const [preapproved, setPreapproved] = useState<readonly PreapprovedEmail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [newIsChild, setNewIsChild] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingChildFlags, setPendingChildFlags] = useState<Readonly<Record<string, boolean>>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await listAdminUsers();
    if (res.status === 'ok') {
      setUsers(res.data.users);
      setPreapproved(res.data.preapproved);
    } else if (res.status === 'error') {
      setError(res.message);
    } else if (res.status === 'offline' || res.status === 'unavailable') {
      setError('Admin controls require an active connection to the server.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handlePreapproveSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = newEmail.trim().toLowerCase();
    if (!email) {
      return;
    }
    setBusyId('preapprove-add');
    setError(null);
    const res = await preapproveEmail({ email, isChild: newIsChild });
    if (res.status === 'ok') {
      setNewEmail('');
      setNewIsChild(false);
      await loadData();
    } else if (res.status === 'error') {
      setError(res.message);
    }
    setBusyId(null);
  }

  async function handleRemovePreapproved(email: string) {
    setBusyId(`preapprove-del:${email}`);
    setError(null);
    const res = await deletePreapprovedEmail(email);
    if (res.status === 'ok') {
      await loadData();
    } else if (res.status === 'error') {
      setError(res.message);
    }
    setBusyId(null);
  }

  async function handleUpdateUser(
    userId: string,
    patch: { readonly status?: UserStatus; readonly isChild?: boolean },
  ) {
    setBusyId(`user:${userId}`);
    setError(null);
    const res = await adminUpdateUser(userId, patch);
    if (res.status === 'ok') {
      await loadData();
    } else if (res.status === 'error') {
      setError(res.message);
    }
    setBusyId(null);
  }

  const pendingUsers = users.filter((u) => u.status === 'pending');
  const memberUsers = users.filter((u) => u.status !== 'pending');

  return (
    <section className="hs-card hs-settings-card" aria-label="Admin Access Control">
      <div className="hs-settings-card-header">
        <div>
          <h3 className="hs-section-title">Admin</h3>
          <p className="hs-account-meta">
            Approve family members and manage the pre-approved email allowlist.
          </p>
        </div>
        <button
          type="button"
          className="hs-btn hs-btn-secondary"
          disabled={loading}
          onClick={() => void loadData()}
        >
          Refresh
        </button>
      </div>

      {error ? (
        <p className="hs-diag-output" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="hs-account-meta">Loading accounts...</p>
      ) : (
        <div className="hs-admin-sections">
          <div className="hs-admin-group">
            <h4 className="hs-field-label">Pending Approvals ({pendingUsers.length})</h4>
            {pendingUsers.length === 0 ? (
              <p className="hs-account-meta">No pending sign-in requests.</p>
            ) : (
              <ul className="hs-admin-list" aria-label="Pending approvals">
                {pendingUsers.map((user) => {
                  const isChildChecked = pendingChildFlags[user.id] ?? user.isChild;
                  const rowBusy = busyId === `user:${user.id}`;
                  return (
                    <li key={user.id} className="hs-admin-row">
                      <div className="hs-admin-row-identity">
                        <ProfileAvatar
                          avatarId={isAvatarId(user.presetAvatarId) ? user.presetAvatarId : 'fox'}
                          accentColor={isProfileAccentId(user.accent) ? user.accent : 'terracotta'}
                          avatarSource={user.avatarSource}
                          avatarUrl={user.avatarUrl}
                          name={user.nickname}
                          size="sm"
                        />
                        <div>
                          <span className="hs-profile-row-name">{user.nickname}</span>
                          <span className="hs-account-meta">{user.email}</span>
                        </div>
                      </div>
                      <div className="hs-admin-row-actions">
                        <label className="hs-checkbox-label">
                          <input
                            type="checkbox"
                            checked={isChildChecked}
                            onChange={(e) =>
                              setPendingChildFlags((prev) => ({
                                ...prev,
                                [user.id]: e.target.checked,
                              }))
                            }
                          />
                          <span>Is Child</span>
                        </label>
                        <button
                          type="button"
                          className="hs-btn hs-btn-primary"
                          disabled={rowBusy}
                          onClick={() =>
                            void handleUpdateUser(user.id, {
                              status: 'approved',
                              isChild: isChildChecked,
                            })
                          }
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="hs-btn hs-btn-secondary"
                          disabled={rowBusy}
                          onClick={() => void handleUpdateUser(user.id, { status: 'denied' })}
                        >
                          Deny
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="hs-admin-group">
            <h4 className="hs-field-label">Pre-Approved Family Emails</h4>
            <form
              className="hs-admin-preapprove-form"
              onSubmit={(e) => void handlePreapproveSubmit(e)}
            >
              <label className="hs-sr-only" htmlFor="hs-admin-preapprove-email">
                Family email address
              </label>
              <input
                id="hs-admin-preapprove-email"
                type="email"
                className="hs-input"
                placeholder="name@example.com"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
              />
              <label className="hs-checkbox-label">
                <input
                  type="checkbox"
                  checked={newIsChild}
                  onChange={(e) => setNewIsChild(e.target.checked)}
                />
                <span>Child Profile</span>
              </label>
              <button
                type="submit"
                className="hs-btn hs-btn-primary"
                disabled={busyId === 'preapprove-add'}
              >
                Add
              </button>
            </form>

            {preapproved.length === 0 ? (
              <p className="hs-account-meta">No pre-approved emails yet.</p>
            ) : (
              <ul className="hs-admin-list" aria-label="Pre-approved emails">
                {preapproved.map((entry) => (
                  <li key={entry.email} className="hs-admin-row">
                    <div>
                      <span className="hs-profile-row-name">{entry.email}</span>
                      {entry.isChild ? (
                        <span className="hs-account-meta">Child Profile</span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="hs-btn hs-btn-secondary"
                      disabled={busyId === `preapprove-del:${entry.email}`}
                      onClick={() => void handleRemovePreapproved(entry.email)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="hs-admin-group">
            <h4 className="hs-field-label">Family Members ({memberUsers.length})</h4>
            <ul className="hs-admin-list" aria-label="Family members">
              {memberUsers.map((user) => {
                const isSelf = user.id === currentUserId;
                const rowBusy = busyId === `user:${user.id}`;
                return (
                  <li key={user.id} className="hs-admin-row">
                    <div className="hs-admin-row-identity">
                      <ProfileAvatar
                        avatarId={isAvatarId(user.presetAvatarId) ? user.presetAvatarId : 'fox'}
                        accentColor={isProfileAccentId(user.accent) ? user.accent : 'terracotta'}
                        avatarSource={user.avatarSource}
                        avatarUrl={user.avatarUrl}
                        name={user.nickname}
                        size="sm"
                      />
                      <div>
                        <span className="hs-profile-row-name">
                          {user.nickname}
                          {user.role === 'admin' ? ' (Admin)' : ''}
                        </span>
                        <span className="hs-account-meta">
                          {user.email} · {user.status}
                        </span>
                      </div>
                    </div>
                    <div className="hs-admin-row-actions">
                      <label className="hs-checkbox-label">
                        <input
                          type="checkbox"
                          checked={user.isChild}
                          disabled={rowBusy}
                          onChange={(e) =>
                            void handleUpdateUser(user.id, { isChild: e.target.checked })
                          }
                        />
                        <span>Child Profile</span>
                      </label>
                      {user.status === 'approved' ? (
                        <button
                          type="button"
                          className="hs-btn hs-btn-secondary"
                          disabled={rowBusy || isSelf}
                          onClick={() => void handleUpdateUser(user.id, { status: 'denied' })}
                        >
                          Revoke
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="hs-btn hs-btn-primary"
                          disabled={rowBusy}
                          onClick={() => void handleUpdateUser(user.id, { status: 'approved' })}
                        >
                          Approve
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
