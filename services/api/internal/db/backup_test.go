package db

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestBackupLiveWALAndRestore(t *testing.T) {
	ctx := context.Background()
	srcDir := t.TempDir()
	srcPath := filepath.Join(srcDir, "hearthside.db")

	srcDB, err := Open(ctx, srcPath)
	if err != nil {
		t.Fatalf("Open(srcDB) failed: %v", err)
	}
	defer func() {
		_ = srcDB.Close()
	}()

	if err := Migrate(ctx, srcDB); err != nil {
		t.Fatalf("Migrate(srcDB) failed: %v", err)
	}

	// Keep transactions uncheckpointed in -wal to prove VACUUM INTO captures live WAL frames.
	if _, err := srcDB.ExecContext(ctx, `PRAGMA wal_autocheckpoint = 0;`); err != nil {
		t.Fatalf("disable autocheckpoint: %v", err)
	}

	if _, err := srcDB.ExecContext(ctx, `
		INSERT INTO households (id, name) VALUES ('hh-1', 'Oakwood');
		INSERT INTO users (id, household_id, email, display_name, role)
		VALUES ('usr-1', 'hh-1', 'parent@example.com', 'Alex', 'owner');
		INSERT INTO profiles (id, household_id, user_id, name, avatar_id, accent_color, is_child, friends_visible)
		VALUES ('prof-1', 'hh-1', 'usr-1', 'Alex', 'fox', 'terracotta', 0, 1);
		INSERT INTO game_saves (profile_id, game_id, slot, schema_version, revision, puzzle_id, completed, deleted, elapsed_ms, filled_cells, payload_json, client_updated_at)
		VALUES ('prof-1', 'sudoku', 'medium', 1, 3, 'puz-med-1', 0, 0, 42000, 18, '{"state":{}}', '2026-12-12T10:00:00Z');
		INSERT INTO game_puzzle_records (profile_id, game_id, puzzle_id, difficulty, mode, daily_date, status, elapsed_ms, hints_used, started_at, completed_at)
		VALUES ('prof-1', 'sudoku', 'puz-daily-1', 'easy', 'daily', '2026-12-12', 'completed', 95000, 0, '2026-12-12T09:00:00Z', '2026-12-12T09:01:35Z');
		INSERT INTO leaderboard_entries (id, profile_id, household_id, game_id, puzzle_id, mode, daily_date, difficulty, elapsed_ms, hints_used, completed_at, submitted_at)
		VALUES ('lb-1', 'prof-1', 'hh-1', 'sudoku', 'puz-daily-1', 'daily', '2026-12-12', 'easy', 95000, 0, '2026-12-12T09:01:35Z', '2026-12-12T09:01:36Z');
	`); err != nil {
		t.Fatalf("seed live WAL rows: %v", err)
	}

	walInfo, err := os.Stat(srcPath + "-wal")
	if err != nil {
		t.Fatalf("expected -wal file with uncheckpointed writes: %v", err)
	}
	if walInfo.Size() == 0 {
		t.Fatalf("expected non-empty -wal file before backup")
	}

	// Open a separate connection while srcDB stays open (mirrors -backup running alongside live server).
	backupConn, err := Open(ctx, srcPath)
	if err != nil {
		t.Fatalf("Open(backupConn) failed: %v", err)
	}
	defer func() {
		_ = backupConn.Close()
	}()

	backupDir := filepath.Join(t.TempDir(), "daily")
	if err := os.MkdirAll(backupDir, 0o750); err != nil {
		t.Fatalf("mkdir backupDir: %v", err)
	}
	destPath := filepath.Join(backupDir, "hearthside-2026-12-12.db")

	if err := Backup(ctx, backupConn, destPath); err != nil {
		t.Fatalf("Backup failed: %v", err)
	}
	if err := VerifyIntegrity(ctx, destPath); err != nil {
		t.Fatalf("VerifyIntegrity failed: %v", err)
	}

	if _, err := os.Stat(destPath + "-wal"); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected standalone snapshot without -wal sidecar, got err=%v", err)
	}
	if _, err := os.Stat(destPath + "-shm"); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected standalone snapshot without -shm sidecar, got err=%v", err)
	}

	// Simulate restore by copying snapshot bytes into a clean directory and verifying every row.
	rawSnapshot, err := os.ReadFile(destPath)
	if err != nil {
		t.Fatalf("read snapshot bytes: %v", err)
	}
	restoredPath := filepath.Join(t.TempDir(), "restored.db")
	if err := os.WriteFile(restoredPath, rawSnapshot, 0o640); err != nil {
		t.Fatalf("write restored db: %v", err)
	}

	restoredDB, err := Open(ctx, restoredPath)
	if err != nil {
		t.Fatalf("Open(restoredDB) failed: %v", err)
	}
	defer func() {
		_ = restoredDB.Close()
	}()

	checks := []struct {
		query string
		want  int
	}{
		{`SELECT COUNT(*) FROM households WHERE id = 'hh-1' AND name = 'Oakwood'`, 1},
		{`SELECT COUNT(*) FROM users WHERE id = 'usr-1'`, 1},
		{`SELECT COUNT(*) FROM profiles WHERE id = 'prof-1' AND friends_visible = 1`, 1},
		{`SELECT COUNT(*) FROM game_saves WHERE profile_id = 'prof-1' AND slot = 'medium' AND revision = 3 AND filled_cells = 18`, 1},
		{`SELECT COUNT(*) FROM game_puzzle_records WHERE profile_id = 'prof-1' AND puzzle_id = 'puz-daily-1' AND status = 'completed'`, 1},
		{`SELECT COUNT(*) FROM leaderboard_entries WHERE id = 'lb-1' AND elapsed_ms = 95000`, 1},
	}
	for _, tc := range checks {
		var count int
		if err := restoredDB.QueryRowContext(ctx, tc.query).Scan(&count); err != nil {
			t.Fatalf("restore query %q failed: %v", tc.query, err)
		}
		if count != tc.want {
			t.Fatalf("restore query %q = %d, want %d", tc.query, count, tc.want)
		}
	}
}

