package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/sudoku"
	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func TestRateLimitAuthAndStandardTiers(t *testing.T) {
	now := time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)
	var mu sync.Mutex
	nowFn := func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		return now
	}

	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "ratelimit.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() {
		_ = database.Close()
	})
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	webDir := setupStaticWebDir(t)
	handler := NewHandler(Dependencies{
		DB: database,
		Config: config.Config{
			Addr:             config.DefaultAddr,
			PublicBaseURL:    testPublicBaseURL,
			CookieSecure:     false,
			WebDir:           webDir,
			TrustedProxies:   config.DefaultTrustedProxyPrefixes(),
			RateLimitEnabled: true,
		},
		Now: nowFn,
	})

	const clientA = "198.51.100.10:40001"
	const clientB = "198.51.100.11:40002"

	// 1. Auth tier allows burst of 20 requests, then rejects the 21st with 429 + Retry-After.
	for i := range authBurst {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(`{}`))
		req.RemoteAddr = clientA
		req.Header.Set("Origin", testPublicBaseURL)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code == http.StatusTooManyRequests {
			t.Fatalf("auth request %d unexpectedly rate-limited", i+1)
		}
	}

	limitedReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(`{}`))
	limitedReq.RemoteAddr = clientA
	limitedReq.Header.Set("Origin", testPublicBaseURL)
	limitedReq.Header.Set("Content-Type", "application/json")
	limitedRec := httptest.NewRecorder()
	handler.ServeHTTP(limitedRec, limitedReq)

	if limitedRec.Code != http.StatusTooManyRequests {
		t.Fatalf("21st auth request status = %d, want 429 (%s)", limitedRec.Code, limitedRec.Body.String())
	}
	retryAfter := limitedRec.Header().Get("Retry-After")
	retrySecs, err := strconv.Atoi(retryAfter)
	if err != nil || retrySecs < 1 {
		t.Fatalf("Retry-After = %q, want integer >= 1", retryAfter)
	}
	var errResp ErrorResponse
	if err := json.NewDecoder(limitedRec.Body).Decode(&errResp); err != nil {
		t.Fatalf("decode 429 body: %v", err)
	}
	if errResp.Error.Code != "rate_limited" {
		t.Fatalf("error code = %q, want rate_limited", errResp.Error.Code)
	}

	// 2. Separate client IP keeps its own independent auth bucket.
	otherReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(`{}`))
	otherReq.RemoteAddr = clientB
	otherReq.Header.Set("Origin", testPublicBaseURL)
	otherReq.Header.Set("Content-Type", "application/json")
	otherRec := httptest.NewRecorder()
	handler.ServeHTTP(otherRec, otherReq)
	if otherRec.Code == http.StatusTooManyRequests {
		t.Fatalf("separate IP should not be rate-limited")
	}

	// 3. Advancing the clock refills tokens cleanly (10 req/min = 1 token per 6s).
	mu.Lock()
	now = now.Add(6 * time.Second)
	mu.Unlock()

	refilledReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(`{}`))
	refilledReq.RemoteAddr = clientA
	refilledReq.Header.Set("Origin", testPublicBaseURL)
	refilledReq.Header.Set("Content-Type", "application/json")
	refilledRec := httptest.NewRecorder()
	handler.ServeHTTP(refilledRec, refilledReq)
	if refilledRec.Code == http.StatusTooManyRequests {
		t.Fatalf("expected token refill after 6s, still got 429")
	}

	// 4. Standard API tier uses its own 40-burst bucket even when auth bucket for clientA is empty.
	for i := range standardBurst {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/sync/profiles/p1", nil)
		req.RemoteAddr = clientA
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code == http.StatusTooManyRequests {
			t.Fatalf("standard request %d unexpectedly rate-limited", i+1)
		}
	}
	stdLimitedReq := httptest.NewRequest(http.MethodGet, "/api/v1/sync/profiles/p1", nil)
	stdLimitedReq.RemoteAddr = clientA
	stdLimitedRec := httptest.NewRecorder()
	handler.ServeHTTP(stdLimitedRec, stdLimitedReq)
	if stdLimitedRec.Code != http.StatusTooManyRequests {
		t.Fatalf("41st standard request status = %d, want 429", stdLimitedRec.Code)
	}

	// 5. /api/v1/healthz and static PWA assets are strictly exempt even when both API buckets are exhausted.
	for range 10 {
		hReq := httptest.NewRequest(http.MethodGet, "/api/v1/healthz", nil)
		hReq.RemoteAddr = clientA
		hRec := httptest.NewRecorder()
		handler.ServeHTTP(hRec, hReq)
		if hRec.Code != http.StatusOK {
			t.Fatalf("healthz status = %d, want 200 (never rate-limited)", hRec.Code)
		}

		sReq := httptest.NewRequest(http.MethodGet, "/wasm/sudoku-go.wasm", nil)
		sReq.RemoteAddr = clientA
		sRec := httptest.NewRecorder()
		handler.ServeHTTP(sRec, sReq)
		if sRec.Code != http.StatusOK {
			t.Fatalf("static asset status = %d, want 200 (never rate-limited)", sRec.Code)
		}
	}
}

