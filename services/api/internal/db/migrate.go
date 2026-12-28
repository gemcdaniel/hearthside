package db

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"sort"
	"strings"
)

//go:embed migrations/*.sql
var migrationsFS embed.FS

// Migrate applies all pending embedded SQL migrations in lexicographical order.
// Each migration runs inside a transaction and is recorded in schema_migrations.
func Migrate(ctx context.Context, database *sql.DB) error {
	if _, err := database.ExecContext(ctx, `
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version TEXT PRIMARY KEY,
			applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
		);
	`); err != nil {
		return fmt.Errorf("ensure schema_migrations table: %w", err)
	}

	entries, err := fs.ReadDir(migrationsFS, "migrations")
	if err != nil {
		return fmt.Errorf("read embedded migrations: %w", err)
	}

	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".sql") {
			continue
		}
		names = append(names, entry.Name())
	}
	sort.Strings(names)

	for _, name := range names {
		var alreadyApplied int
		err := database.QueryRowContext(
			ctx,
			`SELECT 1 FROM schema_migrations WHERE version = ?`,
			name,
		).Scan(&alreadyApplied)
		if err == nil {
			continue
		}
		if err != sql.ErrNoRows {
			return fmt.Errorf("check migration %s: %w", name, err)
		}

		sqlBytes, err := fs.ReadFile(migrationsFS, "migrations/"+name)
		if err != nil {
			return fmt.Errorf("read migration %s: %w", name, err)
		}

		tx, err := database.BeginTx(ctx, nil)
		if err != nil {
			return fmt.Errorf("begin migration %s: %w", name, err)
		}

		execMigration := true
		switch name {
		case "0011_card_game_stats_v31.sql":
			hasGamesTied, checkErr := cardGameStatsHasGamesTied(ctx, tx)
			if checkErr != nil {
				_ = tx.Rollback()
				return fmt.Errorf("check card_game_stats.games_tied before %s: %w", name, checkErr)
			}
			// On existing v3.0.0 databases where 0011_card_game_ties.sql already ran,
			// skip recreating card_game_stats without games_tied; 0012_board_game_stats.sql
			// expands both CHECK constraints immediately next while preserving games_tied.
			execMigration = !hasGamesTied
		case "0012_board_game_stats.sql":
			hasGamesTied, checkErr := cardGameStatsHasGamesTied(ctx, tx)
			if checkErr != nil {
				_ = tx.Rollback()
				return fmt.Errorf("check card_game_stats.games_tied before %s: %w", name, checkErr)
			}
			// Self-heal databases where 0011_card_game_stats_v31.sql ran after
			// 0011_card_game_ties.sql and dropped games_tied before 0012 rolled back.
			if !hasGamesTied {
				if _, alterErr := tx.ExecContext(ctx, `ALTER TABLE card_game_stats ADD COLUMN games_tied INTEGER NOT NULL DEFAULT 0;`); alterErr != nil {
					_ = tx.Rollback()
					return fmt.Errorf("restore card_game_stats.games_tied before %s: %w", name, alterErr)
				}
			}
		}

		if execMigration {
			if _, err := tx.ExecContext(ctx, string(sqlBytes)); err != nil {
				_ = tx.Rollback()
				return fmt.Errorf("execute migration %s: %w", name, err)
			}
		}

		if _, err := tx.ExecContext(
			ctx,
			`INSERT INTO schema_migrations (version) VALUES (?)`,
			name,
		); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("record migration %s: %w", name, err)
		}

		if err := tx.Commit(); err != nil {
			return fmt.Errorf("commit migration %s: %w", name, err)
		}
	}

	return nil
}

func cardGameStatsHasGamesTied(ctx context.Context, tx *sql.Tx) (bool, error) {
	var exists int
	err := tx.QueryRowContext(
		ctx,
		`SELECT 1 FROM pragma_table_info('card_game_stats') WHERE name = 'games_tied'`,
	).Scan(&exists)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}
