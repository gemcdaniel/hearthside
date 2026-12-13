-- Phase 10, Run 3: Widen leaderboard_entries difficulty CHECK and add Wordtiles metrics.

CREATE TABLE leaderboard_entries_new (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL DEFAULT 'sudoku',
    puzzle_id TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('standard', 'daily')),
    daily_date TEXT,
    difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard', '4-letter', '5-letter', '6-letter', 'quordle')),
    elapsed_ms INTEGER NOT NULL,
    hints_used INTEGER NOT NULL DEFAULT 0,
    guesses_used INTEGER,
    hard_mode INTEGER NOT NULL DEFAULT 0 CHECK (hard_mode IN (0, 1)),
    completed_at TEXT NOT NULL,
    submitted_at TEXT NOT NULL,
    UNIQUE (profile_id, game_id, puzzle_id),
    CHECK (
        (mode = 'daily' AND daily_date IS NOT NULL AND length(daily_date) = 10)
        OR (mode = 'standard' AND daily_date IS NULL)
    )
);

INSERT INTO leaderboard_entries_new (
    id, profile_id, household_id, game_id, puzzle_id,
    mode, daily_date, difficulty, elapsed_ms, hints_used,
    guesses_used, hard_mode, completed_at, submitted_at
)
SELECT
    id, profile_id, household_id, game_id, puzzle_id,
    mode, daily_date, difficulty, elapsed_ms, hints_used,
    NULL, 0, completed_at, submitted_at
FROM leaderboard_entries;

DROP TABLE leaderboard_entries;
ALTER TABLE leaderboard_entries_new RENAME TO leaderboard_entries;

CREATE INDEX IF NOT EXISTS idx_leaderboard_entries_daily_rank
    ON leaderboard_entries(game_id, mode, daily_date, difficulty, elapsed_ms, hints_used, completed_at);

CREATE INDEX IF NOT EXISTS idx_leaderboard_entries_puzzle_rank
    ON leaderboard_entries(game_id, puzzle_id, elapsed_ms, hints_used, completed_at);

CREATE INDEX IF NOT EXISTS idx_leaderboard_entries_household_daily
    ON leaderboard_entries(household_id, mode, daily_date);

CREATE INDEX IF NOT EXISTS idx_leaderboard_wordtiles_daily
    ON leaderboard_entries(game_id, mode, daily_date, difficulty, guesses_used, elapsed_ms, completed_at);
