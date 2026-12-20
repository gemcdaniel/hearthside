package main

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func TestRunBackupSuccessAndGuards(t *testing.T) {
	ctx := context.Background()
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "hearthside.db")

	database, err := db.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	if err := db.Migrate(ctx, database); err != nil {
		_ = database.Close()
		t.Fatalf("db.Migrate failed: %v", err)
	}
	if _, err := database.ExecContext(ctx, `
		INSERT INTO users (id, email, google_sub, nickname, role, status, is_child, avatar_source, preset_avatar_id, accent, created_at, updated_at)
		VALUES ('u-cli', 'canary@example.com', 'sub-cli', 'CanaryUser', 'admin', 'approved', 0, 'preset', 'fox', 'terracotta', '2026-12-20T00:00:00Z', '2026-12-20T00:00:00Z')
	`); err != nil {
		_ = database.Close()
		t.Fatalf("seed user: %v", err)
	}
	_ = database.Close()

	destPath := filepath.Join(tmpDir, "snap.db")
	var logBuf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logBuf, nil))

	if err := runBackup(ctx, dbPath, destPath, logger); err != nil {
		t.Fatalf("runBackup failed: %v", err)
	}

	if err := db.VerifyIntegrity(ctx, destPath); err != nil {
		t.Fatalf("VerifyIntegrity(destPath) failed: %v", err)
	}

	logged := logBuf.String()
	if !strings.Contains(logged, `"database backup completed"`) || !strings.Contains(logged, `"sizeBytes"`) {
		t.Fatalf("expected structured backup completion log, got: %s", logged)
	}
	if strings.Contains(logged, "CanaryUser") || strings.Contains(logged, "canary@example.com") {
		t.Fatalf("backup log must remain PII-free, got: %s", logged)
	}

	// Refuse overwrite if backup target already exists.
	if err := runBackup(ctx, dbPath, destPath, logger); !errors.Is(err, db.ErrBackupExists) {
		t.Fatalf("expected ErrBackupExists on second runBackup, got %v", err)
	}

	// Refuse missing source database instead of silently creating an empty one.
	missingSrc := filepath.Join(tmpDir, "missing.db")
	if err := runBackup(ctx, missingSrc, filepath.Join(tmpDir, "out.db"), logger); err == nil {
		t.Fatalf("expected error for missing source database")
	}
}
