-- Phase 28, Run 1 (D76): SQLite-backed card game stats and idempotent match deduplication.

CREATE TABLE card_game_stats (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL CHECK (game_id IN ('crazyeights', 'gofish', 'hearts', 'euchre', 'spades', 'ginrummy')),
    games_played INTEGER NOT NULL DEFAULT 0,
    games_won INTEGER NOT NULL DEFAULT 0,
    highlights_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, game_id)
);

CREATE INDEX idx_card_game_stats_game_wins ON card_game_stats(game_id, games_won DESC, games_played DESC);

CREATE TABLE card_match_dedup (
    match_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL CHECK (game_id IN ('crazyeights', 'gofish', 'hearts', 'euchre', 'spades', 'ginrummy')),
    recorded_at TEXT NOT NULL
);

CREATE INDEX idx_card_match_dedup_user_game ON card_match_dedup(user_id, game_id);