func TestRateLimiterEvictionAndBounds(t *testing.T) {
	now := time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)
	rl := NewRateLimiter(10, 5, func() time.Time { return now })
	rl.maxBuckets = 4
	rl.staleAfter = 30 * time.Second
	rl.cleanupEvery = 10 * time.Second

	for i := range 6 {
		now = now.Add(time.Second)
		allowed, _ := rl.Allow(fmt.Sprintf("client-%d", i))
		if !allowed {
			t.Fatalf("first request for client-%d should be allowed", i)
		}
	}
	if count := rl.bucketCount(); count > rl.maxBuckets {
		t.Fatalf("bucket count = %d, exceeds maxBuckets=%d", count, rl.maxBuckets)
	}

	// Advancing past staleAfter sweeps idle buckets cleanly.
	now = now.Add(time.Minute)
	if allowed, _ := rl.Allow("fresh-client"); !allowed {
		t.Fatalf("fresh-client should be allowed")
	}
	if count := rl.bucketCount(); count != 1 {
		t.Fatalf("expected stale sweep to leave 1 active bucket, got %d", count)
	}
}

func TestTrustedProxyClientIPExtraction(t *testing.T) {
	now := time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)
	handler := NewHandler(Dependencies{
		Config: config.Config{
			Addr:             config.DefaultAddr,
			PublicBaseURL:    testPublicBaseURL,
			CookieSecure:     false,
			TrustedProxies:   config.DefaultTrustedProxyPrefixes(),
			RateLimitEnabled: true,
		},
		Now: func() time.Time { return now },
	})

	// 1. Untrusted peer cannot bypass rate limiting by spoofing X-Forwarded-For or X-Real-IP.
	for i := range authBurst {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(`{}`))
		req.RemoteAddr = "198.51.100.55:12345"
		req.Header.Set("Origin", testPublicBaseURL)
		req.Header.Set("X-Forwarded-For", fmt.Sprintf("203.0.113.%d", i+1))
		req.Header.Set("X-Real-IP", fmt.Sprintf("203.0.113.%d", i+100))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code == http.StatusTooManyRequests {
			t.Fatalf("untrusted peer request %d unexpectedly rate-limited", i+1)
		}
	}

	spoofedReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(`{}`))
	spoofedReq.RemoteAddr = "198.51.100.55:54321"
	spoofedReq.Header.Set("Origin", testPublicBaseURL)
	spoofedReq.Header.Set("X-Forwarded-For", "203.0.113.250")
	spoofedReq.Header.Set("X-Real-IP", "203.0.113.251")
	spoofedRec := httptest.NewRecorder()
	handler.ServeHTTP(spoofedRec, spoofedReq)
	if spoofedRec.Code != http.StatusTooManyRequests {
		t.Fatalf("expected untrusted peer to be rate-limited despite spoofed headers, got %d", spoofedRec.Code)
	}

	// 2. Trusted Docker bridge / Traefik proxy honors rightmost untrusted X-Forwarded-For hop.
	rTrusted := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	rTrusted.RemoteAddr = "172.18.0.2:44000"
	rTrusted.Header.Set("X-Forwarded-For", "198.51.100.1, 203.0.113.9, 10.0.0.5")
	if got := extractClientIP(rTrusted, config.DefaultTrustedProxyPrefixes()); got != "203.0.113.9" {
		t.Fatalf("extractClientIP XFF = %q, want 203.0.113.9", got)
	}

	// 3. Trusted proxy without XFF falls back to valid X-Real-IP.
	rRealIP := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	rRealIP.RemoteAddr = "127.0.0.1:44000"
	rRealIP.Header.Set("X-Real-IP", "203.0.113.42")
	if got := extractClientIP(rRealIP, config.DefaultTrustedProxyPrefixes()); got != "203.0.113.42" {
		t.Fatalf("extractClientIP X-Real-IP = %q, want 203.0.113.42", got)
	}

	// 4. Malformed X-Forwarded-For from trusted proxy falls back safely to peer IP.
	rBadXFF := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	rBadXFF.RemoteAddr = "[::ffff:172.18.0.3]:44000"
	rBadXFF.Header.Set("X-Forwarded-For", "203.0.113.9, not-an-ip")
	if got := extractClientIP(rBadXFF, config.DefaultTrustedProxyPrefixes()); got != "172.18.0.3" {
		t.Fatalf("extractClientIP malformed XFF = %q, want 172.18.0.3", got)
	}
}

