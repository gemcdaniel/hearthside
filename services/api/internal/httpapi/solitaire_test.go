package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/cardstats"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func TestSolitaireEndpoints(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "solitaire-http.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	now := time.Date(2026, 12, 28, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	store := auth.NewStore(database, nowFn)

	loginRes, err := store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject: "sol-u1", Email: testAdminEmail, EmailVerified: true, DisplayName: "Alice",
	}, testAdminEmail, "ua")
	if err != nil {
		t.Fatalf("login: %v", err)
	}
	cookie := &http.Cookie{Name: auth.SessionCookieName, Value: loginRes.Token}

	cfg := config.Config{PublicBaseURL: "http://example.test", CookieSecure: false}
	srv := httptest.NewServer(NewHandler(Dependencies{DB: database, Config: cfg, Now: nowFn}))
	defer srv.Close()

	// Unauthenticated requests -> 401.
	for _, path := range []string{"/api/v1/solitaire/stats", "/api/v1/leaderboards/solitaire/daily"} {
		resp, err := http.Get(srv.URL + path)
		if err != nil {
			t.Fatalf("GET %s: %v", path, err)
		}
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusUnauthorized {
			t.Fatalf("GET %s unauth status=%d, want 401", path, resp.StatusCode)
		}
	}

	// Reserved room: prefix rejected -> 400.
	badBody, _ := json.Marshal(map[string]any{
		"matchId": "room:123", "drawCount": 1, "scoringMode": "standard", "won": true, "moves": 10, "score": 100, "elapsedMs": 5000,
	})
	badReq, _ := http.NewRequest(http.MethodPost, srv.URL+"/api/v1/solitaire/record", bytes.NewReader(badBody))
	badReq.Header.Set("Content-Type", "application/json")
	badReq.Header.Set("Origin", "http://example.test")
	badReq.AddCookie(cookie)
	badResp, err := http.DefaultClient.Do(badReq)
	if err != nil {
		t.Fatalf("POST bad: %v", err)
	}
	_ = badResp.Body.Close()
	if badResp.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 for room: prefix, got %d", badResp.StatusCode)
	}

	// Record valid Daily Solitaire win.
	goodBody, _ := json.Marshal(map[string]any{
		"matchId": "sol-daily-2026-12-28-1", "dailyDate": "2026-12-28",
		"drawCount": 1, "scoringMode": "standard", "won": true, "moves": 104, "score": 525, "elapsedMs": 140000, "autoComplete": true,
	})
	req, _ := http.NewRequest(http.MethodPost, srv.URL+"/api/v1/solitaire/record", bytes.NewReader(goodBody))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://example.test")
	req.AddCookie(cookie)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("POST good: %v", err)
	}
	var recOut cardstats.SolitaireRecordResult
	if err := json.NewDecoder(resp.Body).Decode(&recOut); err != nil {
		_ = resp.Body.Close()
		t.Fatalf("decode record: %v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK || !recOut.Recorded || recOut.Stats.Wins != 1 {
		t.Fatalf("POST good status=%d out=%+v", resp.StatusCode, recOut)
	}

	// GET stats.
	sReq, _ := http.NewRequest(http.MethodGet, srv.URL+"/api/v1/solitaire/stats?date=2026-12-28", nil)
	sReq.AddCookie(cookie)
	sResp, err := http.DefaultClient.Do(sReq)
	if err != nil {
		t.Fatalf("GET stats: %v", err)
	}
	var statsOut cardstats.SolitaireUserStats
	_ = json.NewDecoder(sResp.Body).Decode(&statsOut)
	_ = sResp.Body.Close()
	if sResp.StatusCode != http.StatusOK || !statsOut.DailySolved || statsOut.HighScore != 525 {
		t.Fatalf("GET stats status=%d out=%+v", sResp.StatusCode, statsOut)
	}

	// GET daily leaderboard.
	lReq, _ := http.NewRequest(http.MethodGet, srv.URL+"/api/v1/leaderboards/solitaire/daily?date=2026-12-28", nil)
	lReq.AddCookie(cookie)
	lResp, err := http.DefaultClient.Do(lReq)
	if err != nil {
		t.Fatalf("GET daily leaderboard: %v", err)
	}
	var lbOut struct {
		DailyDate string                          `json:"dailyDate"`
		Entries   []cardstats.SolitaireDailyEntry `json:"entries"`
	}
	_ = json.NewDecoder(lResp.Body).Decode(&lbOut)
	_ = lResp.Body.Close()
	if lResp.StatusCode != http.StatusOK || len(lbOut.Entries) != 1 || lbOut.Entries[0].Score != 525 {
		t.Fatalf("GET daily lb status=%d out=%+v", lResp.StatusCode, lbOut)
	}
}
