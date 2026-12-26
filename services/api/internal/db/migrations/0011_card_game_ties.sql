-- Track tied matches separately from wins in card_game_stats.
ALTER TABLE card_game_stats ADD COLUMN games_tied INTEGER NOT NULL DEFAULT 0;