func TestSecurityHeadersAndConditionalHSTS(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "headers.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() {
		_ = database.Close()
	})
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}
	webDir := setupStaticWebDir(t)

	for _, cookieSecure := range []bool{false, true} {
		handler := NewHandler(Dependencies{
			DB: database,
			Config: config.Config{
				Addr:             config.DefaultAddr,
				PublicBaseURL:    testPublicBaseURL,
				CookieSecure:     cookieSecure,
				WebDir:           webDir,
				TrustedProxies:   config.DefaultTrustedProxyPrefixes(),
				RateLimitEnabled: true,
			},
		})

		for _, path := range []string{"/api/v1/healthz", "/"} {
			req := httptest.NewRequest(http.MethodGet, path, nil)
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)

			if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
				t.Fatalf("path=%s secure=%v X-Content-Type-Options=%q", path, cookieSecure, got)
			}
			if got := rec.Header().Get("X-Frame-Options"); got != "DENY" {
				t.Fatalf("path=%s secure=%v X-Frame-Options=%q", path, cookieSecure, got)
			}
			if got := rec.Header().Get("Referrer-Policy"); got != "strict-origin-when-cross-origin" {
				t.Fatalf("path=%s secure=%v Referrer-Policy=%q", path, cookieSecure, got)
			}
			if got := rec.Header().Get("Permissions-Policy"); got != PermissionsPolicy {
				t.Fatalf("path=%s secure=%v Permissions-Policy=%q", path, cookieSecure, got)
			}
			csp := rec.Header().Get("Content-Security-Policy")
			if !strings.Contains(csp, "script-src 'self' 'wasm-unsafe-eval'") || !strings.Contains(csp, "worker-src 'self'") || !strings.Contains(csp, "font-src 'self' data:") {
				t.Fatalf("path=%s secure=%v unexpected CSP=%q", path, cookieSecure, csp)
			}
			hsts := rec.Header().Get("Strict-Transport-Security")
			if cookieSecure && hsts == "" {
				t.Fatalf("expected HSTS header when CookieSecure=true")
			}
			if !cookieSecure && hsts != "" {
				t.Fatalf("expected no HSTS header when CookieSecure=false, got %q", hsts)
			}
		}
	}
}

