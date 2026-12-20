package httpapi

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/sudoku"
	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
	"github.com/gemcdaniel/hearthside/services/api/internal/leaderboards"
	"github.com/gemcdaniel/hearthside/services/api/internal/puzzles"
	cloudsync "github.com/gemcdaniel/hearthside/services/api/internal/sync"
)

type syncLogBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (s *syncLogBuffer) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.buf.Write(p)
}

func (s *syncLogBuffer) String() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.buf.String()
}

type loadProfileClient struct {
	profileID string
	cookie    *http.Cookie
	index     int
}

type loadWorkerResult struct {
	durations []time.Duration
	failures  []string
}

func TestFamilyScaleConcurrentLoad(t *testing.T) {
	const (
		householdCount    = 4
		profilesPerHouse  = 5
		requestsPerClient = 25
		expectedTotalReqs = householdCount * profilesPerHouse * requestsPerClient
		dailyDateYYYYMMDD = "2026-12-12"
	)

	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "load-test.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	t.Cleanup(func() {
		_ = database.Close()
	})
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate failed: %v", err)
	}

	fixedNow := time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return fixedNow }

	var logSink syncLogBuffer
	logger := slog.New(slog.NewJSONHandler(&logSink, &slog.HandlerOptions{
		Level: slog.LevelWarn,
	}))

	puzzleCfg := config.PuzzleConfig{
		SchedulerEnabled:   false,
		PoolTarget:         10,
		PoolLowWater:       2,
		PoolMaxTotal:       50,
		DailyLookaheadDays: 0,
	}
	puzzleSvc := puzzles.NewService(database, puzzleCfg, logger, nowFn)
	syncSvc := cloudsync.NewService(database, nowFn)
	lbSvc := leaderboards.NewService(database, puzzleSvc, nowFn)

	// Pre-populate daily and bank puzzles before timing concurrent client traffic.
	dailyAll, err := puzzleSvc.GetDailyAll(ctx, dailyDateYYYYMMDD)
	if err != nil {
		t.Fatalf("GetDailyAll failed: %v", err)
	}
	bankPuzzles := make([]puzzles.Puzzle, 0, 4)
	bankDifficulties := []sudoku.Difficulty{
		sudoku.DifficultyEasy,
		sudoku.DifficultyMedium,
		sudoku.DifficultyHard,
		sudoku.DifficultyMedium,
	}
	for i, diff := range bankDifficulties {
		gen, genErr := sudoku.Generate(uint64(2000001+i), diff)
		if genErr != nil {
			t.Fatalf("sudoku.Generate(%d) failed: %v", i, genErr)
		}
		techJSON, _ := json.Marshal(gen.TechniquesRequired)
		if _, insErr := database.ExecContext(ctx, `
			INSERT INTO puzzles (id, game_id, kind, difficulty, seed, engine_version, clues, solution, techniques_required, created_at)
			VALUES (?, 'sudoku', 'bank', ?, ?, ?, ?, ?, ?, ?)
		`, gen.ID, string(gen.Difficulty), int64(gen.Seed), gen.EngineVersion, gen.Clues, gen.Solution, string(techJSON), "2026-12-12T10:00:00.000Z"); insErr != nil {
			t.Fatalf("insert bank puzzle %d failed: %v", i, insErr)
		}
		bankPuzzles = append(bankPuzzles, puzzles.Puzzle{
			ID:         gen.ID,
			Difficulty: gen.Difficulty,
			Solution:   gen.Solution,
		})
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen failed: %v", err)
	}
	baseURL := "http://" + ln.Addr().String()

	cfg := config.Config{
		Addr:             ln.Addr().String(),
		PublicBaseURL:    baseURL,
		CookieSecure:     false,
		LogLevel:         slog.LevelWarn,
		RateLimitEnabled: false,
		Puzzles:          puzzleCfg,
	}
	handler := NewHandler(Dependencies{
		DB:           database,
		Logger:       logger,
		Config:       cfg,
		Puzzles:      puzzleSvc,
		Sync:         syncSvc,
		Leaderboards: lbSvc,
		Now:          nowFn,
	})

	srv := &httptest.Server{
		Listener: ln,
		Config:   &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second},
	}
	srv.Start()
	t.Cleanup(srv.Close)

	httpClient := &http.Client{
		Timeout: 5 * time.Second,
		Transport: &http.Transport{
			MaxIdleConns:        64,
			MaxIdleConnsPerHost: 32,
		},
	}
	t.Cleanup(httpClient.CloseIdleConnections)

	clients := seedFamilyLoadClients(t, database, nowFn, householdCount*profilesPerHouse)
	if len(clients) != householdCount*profilesPerHouse {
		t.Fatalf("seeded %d clients, want %d", len(clients), householdCount*profilesPerHouse)
	}

	results := make([]loadWorkerResult, len(clients))
	startGate := make(chan struct{})
	var wg sync.WaitGroup

	for i, clientCfg := range clients {
		wg.Add(1)
		go func(idx int, wc loadProfileClient) {
			defer wg.Done()
			<-startGate

			workerRes := loadWorkerResult{
				durations: make([]time.Duration, 0, requestsPerClient),
			}
			var saveRevision int64

			for step := 0; step < requestsPerClient; step++ {
				method, path, payload, wantStatuses := buildLoadRequest(
					wc,
					step,
					&saveRevision,
					dailyDateYYYYMMDD,
					dailyAll.Easy,
					bankPuzzles,
				)

				reqStart := time.Now()
				status, bodyStr, reqErr := sendLoadRequest(httpClient, baseURL, wc.cookie, method, path, payload)
				elapsed := time.Since(reqStart)
				workerRes.durations = append(workerRes.durations, elapsed)

				if reqErr != nil {
					workerRes.failures = append(workerRes.failures, fmt.Sprintf("worker=%d step=%d %s %s err=%v", idx, step, method, path, reqErr))
					continue
				}
				if strings.Contains(bodyStr, "SQLITE_BUSY") || strings.Contains(bodyStr, "database is locked") {
					workerRes.failures = append(workerRes.failures, fmt.Sprintf("worker=%d step=%d %s %s SQLITE_BUSY body=%s", idx, step, method, path, bodyStr))
					continue
				}
				if status >= 500 || !slices.Contains(wantStatuses, status) {
					workerRes.failures = append(workerRes.failures, fmt.Sprintf("worker=%d step=%d %s %s status=%d want=%v body=%s", idx, step, method, path, status, wantStatuses, bodyStr))
					continue
				}
				if method == http.MethodPut && strings.Contains(path, "/saves/sudoku/standard-medium") {
					saveRevision++
				}
			}

			results[idx] = workerRes
		}(i, clientCfg)
	}

	close(startGate)
	wg.Wait()

	allDurations := make([]time.Duration, 0, expectedTotalReqs)
	var allFailures []string
	for _, r := range results {
		allDurations = append(allDurations, r.durations...)
		allFailures = append(allFailures, r.failures...)
	}

	if len(allDurations) != expectedTotalReqs {
		t.Fatalf("recorded %d request durations, want %d", len(allDurations), expectedTotalReqs)
	}
	if len(allFailures) > 0 {
		t.Fatalf("concurrent load failures (%d): %s", len(allFailures), strings.Join(allFailures[:min(len(allFailures), 10)], "; "))
	}

	logged := logSink.String()
	if strings.Contains(logged, "SQLITE_BUSY") || strings.Contains(logged, "database is locked") {
		t.Fatalf("detected SQLITE_BUSY in server logs: %s", logged)
	}

	slices.Sort(allDurations)
	p50 := percentileDuration(allDurations, 50)
	p95 := percentileDuration(allDurations, 95)
	p99 := percentileDuration(allDurations, 99)
	maxDur := allDurations[len(allDurations)-1]
	t.Logf("20-client load (%d reqs): p50=%s p95=%s p99=%s max=%s", len(allDurations), p50, p95, p99, maxDur)

	if p95 >= loadTestMaxP95 {
		t.Fatalf("p95 latency %s exceeded threshold %s (p50=%s p99=%s max=%s)", p95, loadTestMaxP95, p50, p99, maxDur)
	}
}

