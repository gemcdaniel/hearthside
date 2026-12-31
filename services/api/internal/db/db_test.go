package db

import (
	"context"
	"database/sql"
	"io/fs"
	"path/filepath"
	"sort"
	"strings"
	"testing"
)

func TestOpenPragmasAndMigrateIdempotent(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "nested", "hearthside.db")

	database, err := Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer func() {
		if closeErr := database.Close(); closeErr != nil {
			t.Errorf("Close failed: %v", closeErr)
		}
	}()

	var foreignKeys int
	if err := database.QueryRowContext(ctx, `PRAGMA foreign_keys;`).Scan(&foreignKeys); err != nil {
		t.Fatalf("query foreign_keys failed: %v", err)
	}
	if foreignKeys != 1 {
		t.Fatalf("foreign_keys = %d, want 1", foreignKeys)
	}

	var journalMode string
	if err := database.QueryRowContext(ctx, `PRAGMA journal_mode;`).Scan(&journalMode); err != nil {
		t.Fatalf("query journal_mode failed: %v", err)
	}
	if journalMode != "wal" {
		t.Fatalf("journal_mode = %q, want wal", journalMode)
	}

	if err := Migrate(ctx, database); err != nil {
		t.Fatalf("first Migrate failed: %v", err)
	}
	if err := Migrate(ctx, database); err != nil {
		t.Fatalf("second Migrate failed (should be idempotent): %v", err)
	}

	var migrationCount int
	if err := database.QueryRowContext(ctx, `SELECT COUNT(*) FROM schema_migrations`).Scan(&migrationCount); err != nil {
		t.Fatalf("count schema_migrations failed: %v", err)
	}
	if migrationCount != 20 {
		t.Fatalf("migrationCount = %d, want 20", migrationCount)
	}

	tables := []string{
		"app_meta",
		"users",
		"preapproved_emails",
		"invited_emails",
		"sessions",
		"oidc_states",
		"puzzles",
		"daily_puzzles",
		"puzzle_generator_state",
		"game_saves",
		"game_puzzle_records",
		"preferences",
		"leaderboard_entries",
		"family_word_challenges",
		"family_word_challenge_attempts",
	}
	for _, table := range tables {
		var name string
		err := database.QueryRowContext(ctx, `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, table).Scan(&name)
		if err != nil {
			t.Fatalf("expected table %s to exist: %v", table, err)
		}
	}

	for _, diff := range []string{"easy", "medium", "hard"} {
		var nextSeed int64
		if err := database.QueryRowContext(ctx, `SELECT next_seed FROM puzzle_generator_state WHERE difficulty = ?`, diff).Scan(&nextSeed); err != nil {
			t.Fatalf("query puzzle_generator_state(%s) failed: %v", diff, err)
		}
		if nextSeed != 1000000 {
			t.Fatalf("next_seed(%s) = %d, want 1000000", diff, nextSeed)
		}
	}

	// Verify foreign key constraint is active on v3 tables.
	if _, err := database.ExecContext(ctx, `
		INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_seen_at)
		VALUES ('s1', 'missing-user', 'hash-1', '2026-12-20T00:00:00Z', '2027-01-20T00:00:00Z', '2026-12-20T00:00:00Z')
	`); err == nil {
		t.Fatalf("expected foreign key violation inserting session with missing user")
	}

	var phase string
	if err := database.QueryRowContext(ctx, `SELECT value FROM app_meta WHERE key = 'schema_initialized_phase'`).Scan(&phase); err != nil {
		t.Fatalf("query app_meta failed: %v", err)
	}
	if phase != "4.1" {
		t.Fatalf("app_meta phase = %q, want 4.1", phase)
	}
}

func TestOpenMemory(t *testing.T) {
	ctx := context.Background()
	database, err := Open(ctx, ":memory:")
	if err != nil {
		t.Fatalf("Open(:memory:) failed: %v", err)
	}
	defer func() {
		_ = database.Close()
	}()

	if err := Migrate(ctx, database); err != nil {
		t.Fatalf("Migrate(:memory:) failed: %v", err)
	}
}

func applyNamedMigrations(ctx context.Context, t *testing.T, database *sql.DB, include func(string) bool) {
	t.Helper()
	if _, err := database.ExecContext(ctx, `
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version TEXT PRIMARY KEY,
			applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
		);
	`); err != nil {
		t.Fatalf("ensure schema_migrations: %v", err)
	}

	entries, err := fs.ReadDir(migrationsFS, "migrations")
	if err != nil {
		t.Fatalf("read migrations dir: %v", err)
	}
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".sql") {
			continue
		}
		if include(entry.Name()) {
			names = append(names, entry.Name())
		}
	}
	sort.Strings(names)

	for _, name := range names {
		sqlBytes, err := fs.ReadFile(migrationsFS, "migrations/"+name)
		if err != nil {
			t.Fatalf("read %s: %v", name, err)
		}
		if _, err := database.ExecContext(ctx, string(sqlBytes)); err != nil {
			t.Fatalf("exec %s: %v", name, err)
		}
		if _, err := database.ExecContext(ctx, `INSERT INTO schema_migrations (version) VALUES (?)`, name); err != nil {
			t.Fatalf("record %s: %v", name, err)
		}
	}
}

func TestMigrateUpgradeFromV30AndSelfHealMissingGamesTied(t *testing.T) {
	t.Run("v3.0_upgrade_preserves_games_tied", func(t *testing.T) {
		ctx := context.Background()
		database, err := Open(ctx, ":memory:")
		if err != nil {
			t.Fatalf("Open failed: %v", err)
		}
		defer func() {
			_ = database.Close()
		}()

		applyNamedMigrations(ctx, t, database, func(name string) bool {
			return name != "0011_card_game_stats_v31.sql" && name != "0012_board_game_stats.sql"
		})

		if _, err := database.ExecContext(ctx, `
			INSERT INTO users (id, email, google_sub, nickname, role, status, created_at, updated_at)
			VALUES ('u1', 'u1@example.com', 'sub-u1', 'Player One', 'member', 'approved', '2026-12-20T00:00:00Z', '2026-12-20T00:00:00Z')
		`); err != nil {
			t.Fatalf("insert user failed: %v", err)
		}
		if _, err := database.ExecContext(ctx, `
			INSERT INTO card_game_stats (user_id, game_id, games_played, games_won, games_tied, highlights_json, updated_at)
			VALUES ('u1', 'hearts', 10, 4, 3, '{}', '2026-12-20T00:00:00Z')
		`); err != nil {
			t.Fatalf("insert hearts stats failed: %v", err)
		}

		if err := Migrate(ctx, database); err != nil {
			t.Fatalf("Migrate failed: %v", err)
		}

		var gamesTied int
		if err := database.QueryRowContext(ctx, `
			SELECT games_tied FROM card_game_stats WHERE user_id = 'u1' AND game_id = 'hearts'
		`).Scan(&gamesTied); err != nil {
			t.Fatalf("query games_tied failed: %v", err)
		}
		if gamesTied != 3 {
			t.Fatalf("games_tied = %d, want 3", gamesTied)
		}

		for _, gameID := range []string{"cribbage", "connectfour"} {
			if _, err := database.ExecContext(ctx, `
				INSERT INTO card_game_stats (user_id, game_id, games_played, games_won, games_tied, highlights_json, updated_at)
				VALUES ('u1', ?, 1, 1, 0, '{}', '2026-12-20T00:00:00Z')
			`, gameID); err != nil {
				t.Fatalf("insert card_game_stats(%s) failed: %v", gameID, err)
			}
			if _, err := database.ExecContext(ctx, `
				INSERT INTO card_match_dedup (match_id, user_id, game_id, recorded_at)
				VALUES (?, 'u1', ?, '2026-12-20T00:00:00Z')
			`, "m-"+gameID, gameID); err != nil {
				t.Fatalf("insert card_match_dedup(%s) failed: %v", gameID, err)
			}
		}
	})

	t.Run("self_heal_missing_games_tied", func(t *testing.T) {
		ctx := context.Background()
		database, err := Open(ctx, ":memory:")
		if err != nil {
			t.Fatalf("Open failed: %v", err)
		}
		defer func() {
			_ = database.Close()
		}()

		// Apply 0001..0010 + 0011_card_game_ties.sql first.
		applyNamedMigrations(ctx, t, database, func(name string) bool {
			return name != "0011_card_game_stats_v31.sql" && name != "0012_board_game_stats.sql"
		})
		// Reproduce the broken upgrade state: 0011_card_game_stats_v31.sql ran after 0011_card_game_ties.sql
		// and dropped games_tied before 0012_board_game_stats.sql failed and rolled back.
		sqlBytes, err := fs.ReadFile(migrationsFS, "migrations/0011_card_game_stats_v31.sql")
		if err != nil {
			t.Fatalf("read 0011_card_game_stats_v31.sql: %v", err)
		}
		if _, err := database.ExecContext(ctx, string(sqlBytes)); err != nil {
			t.Fatalf("exec 0011_card_game_stats_v31.sql: %v", err)
		}
		if _, err := database.ExecContext(ctx, `INSERT INTO schema_migrations (version) VALUES ('0011_card_game_stats_v31.sql')`); err != nil {
			t.Fatalf("record 0011_card_game_stats_v31.sql: %v", err)
		}

		if _, err := database.ExecContext(ctx, `
			INSERT INTO users (id, email, google_sub, nickname, role, status, created_at, updated_at)
			VALUES ('u1', 'u1@example.com', 'sub-u1', 'Player One', 'member', 'approved', '2026-12-20T00:00:00Z', '2026-12-20T00:00:00Z')
		`); err != nil {
			t.Fatalf("insert user failed: %v", err)
		}
		if _, err := database.ExecContext(ctx, `
			INSERT INTO card_game_stats (user_id, game_id, games_played, games_won, highlights_json, updated_at)
			VALUES ('u1', 'spades', 5, 2, '{}', '2026-12-20T00:00:00Z')
		`); err != nil {
			t.Fatalf("insert spades stats failed: %v", err)
		}

		if err := Migrate(ctx, database); err != nil {
			t.Fatalf("Migrate failed: %v", err)
		}

		var gamesPlayed, gamesWon, gamesTied int
		if err := database.QueryRowContext(ctx, `
			SELECT games_played, games_won, games_tied FROM card_game_stats WHERE user_id = 'u1' AND game_id = 'spades'
		`).Scan(&gamesPlayed, &gamesWon, &gamesTied); err != nil {
			t.Fatalf("query spades stats failed: %v", err)
		}
		if gamesPlayed != 5 || gamesWon != 2 || gamesTied != 0 {
			t.Fatalf("spades stats = (%d,%d,%d), want (5,2,0)", gamesPlayed, gamesWon, gamesTied)
		}

		if _, err := database.ExecContext(ctx, `
			INSERT INTO card_game_stats (user_id, game_id, games_played, games_won, games_tied, highlights_json, updated_at)
			VALUES ('u1', 'connectfour', 1, 1, 0, '{}', '2026-12-20T00:00:00Z')
		`); err != nil {
			t.Fatalf("insert connectfour stats failed: %v", err)
		}
	})
}
