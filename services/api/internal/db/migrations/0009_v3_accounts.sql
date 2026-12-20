-- Phase 16, Run 1 (D64): v3.0.0 1-Account-1-Player Google OIDC-only schema.
-- Replaces legacy multi-profile household/password tables with direct user_id keys.

DROP TABLE IF EXISTS family_word_challenge_attempts;
DROP TABLE IF EXISTS family_word_challenges;
DROP TABLE IF EXISTS leaderboard_entries;
DROP TABLE IF EXISTS profile_preferences;
DROP TABLE IF EXISTS preferences;
DROP TABLE IF EXISTS game_puzzle_records;
DROP TABLE IF EXISTS game_saves;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS oidc_states;
DROP TABLE IF EXISTS invites;
DROP TABLE IF EXISTS profiles;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS households;

CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    google_sub TEXT NOT NULL UNIQUE,
    nickname TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('approved', 'pending', 'denied')),
    is_child INTEGER NOT NULL DEFAULT 0 CHECK (is_child IN (0, 1)),
    avatar_source TEXT NOT NULL DEFAULT 'preset' CHECK (avatar_source IN ('google', 'preset')),
    google_avatar_url TEXT NOT NULL DEFAULT '',
    preset_avatar_id TEXT NOT NULL DEFAULT 'fox',
    accent TEXT NOT NULL DEFAULT 'terracotta',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE preapproved_emails (
    email TEXT PRIMARY KEY,
    is_child INTEGER NOT NULL DEFAULT 0 CHECK (is_child IN (0, 1)),
    added_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    user_agent TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
);

CREATE INDEX idx_sessions_user_id ON sessions(user_id);
CREATE INDEX idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE oidc_states (
    state_hash TEXT PRIMARY KEY,
    nonce TEXT NOT NULL,
    code_verifier TEXT NOT NULL,
    redirect_to TEXT NOT NULL DEFAULT '/',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

CREATE TABLE game_saves (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL,
    slot TEXT NOT NULL,
    schema_version INTEGER NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    puzzle_id TEXT NOT NULL,
    completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
    deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
    elapsed_ms INTEGER NOT NULL DEFAULT 0,
    filled_cells INTEGER NOT NULL DEFAULT 0,
    payload_json TEXT NOT NULL,
    client_updated_at TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (user_id, game_id, slot)
);

CREATE INDEX idx_game_saves_user_updated ON game_saves(user_id, updated_at);

CREATE TABLE game_puzzle_records (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL,
    puzzle_id TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('standard', 'daily')),
    daily_date TEXT,
    status TEXT NOT NULL CHECK (status IN ('started', 'completed')),
    elapsed_ms INTEGER NOT NULL DEFAULT 0,
    hints_used INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (user_id, game_id, puzzle_id)
);

CREATE INDEX idx_game_puzzle_records_user_game_updated
    ON game_puzzle_records(user_id, game_id, updated_at);

CREATE TABLE preferences (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    theme TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('light', 'dark')),
    gameplay_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    server_updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE leaderboard_entries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL DEFAULT 'sudoku',
    puzzle_id TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('standard', 'daily')),
    daily_date TEXT,
    difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard', '4-letter', '5-letter', '6-letter', 'quordle')),
    elapsed_ms INTEGER NOT NULL,
    hints_used INTEGER NOT NULL DEFAULT 0,
    guesses_used INTEGER,
    hard_mode INTEGER NOT NULL DEFAULT 0 CHECK (hard_mode IN (0, 1)),
    score INTEGER,
    words_found INTEGER,
    completed_at TEXT NOT NULL,
    submitted_at TEXT NOT NULL,
    UNIQUE (user_id, game_id, puzzle_id),
    CHECK (
        (mode = 'daily' AND daily_date IS NOT NULL AND length(daily_date) = 10)
        OR (mode = 'standard' AND daily_date IS NULL)
    )
);

CREATE INDEX idx_leaderboard_entries_daily_rank
    ON leaderboard_entries(game_id, mode, daily_date, difficulty, elapsed_ms, hints_used, completed_at);

CREATE INDEX idx_leaderboard_entries_puzzle_rank
    ON leaderboard_entries(game_id, puzzle_id, elapsed_ms, hints_used, completed_at);

CREATE INDEX idx_leaderboard_wordtiles_daily
    ON leaderboard_entries(game_id, mode, daily_date, difficulty, guesses_used, elapsed_ms, completed_at);

CREATE INDEX idx_leaderboard_lettergrid_daily
    ON leaderboard_entries(game_id, mode, daily_date, difficulty, score DESC, words_found DESC, completed_at);

CREATE TABLE family_word_challenges (
    id TEXT PRIMARY KEY,
    creator_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('4-letter', '5-letter', '6-letter')),
    secret_word TEXT NOT NULL,
    hard_mode INTEGER NOT NULL DEFAULT 0 CHECK (hard_mode IN (0, 1)),
    created_at TEXT NOT NULL,
    archived_at TEXT
);

CREATE TABLE family_word_challenge_attempts (
    challenge_id TEXT NOT NULL REFERENCES family_word_challenges(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    guesses_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL CHECK (status IN ('playing', 'won', 'lost')),
    guesses_used INTEGER NOT NULL DEFAULT 0,
    elapsed_ms INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    completed_at TEXT,
    PRIMARY KEY (challenge_id, user_id)
);

CREATE INDEX idx_family_challenges_active
    ON family_word_challenges(archived_at, created_at DESC);

CREATE INDEX idx_family_challenge_attempts_challenge
    ON family_word_challenge_attempts(challenge_id, status, guesses_used, elapsed_ms);