func seedFamilyLoadClients(
	t *testing.T,
	database *sql.DB,
	nowFn func() time.Time,
	totalClients int,
) []loadProfileClient {
	t.Helper()
	ctx := context.Background()
	store := auth.NewStore(database, nowFn)
	out := make([]loadProfileClient, 0, totalClients)

	const adminEmail = "adult0@example.com"
	for i := range totalClients {
		email := fmt.Sprintf("adult%d@example.com", i)
		if i > 0 {
			if _, err := store.UpsertPreapprovedEmail(ctx, email, i%2 == 0, "load-seed"); err != nil {
				t.Fatalf("preapprove %s: %v", email, err)
			}
		}
		res, err := store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
			Subject:       fmt.Sprintf("sub-load-%d", i),
			Email:         email,
			EmailVerified: true,
			DisplayName:   fmt.Sprintf("Player %d", i),
		}, adminEmail, "load-ua")
		if err != nil {
			t.Fatalf("login %s: %v", email, err)
		}
		out = append(out, loadProfileClient{
			profileID: res.User.ID,
			cookie:    &http.Cookie{Name: auth.SessionCookieName, Value: res.Token},
			index:     i,
		})
	}
	return out
}

func buildLoadRequest(
	wc loadProfileClient,
	step int,
	saveRevision *int64,
	dailyDate string,
	dailyEasy puzzles.Puzzle,
	bankPuzzles []puzzles.Puzzle,
) (string, string, any, []int) {
	switch step % 6 {
	case 0:
		return http.MethodGet,
			"/api/v1/puzzles/daily?date=" + dailyDate + "&difficulty=easy",
			nil,
			[]int{http.StatusOK}
	case 1:
		return http.MethodPut,
			"/api/v1/sync/me/saves/sudoku/standard-medium",
			map[string]any{
				"schemaVersion":   1,
				"baseRevision":    *saveRevision,
				"puzzleId":        bankPuzzles[1].ID,
				"completed":       false,
				"elapsedMs":       (step + 1) * 2000,
				"filledCells":     min(step+5, 81),
				"payload":         map[string]any{"step": step, "notes": []int{1, 4, 7}},
				"clientUpdatedAt": fmt.Sprintf("2026-12-12T11:%02d:%02dZ", step%60, wc.index%60),
			},
			[]int{http.StatusOK}
	case 2:
		puzzle := bankPuzzles[step%len(bankPuzzles)]
		status := "started"
		var completedAt string
		if step >= 12 {
			status = "completed"
			completedAt = fmt.Sprintf("2026-12-12T11:%02d:30Z", step%60)
		}
		record := map[string]any{
			"gameId":     "sudoku",
			"puzzleId":   puzzle.ID,
			"difficulty": string(puzzle.Difficulty),
			"mode":       "standard",
			"status":     status,
			"elapsedMs":  25000 + wc.index*500 + step*250,
			"hintsUsed":  step % 2,
			"startedAt":  "2026-12-12T10:30:00Z",
		}
		if completedAt != "" {
			record["completedAt"] = completedAt
		}
		return http.MethodPost,
			"/api/v1/sync/me/records/batch",
			map[string]any{"records": []map[string]any{record}},
			[]int{http.StatusOK}
	case 3:
		if step < 6 {
			return http.MethodPost,
				"/api/v1/leaderboards/submissions",
				map[string]any{
					"gameId":       "sudoku",
					"puzzleId":     dailyEasy.ID,
					"mode":         "daily",
					"dailyDate":    dailyDate,
					"solutionGrid": dailyEasy.Solution,
					"elapsedMs":    30_000 + wc.index*1000,
					"hintsUsed":    wc.index % 3,
					"completedAt":  "2026-12-12T11:55:00Z",
				},
				[]int{http.StatusCreated, http.StatusOK}
		}
		bank := bankPuzzles[(step/6)%len(bankPuzzles)]
		return http.MethodPost,
			"/api/v1/leaderboards/submissions",
			map[string]any{
				"gameId":       "sudoku",
				"puzzleId":     bank.ID,
				"mode":         "standard",
				"solutionGrid": bank.Solution,
				"elapsedMs":    45_000 + wc.index*1000 + step*100,
				"hintsUsed":    0,
				"completedAt":  "2026-12-12T11:56:00Z",
			},
			[]int{http.StatusCreated, http.StatusOK}
	case 4:
		return http.MethodGet,
			"/api/v1/leaderboards/daily?date=" + dailyDate + "&difficulty=easy",
			nil,
			[]int{http.StatusOK}
	default:
		return http.MethodGet,
			"/api/v1/leaderboards/daily-summary?date=" + dailyDate,
			nil,
			[]int{http.StatusOK}
	}
}

func sendLoadRequest(
	client *http.Client,
	baseURL string,
	cookie *http.Cookie,
	method string,
	path string,
	body any,
) (int, string, error) {
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return 0, "", err
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, baseURL+path, reader)
	if err != nil {
		return 0, "", err
	}
	if method != http.MethodGet && method != http.MethodHead && method != http.MethodOptions {
		req.Header.Set("Origin", baseURL)
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
	}
	if cookie != nil {
		req.AddCookie(cookie)
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, "", err
	}
	defer func() {
		_ = resp.Body.Close()
	}()
	rawBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return resp.StatusCode, "", err
	}
	return resp.StatusCode, string(rawBody), nil
}

func percentileDuration(sorted []time.Duration, pct int) time.Duration {
	if len(sorted) == 0 {
		return 0
	}
	idx := (pct*len(sorted) + 99) / 100
	if idx > 0 {
		idx--
	}
	if idx >= len(sorted) {
		idx = len(sorted) - 1
	}
	return sorted[idx]
}