func TestPIIFreeLogAudit(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "pii-audit.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() {
		_ = database.Close()
	})
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	now := time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)
	var logBuf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logBuf, &slog.HandlerOptions{Level: slog.LevelDebug}))

	handler := NewHandler(Dependencies{
		DB:     database,
		Logger: logger,
		Config: config.Config{
			Addr:             config.DefaultAddr,
			PublicBaseURL:    testPublicBaseURL,
			CookieSecure:     false,
			LogLevel:         slog.LevelDebug,
			BootstrapToken:   "CanaryBootstrapToken999",
			TrustedProxies:   config.DefaultTrustedProxyPrefixes(),
			RateLimitEnabled: true,
		},
		Now: func() time.Time { return now },
	})
	env := &testAPIEnv{
		handler: handler,
		logBuf:  &logBuf,
		now:     &now,
	}

	const (
		canaryEmail         = "canary-secret-email@example.com"
		canaryPassword      = "CanaryPass123!"
		canaryHousehold     = "CanaryOakwoodFamily"
		canaryDisplayName   = "CanaryPlayerName"
		canaryInviteEmail   = "canary-invited-person@example.com"
		canaryQueryEmail    = "canary-query-leak@example.com"
		canaryWrongPassword = "CanaryWrongPassword789!"
	)

	// 1. Bootstrap household owner
	bootRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/bootstrap", map[string]string{
		"householdName":  canaryHousehold,
		"displayName":    canaryDisplayName,
		"email":          canaryEmail,
		"password":       canaryPassword,
		"bootstrapToken": "CanaryBootstrapToken999",
	}, nil, nil)
	if bootRec.Code != http.StatusCreated {
		t.Fatalf("bootstrap = %d (%s)", bootRec.Code, bootRec.Body.String())
	}
	var bootPayload struct {
		Profiles []auth.Profile `json:"profiles"`
	}
	if err := json.NewDecoder(bootRec.Body).Decode(&bootPayload); err != nil {
		t.Fatalf("decode bootstrap: %v", err)
	}
	if len(bootPayload.Profiles) == 0 {
		t.Fatalf("expected profile in bootstrap response")
	}

	// 2. Failed login attempt
	badLogin := env.doJSON(t, http.MethodPost, "/api/v1/auth/login", map[string]string{
		"email":    canaryEmail,
		"password": canaryWrongPassword,
	}, nil, nil)
	if badLogin.Code != http.StatusUnauthorized {
		t.Fatalf("bad login = %d, want 401", badLogin.Code)
	}

	// 3. Successful login + capture session cookie canary
	loginRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/login", map[string]string{
		"email":    canaryEmail,
		"password": canaryPassword,
	}, nil, nil)
	if loginRec.Code != http.StatusOK {
		t.Fatalf("login = %d (%s)", loginRec.Code, loginRec.Body.String())
	}
	sessionCookie := extractSessionCookie(t, loginRec)

	// 4. Create invite + capture invite token canary
	invRec := env.doJSON(t, http.MethodPost, "/api/v1/invites", map[string]string{
		"mode":      "join_household",
		"emailHint": canaryInviteEmail,
	}, sessionCookie, nil)
	if invRec.Code != http.StatusCreated {
		t.Fatalf("create invite = %d (%s)", invRec.Code, invRec.Body.String())
	}
	var invPayload struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(invRec.Body).Decode(&invPayload); err != nil {
		t.Fatalf("decode invite: %v", err)
	}

	// 5. Submit daily leaderboard solution (valid + tampered 422) and query standings
	today := now.Format("2006-01-02")
	dailyRec := env.doJSON(t, http.MethodGet, "/api/v1/puzzles/daily?date="+today+"&difficulty=easy", nil, sessionCookie, nil)
	if dailyRec.Code != http.StatusOK {
		t.Fatalf("get daily = %d (%s)", dailyRec.Code, dailyRec.Body.String())
	}
	var dailyPayload struct {
		Puzzle struct {
			ID string `json:"id"`
		} `json:"puzzle"`
	}
	if err := json.NewDecoder(dailyRec.Body).Decode(&dailyPayload); err != nil {
		t.Fatalf("decode daily: %v", err)
	}

	seed, err := sudoku.DailySeed(today, sudoku.DifficultyEasy, sudoku.Version())
	if err != nil {
		t.Fatalf("sudoku.DailySeed: %v", err)
	}
	genPuzzle, err := sudoku.Generate(seed, sudoku.DifficultyEasy)
	if err != nil {
		t.Fatalf("sudoku.Generate: %v", err)
	}

	subOK := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":    bootPayload.Profiles[0].ID,
		"gameId":       "sudoku",
		"puzzleId":     dailyPayload.Puzzle.ID,
		"mode":         "daily",
		"dailyDate":    today,
		"solutionGrid": genPuzzle.Solution,
		"elapsedMs":    12500,
		"hintsUsed":    0,
	}, sessionCookie, nil)
	if subOK.Code != http.StatusCreated {
		t.Fatalf("valid submission = %d (%s)", subOK.Code, subOK.Body.String())
	}

	subBad := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":    bootPayload.Profiles[0].ID,
		"gameId":       "sudoku",
		"puzzleId":     dailyPayload.Puzzle.ID,
		"mode":         "daily",
		"dailyDate":    today,
		"solutionGrid": strings.Repeat("1", 81),
		"elapsedMs":    12500,
		"hintsUsed":    0,
	}, sessionCookie, nil)
	if subBad.Code != http.StatusUnprocessableEntity {
		t.Fatalf("tampered submission = %d, want 422", subBad.Code)
	}

	// 6. Request with PII in query string
	qRec := env.doJSON(t, http.MethodGet, "/api/v1/healthz?email="+canaryQueryEmail, nil, nil, nil)
	if qRec.Code != http.StatusOK {
		t.Fatalf("healthz = %d", qRec.Code)
	}

	loggedLower := strings.ToLower(logBuf.String())
	if loggedLower == "" {
		t.Fatalf("expected structured slog output, got empty buffer")
	}

	canaries := []string{
		canaryEmail,
		canaryPassword,
		canaryWrongPassword,
		canaryHousehold,
		canaryDisplayName,
		canaryInviteEmail,
		canaryQueryEmail,
		"CanaryBootstrapToken999",
		sessionCookie.Value,
		invPayload.Token,
	}
	for _, canary := range canaries {
		if canary == "" {
			continue
		}
		if strings.Contains(loggedLower, strings.ToLower(canary)) {
			t.Fatalf("PII/secret canary %q leaked into slog output:\n%s", canary, logBuf.String())
		}
	}
}
