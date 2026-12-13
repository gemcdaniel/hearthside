-- Phase 10, Run 4: Custom Family Word Challenge tables (D56).

CREATE TABLE IF NOT EXISTS family_word_challenges (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    creator_profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('4-letter', '5-letter', '6-letter')),
    secret_word TEXT NOT NULL,
    hard_mode INTEGER NOT NULL DEFAULT 0 CHECK (hard_mode IN (0, 1)),
    created_at TEXT NOT NULL,
    archived_at TEXT
);

CREATE TABLE IF NOT EXISTS family_word_challenge_attempts (
    challenge_id TEXT NOT NULL REFERENCES family_word_challenges(id) ON DELETE CASCADE,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    guesses_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL CHECK (status IN ('playing', 'won', 'lost')),
    guesses_used INTEGER NOT NULL DEFAULT 0,
    elapsed_ms INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    completed_at TEXT,
    PRIMARY KEY (challenge_id, profile_id)
);

CREATE INDEX IF NOT EXISTS idx_family_challenges_household_active
    ON family_word_challenges(household_id, archived_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_family_challenge_attempts_challenge
    ON family_word_challenge_attempts(challenge_id, status, guesses_used, elapsed_ms);
