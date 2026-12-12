package db

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// ErrBackupExists indicates that the target backup file path already exists.
var ErrBackupExists = errors.New("backup destination already exists")

// Backup writes a consistent, standalone, WAL-free snapshot of database to destPath
// using SQLite VACUUM INTO without interrupting concurrent readers or writers.
func Backup(ctx context.Context, database *sql.DB, destPath string) error {
	if database == nil {
		return fmt.Errorf("backup source database must not be nil")
	}
	cleanPath, err := validateSnapshotFilePath(destPath)
	if err != nil {
		return err
	}

	parentDir := filepath.Dir(cleanPath)
	parentInfo, err := os.Stat(parentDir)
	if err != nil {
		return fmt.Errorf("backup parent directory %q unavailable: %w", parentDir, err)
	}
	if !parentInfo.IsDir() {
		return fmt.Errorf("backup parent path %q is not a directory", parentDir)
	}

	if _, err := os.Lstat(cleanPath); err == nil {
		return fmt.Errorf("%w: %s", ErrBackupExists, cleanPath)
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("inspect backup destination %q: %w", cleanPath, err)
	}

	if _, err := database.ExecContext(ctx, "VACUUM INTO ?", cleanPath); err != nil {
		return fmt.Errorf("vacuum into %q: %w", cleanPath, err)
	}

	if err := os.Chmod(cleanPath, 0o640); err != nil {
		return fmt.Errorf("set permissions on backup %q: %w", cleanPath, err)
	}

	return nil
}

// VerifyIntegrity opens a SQLite file in read-only mode (without altering its
// journal mode) and verifies that PRAGMA integrity_check returns exactly "ok".
func VerifyIntegrity(ctx context.Context, dbPath string) error {
	cleanPath, err := validateSnapshotFilePath(dbPath)
	if err != nil {
		return err
	}

	info, err := os.Stat(cleanPath)
	if err != nil {
		return fmt.Errorf("inspect sqlite file %q: %w", cleanPath, err)
	}
	if info.IsDir() {
		return fmt.Errorf("sqlite path %q is a directory", cleanPath)
	}

	snapshotDB, err := sql.Open("sqlite", cleanPath)
	if err != nil {
		return fmt.Errorf("open snapshot %q: %w", cleanPath, err)
	}
	defer func() {
		_ = snapshotDB.Close()
	}()
	snapshotDB.SetMaxOpenConns(1)

	if _, err := snapshotDB.ExecContext(ctx, "PRAGMA query_only = ON;"); err != nil {
		return fmt.Errorf("set read-only pragma on %q: %w", cleanPath, err)
	}

	rows, err := snapshotDB.QueryContext(ctx, "PRAGMA integrity_check;")
	if err != nil {
		return fmt.Errorf("run integrity_check on %q: %w", cleanPath, err)
	}
	defer func() {
		_ = rows.Close()
	}()

	var results []string
	for rows.Next() {
		var line string
		if scanErr := rows.Scan(&line); scanErr != nil {
			return fmt.Errorf("scan integrity_check row: %w", scanErr)
		}
		results = append(results, line)
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate integrity_check rows: %w", err)
	}

	if len(results) != 1 || results[0] != "ok" {
		return fmt.Errorf("integrity_check failed for %q: %s", cleanPath, strings.Join(results, "; "))
	}

	return nil
}

func validateSnapshotFilePath(raw string) (string, error) {
	if strings.ContainsRune(raw, '\x00') {
		return "", fmt.Errorf("sqlite file path must not contain NUL bytes")
	}
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", fmt.Errorf("sqlite file path must not be empty")
	}
	if trimmed == ":memory:" || strings.HasPrefix(trimmed, "file:") {
		return "", fmt.Errorf("sqlite file path must be a regular filesystem path, not %q", trimmed)
	}
	cleanPath := filepath.Clean(trimmed)
	base := filepath.Base(cleanPath)
	if cleanPath == "." || base == "." || base == ".." || base == string(filepath.Separator) {
		return "", fmt.Errorf("sqlite file path %q must include a filename", raw)
	}
	return cleanPath, nil
}
