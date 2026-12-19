-- Phase 12, Run 3: Add Lettergrid score and words_found columns to leaderboard_entries.

ALTER TABLE leaderboard_entries ADD COLUMN score INTEGER;
ALTER TABLE leaderboard_entries ADD COLUMN words_found INTEGER;

CREATE INDEX IF NOT EXISTS idx_leaderboard_lettergrid_daily
    ON leaderboard_entries(game_id, mode, daily_date, difficulty, score DESC, words_found DESC, completed_at);
