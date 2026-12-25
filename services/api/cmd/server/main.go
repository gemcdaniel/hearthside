// Command server runs the Hearthside HTTP API server, SQLite database migrations,
// and operational healthcheck / WAL-safe online backup modes.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/cardrooms"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
	"github.com/gemcdaniel/hearthside/services/api/internal/httpapi"
	"github.com/gemcdaniel/hearthside/services/api/internal/leaderboards"
	"github.com/gemcdaniel/hearthside/services/api/internal/puzzles"
	"github.com/gemcdaniel/hearthside/services/api/internal/rooms"
	cloudsync "github.com/gemcdaniel/hearthside/services/api/internal/sync"
)

const shutdownTimeout = 10 * time.Second

func main() {
	healthcheck := flag.Bool("healthcheck", false, "probe local /api/v1/healthz endpoint and exit")
	backupPath := flag.String("backup", "", "write a consistent online SQLite snapshot to path, verify integrity, and exit")
	flag.Parse()

	if *healthcheck {
		if err := runHealthcheck(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	if *backupPath != "" {
		if err := runBackupCLI(ctx, *backupPath); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}

	if err := run(ctx); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context) error {
	cfg, err := config.Load()
	if err != nil {
		return fmt.Errorf("load config: %w", err)
	}

	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: cfg.LogLevel,
	}))

	database, err := db.Open(ctx, cfg.DBPath)
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	defer func() {
		if closeErr := database.Close(); closeErr != nil {
			logger.Error("close database failed", slog.String("error", closeErr.Error()))
		}
	}()

	if err := db.Migrate(ctx, database); err != nil {
		return fmt.Errorf("migrate database: %w", err)
	}

	puzzleSvc := puzzles.NewService(database, cfg.Puzzles, logger, nil)
	puzzleSvc.Start(ctx)
	defer puzzleSvc.Wait()

	syncSvc := cloudsync.NewService(database, nil)
	leaderboardSvc := leaderboards.NewService(database, puzzleSvc, nil)
	roomMgr := rooms.NewManager(rooms.ManagerOptions{
		Logger: logger,
	})
	defer roomMgr.Close()

	var cardTakeoverGrace time.Duration
	if cfg.CardTakeoverGraceMs < 0 {
		cardTakeoverGrace = -1
	} else if cfg.CardTakeoverGraceMs > 0 {
		cardTakeoverGrace = time.Duration(cfg.CardTakeoverGraceMs) * time.Millisecond
	}
	cardRoomMgr := cardrooms.NewManager(cardrooms.ManagerOptions{
		TakeoverGrace: cardTakeoverGrace,
		Logger:        logger,
	})
	defer cardRoomMgr.Close()

	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           httpapi.NewHandler(httpapi.Dependencies{DB: database, Logger: logger, Config: cfg, Puzzles: puzzleSvc, Sync: syncSvc, Leaderboards: leaderboardSvc, Rooms: roomMgr, CardRooms: cardRoomMgr}),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		logger.Info("hearthside-api listening", slog.String("addr", cfg.Addr), slog.String("version", httpapi.AppVersion))
		if serveErr := srv.ListenAndServe(); serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
			errCh <- serveErr
		}
		close(errCh)
	}()

	select {
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
		defer cancel()
		logger.Info("hearthside-api shutting down")
		roomMgr.Close()
		cardRoomMgr.Close()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			return fmt.Errorf("graceful shutdown: %w", err)
		}
		return <-errCh
	case serveErr := <-errCh:
		return serveErr
	}
}

func runBackupCLI(ctx context.Context, destPath string) error {
	dbPath := config.DefaultDBPath
	if envPath, ok := os.LookupEnv("HEARTHSIDE_DB_PATH"); ok && envPath != "" {
		dbPath = envPath
	}

	level := config.DefaultLogLevel
	if rawLevel, ok := os.LookupEnv("HEARTHSIDE_LOG_LEVEL"); ok && rawLevel != "" {
		parsed, err := config.ParseLogLevel(rawLevel)
		if err != nil {
			return fmt.Errorf("parse HEARTHSIDE_LOG_LEVEL: %w", err)
		}
		level = parsed
	}

	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: level,
	}))
	return runBackup(ctx, dbPath, destPath, logger)
}

func runBackup(ctx context.Context, dbPath, destPath string, logger *slog.Logger) error {
	start := time.Now()

	srcInfo, err := os.Stat(dbPath)
	if err != nil {
		return fmt.Errorf("source database %q unavailable: %w", dbPath, err)
	}
	if srcInfo.IsDir() {
		return fmt.Errorf("source database path %q is a directory", dbPath)
	}

	database, err := db.Open(ctx, dbPath)
	if err != nil {
		return fmt.Errorf("open database %q: %w", dbPath, err)
	}
	defer func() {
		_ = database.Close()
	}()

	if err := db.Backup(ctx, database, destPath); err != nil {
		return fmt.Errorf("backup database: %w", err)
	}

	if err := db.VerifyIntegrity(ctx, destPath); err != nil {
		return fmt.Errorf("verify backup integrity: %w", err)
	}

	destInfo, err := os.Stat(destPath)
	if err != nil {
		return fmt.Errorf("stat backup %q: %w", destPath, err)
	}

	if logger != nil {
		logger.Info(
			"database backup completed",
			slog.String("destination", destPath),
			slog.Int64("sizeBytes", destInfo.Size()),
			slog.Duration("duration", time.Since(start)),
		)
	}

	return nil
}

func runHealthcheck() error {
	addr := config.DefaultAddr
	if envAddr, ok := os.LookupEnv("HEARTHSIDE_ADDR"); ok && envAddr != "" {
		addr = envAddr
	}
	_, port, err := net.SplitHostPort(addr)
	if err != nil || port == "" {
		port = "8080"
	}

	client := &http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get("http://127.0.0.1:" + port + "/api/v1/healthz")
	if err != nil {
		return fmt.Errorf("healthcheck request failed: %w", err)
	}
	defer func() {
		_ = resp.Body.Close()
	}()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("healthcheck returned status %d", resp.StatusCode)
	}
	return nil
}