func TestBackupValidationAndOverwriteGuard(t *testing.T) {
	ctx := context.Background()
	srcPath := filepath.Join(t.TempDir(), "hearthside.db")
	database, err := Open(ctx, srcPath)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer func() {
		_ = database.Close()
	}()
	if err := Migrate(ctx, database); err != nil {
		t.Fatalf("Migrate failed: %v", err)
	}

	// Refuse to overwrite an existing destination file.
	existingPath := filepath.Join(t.TempDir(), "already-exists.db")
	sentinel := []byte("keep-original")
	if err := os.WriteFile(existingPath, sentinel, 0o600); err != nil {
		t.Fatalf("write existing sentinel: %v", err)
	}
	err = Backup(ctx, database, existingPath)
	if !errors.Is(err, ErrBackupExists) {
		t.Fatalf("expected ErrBackupExists, got %v", err)
	}
	after, err := os.ReadFile(existingPath)
	if err != nil || string(after) != string(sentinel) {
		t.Fatalf("existing file must stay untouched, got %q (err=%v)", string(after), err)
	}

	// Reject missing parent directory, empty path, and memory/URI targets.
	missingParent := filepath.Join(t.TempDir(), "missing-subdir", "snap.db")
	if err := Backup(ctx, database, missingParent); err == nil {
		t.Fatalf("expected error for missing parent directory")
	}
	for _, bad := range []string{"", "   ", ":memory:", "file::memory:?cache=shared", "bad\x00path.db", "."} {
		if err := Backup(ctx, database, bad); err == nil || strings.TrimSpace(err.Error()) == "" {
			t.Fatalf("expected error for invalid backup path %q", bad)
		}
	}
	if err := Backup(ctx, nil, filepath.Join(t.TempDir(), "nil-db.db")); err == nil {
		t.Fatalf("expected error for nil database")
	}
}
