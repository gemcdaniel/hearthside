-- Phase 38 (v3.3.0): Allow Yacht Dice and Farkle in card_game_stats and card_match_dedup.

CREATE TABLE card_game_stats_v38 (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL CHECK (game_id IN (
        'crazyeights', 'gofish', 'hearts', 'euchre', 'spades', 'ginrummy', 'cribbage', 'rummy500', 'solitaire',
        'connectfour', 'checkers', 'reversi', 'mancala', 'backgammon', 'chess', 'wondertrail',
        'yacht', 'farkle'
    )),
    games_played INTEGER NOT NULL DEFAULT 0,
    games_won INTEGER NOT NULL DEFAULT 0,
    games_tied INTEGER NOT NULL DEFAULT 0,
    highlights_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, game_id)
);

INSERT INTO card_game_stats_v38 (user_id, game_id, games_played, games_won, games_tied, highlights_json, updated_at)
SELECT user_id, game_id, games_played, games_won, games_tied, highlights_json, updated_at FROM card_game_stats;

DROP TABLE card_game_stats;
ALTER TABLE card_game_stats_v38 RENAME TO card_game_stats;
CREATE INDEX idx_card_game_stats_game_wins ON card_game_stats(game_id, games_won DESC, games_played DESC);

CREATE TABLE card_match_dedup_v38 (
    match_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL CHECK (game_id IN (
        'crazyeights', 'gofish', 'hearts', 'euchre', 'spades', 'ginrummy', 'cribbage', 'rummy500', 'solitaire',
        'connectfour', 'checkers', 'reversi', 'mancala', 'backgammon', 'chess', 'wondertrail',
        'yacht', 'farkle'
    )),
    recorded_at TEXT NOT NULL
);

INSERT INTO card_match_dedup_v38 (match_id, user_id, game_id, recorded_at)
SELECT match_id, user_id, game_id, recorded_at FROM card_match_dedup;

DROP TABLE card_match_dedup;
ALTER TABLE card_match_dedup_v38 RENAME TO card_match_dedup;
CREATE INDEX idx_card_match_dedup_user_game ON card_match_dedup(user_id, game_id);
