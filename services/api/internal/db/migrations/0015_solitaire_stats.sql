-- Phase 34 (v3.2.0): Allow Solitaire in card_game_stats/card_match_dedup and add
-- solitaire_stats + solitaire_daily_entries tables.

CREATE TABLE card_game_stats_v34 (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL CHECK (game_id IN (
        'crazyeights', 'gofish', 'hearts', 'euchre', 'spades', 'ginrummy', 'cribbage', 'rummy500', 'solitaire',
        'connectfour', 'checkers', 'reversi', 'mancala', 'backgammon', 'chess'
    )),
    games_played INTEGER NOT NULL DEFAULT 0,
    games_won INTEGER NOT NULL DEFAULT 0,
    games_tied INTEGER NOT NULL DEFAULT 0,
    highlights_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, game_id)
);

INSERT INTO card_game_stats_v34 (user_id, game_id, games_played, games_won, games_tied, highlights_json, updated_at)
SELECT user_id, game_id, games_played, games_won, games_tied, highlights_json, updated_at FROM card_game_stats;

DROP TABLE card_game_stats;
ALTER TABLE card_game_stats_v34 RENAME TO card_game_stats;
CREATE INDEX idx_card_game_stats_game_wins ON card_game_stats(game_id, games_won DESC, games_played DESC);

CREATE TABLE card_match_dedup_v34 (
    match_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL CHECK (game_id IN (
        'crazyeights', 'gofish', 'hearts', 'euchre', 'spades', 'ginrummy', 'cribbage', 'rummy500', 'solitaire',
        'connectfour', 'checkers', 'reversi', 'mancala', 'backgammon', 'chess'
    )),
    recorded_at TEXT NOT NULL
);

INSERT INTO card_match_dedup_v34 (match_id, user_id, game_id, recorded_at)
SELECT match_id, user_id, game_id, recorded_at FROM card_match_dedup;

DROP TABLE card_match_dedup;
ALTER TABLE card_match_dedup_v34 RENAME TO card_match_dedup;
CREATE INDEX idx_card_match_dedup_user_game ON card_match_dedup(user_id, game_id);

CREATE TABLE solitaire_stats (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    games_played INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    best_time_ms INTEGER,
    fewest_moves INTEGER,
    high_score INTEGER NOT NULL DEFAULT 0,
    daily_streak INTEGER NOT NULL DEFAULT 0,
    best_daily_streak INTEGER NOT NULL DEFAULT 0,
    last_daily_date TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE TABLE solitaire_daily_entries (
    daily_date TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    draw_count INTEGER NOT NULL CHECK (draw_count IN (1, 3)),
    scoring_mode TEXT NOT NULL CHECK (scoring_mode IN ('standard', 'vegas')),
    score INTEGER NOT NULL,
    moves INTEGER NOT NULL CHECK (moves > 0),
    elapsed_ms INTEGER NOT NULL CHECK (elapsed_ms >= 0),
    completed_at TEXT NOT NULL,
    PRIMARY KEY (daily_date, user_id)
);

CREATE INDEX idx_solitaire_daily_rank
    ON solitaire_daily_entries(daily_date, score DESC, elapsed_ms ASC, moves ASC);
