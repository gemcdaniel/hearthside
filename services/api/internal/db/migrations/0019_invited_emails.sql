-- Zero-restart invite-only email allowlist for Google OAuth sign-in.
CREATE TABLE IF NOT EXISTS invited_emails (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    note TEXT NOT NULL DEFAULT '',
    invited_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_invited_emails_created_at
    ON invited_emails(created_at DESC, id DESC);
