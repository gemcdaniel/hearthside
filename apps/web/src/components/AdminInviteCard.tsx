import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { createAdminInvite, deleteAdminInvite, listAdminInvites } from '../api/client';
import type { InvitedEmailRecord } from '../api/types';

function isValidEmailFormat(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 254 || /\s/.test(trimmed)) {
    return false;
  }
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0 || atIndex !== trimmed.lastIndexOf('@')) {
    return false;
  }
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  if (
    !domain.includes('.') ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.includes('..')
  ) {
    return false;
  }
  return true;
}

export function AdminInviteCard() {
  const [inviteOnly, setInviteOnly] = useState(false);
  const [adminEmails, setAdminEmails] = useState<readonly string[]>([]);
  const [invites, setInvites] = useState<readonly InvitedEmailRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [newNote, setNewNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const loadInvites = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await listAdminInvites();
    if (res.status === 'ok') {
      setInviteOnly(res.data.inviteOnly);
      setAdminEmails(res.data.adminEmails);
      setInvites(res.data.invites);
    } else if (res.status === 'error') {
      setError(res.message);
    } else if (res.status === 'unauthorized') {
      setError('Your session expired. Sign in again to manage invites.');
    } else {
      setError('Invite controls require an active connection to the server.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = newEmail.trim().toLowerCase();
    const note = newNote.trim().slice(0, 120);
    if (!isValidEmailFormat(email)) {
      setFormError('Enter a valid email address.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    setError(null);
    const res = await createAdminInvite({ email, note });
    if (res.status === 'ok') {
      setNewEmail('');
      setNewNote('');
      setInvites((prev) => [res.data, ...prev]);
    } else if (res.status === 'error') {
      setFormError(
        res.httpStatus === 409 ? 'That email is already on the invite list.' : res.message,
      );
    } else if (res.status === 'unauthorized') {
      setFormError('Your session expired. Sign in again to add invites.');
    } else {
      setFormError('Unable to reach the server. Please try again.');
    }
    setSubmitting(false);
  }

  async function handleConfirmDelete(id: number) {
    setDeletingId(id);
    setError(null);
    const res = await deleteAdminInvite(id);
    if (res.status === 'ok') {
      setInvites((prev) => prev.filter((item) => item.id !== id));
      setConfirmDeleteId(null);
    } else if (res.status === 'error') {
      setError(res.message);
    } else {
      setError('Unable to remove invite right now.');
    }
    setDeletingId(null);
  }

  return (
    <section className="hs-card hs-settings-card hs-invite-card" aria-label="Invite Access Control">
      <div className="hs-settings-card-header">
        <div className="hs-invite-card-title-group">
          <div className="hs-invite-card-title-row">
            <h3 className="hs-section-title">Invite Access Control</h3>
            <span className="hs-badge" data-tone={inviteOnly ? 'success' : 'info'}>
              {inviteOnly ? 'Invite-Only Active' : 'Open Sign-In'}
            </span>
          </div>
          <p className="hs-account-meta">
            {inviteOnly
              ? 'Only bootstrap admins and invited Google emails can sign in. Guest play stays open.'
              : 'Open Sign-In is active. You can pre-stage invited emails before enabling HEARTHSIDE_AUTH_INVITE_ONLY=true.'}
          </p>
        </div>
        <button
          type="button"
          className="hs-btn hs-btn-secondary hs-invite-touch-btn"
          disabled={loading}
          onClick={() => void loadInvites()}
        >
          Refresh
        </button>
      </div>

      {error ? (
        <p className="hs-diag-output" role="alert">
          {error}
        </p>
      ) : null}

      <div className="hs-admin-sections">
        <form className="hs-invite-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
          <div className="hs-invite-field">
            <label className="hs-field-label" htmlFor="hs-invite-email-input">
              Google Email
            </label>
            <input
              id="hs-invite-email-input"
              type="email"
              className="hs-input"
              placeholder="name@example.com"
              autoComplete="email"
              required
              value={newEmail}
              onChange={(event) => {
                setNewEmail(event.target.value);
                if (formError) setFormError(null);
              }}
            />
          </div>

          <div className="hs-invite-field">
            <label className="hs-field-label" htmlFor="hs-invite-note-input">
              Note (optional)
            </label>
            <input
              id="hs-invite-note-input"
              type="text"
              className="hs-input"
              placeholder="Family member or device"
              maxLength={120}
              value={newNote}
              onChange={(event) => setNewNote(event.target.value)}
            />
          </div>

          <button
            type="submit"
            className="hs-btn hs-btn-primary hs-invite-touch-btn"
            disabled={submitting}
          >
            {submitting ? 'Adding...' : 'Add Invite'}
          </button>
        </form>

        {formError ? (
          <p className="hs-diag-output hs-invite-inline-error" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="hs-admin-group">
          <h4 className="hs-field-label">Invited Emails ({invites.length})</h4>
          {loading ? (
            <p className="hs-account-meta">Loading invites...</p>
          ) : invites.length === 0 ? (
            <p className="hs-account-meta">No invited emails added yet.</p>
          ) : (
            <ul className="hs-admin-list" aria-label="Invited emails">
              {invites.map((invite) => {
                const isConfirming = confirmDeleteId === invite.id;
                const isDeleting = deletingId === invite.id;
                return (
                  <li key={invite.id} className="hs-admin-row hs-invite-row">
                    <div className="hs-invite-row-main">
                      <div className="hs-invite-row-identity">
                        <span className="hs-profile-row-name hs-invite-email">{invite.email}</span>
                        {invite.note ? (
                          <span className="hs-account-meta">{invite.note}</span>
                        ) : null}
                      </div>
                      <div className="hs-admin-row-actions">
                        <span
                          className="hs-badge"
                          data-tone={invite.usedAt ? 'success' : 'warning'}
                        >
                          {invite.usedAt ? 'Joined' : 'Pending'}
                        </span>
                        {isConfirming ? null : (
                          <button
                            type="button"
                            className="hs-btn hs-btn-secondary hs-invite-touch-btn"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(invite.id)}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>

                    {isConfirming ? (
                      <div
                        className="hs-invite-confirm"
                        role="group"
                        aria-label={`Confirm removing ${invite.email}`}
                      >
                        <p className="hs-account-meta">
                          Removing this invite signs out active sessions for {invite.email}. Saved
                          game history will be kept.
                        </p>
                        <div className="hs-admin-row-actions">
                          <button
                            type="button"
                            className="hs-btn hs-btn-primary hs-invite-touch-btn"
                            disabled={isDeleting}
                            onClick={() => void handleConfirmDelete(invite.id)}
                          >
                            {isDeleting ? 'Removing...' : 'Confirm Remove'}
                          </button>
                          <button
                            type="button"
                            className="hs-btn hs-btn-secondary hs-invite-touch-btn"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="hs-admin-group">
          <h4 className="hs-field-label">Bootstrap Admin Emails</h4>
          <p className="hs-account-meta">
            Configured via server environment (HEARTHSIDE_ADMIN_EMAILS). Read-only here.
          </p>
          {adminEmails.length === 0 ? (
            <p className="hs-account-meta">None configured.</p>
          ) : (
            <ul className="hs-admin-email-pills" aria-label="Bootstrap admin emails">
              {adminEmails.map((email) => (
                <li key={email} className="hs-badge hs-admin-email-pill" data-tone="info">
                  {email}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
