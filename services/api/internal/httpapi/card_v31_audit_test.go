package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/cardrooms"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func TestV31Cribbage4pPartnershipWinAndStatsSQLAllowlist(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "v31-audit-http.db"))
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

	u0, err := store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject: "v31-u0", Email: testAdminEmail, EmailVerified: true, DisplayName: "Alice",
	}, testAdminEmail, "ua")
	if err != nil {
		t.Fatalf("u0 login: %v", err)
	}
	_, _ = store.UpsertPreapprovedEmail(ctx, "partner@family.example", false, u0.User.ID)
	u2, err := store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject: "v31-u2", Email: "partner@family.example", EmailVerified: true, DisplayName: "Carol",
	}, testAdminEmail, "ua")
	if err != nil {
		t.Fatalf("u2 login: %v", err)
	}

	cardMgr := cardrooms.NewManager(cardrooms.ManagerOptions{
		ReconnectGrace: 60 * time.Second,
		TakeoverGrace:  -1,
		Now:            nowFn,
	})
	defer cardMgr.Close()

	cfg := config.Config{PublicBaseURL: "http://example.test", CookieSecure: false}
	srv := httptest.NewServer(NewHandler(Dependencies{DB: database, Config: cfg, CardRooms: cardMgr, Now: nowFn}))
	defer srv.Close()

	// 1. 4-player (2v2) Cribbage win with WinnerSeats=[0,2] must record games_won=1, games_tied=0.
	cstats := cardStatsStoreForTest(t, database, nowFn)
	recordOnlineCardMatch(cstats, slog.Default(), cardrooms.MatchFinishedEvent{
		GameID:  "cribbage",
		MatchID: "room:CRIB4P:1",
		Seats: []cardrooms.SeatSlot{
			{Index: 0, Kind: cards.SeatHuman, UserID: u0.User.ID},
			{Index: 1, Kind: cards.SeatCPU},
			{Index: 2, Kind: cards.SeatHuman, UserID: u2.User.ID},
			{Index: 3, Kind: cards.SeatCPU},
		},
		Summary: json.RawMessage(`{"winnerLane":0,"winnerSeats":[0,2],"scores":[121,95],"targetScore":121,"skunk":false,"doubleSkunk":false}`),
	})
	board, err := cstats.Leaderboard(ctx, "cribbage")
	if err != nil {
		t.Fatalf("Leaderboard(cribbage): %v", err)
	}
	foundUsers := 0
	for _, row := range board {
		if row.UserID == u0.User.ID || row.UserID == u2.User.ID {
			foundUsers++
			if row.GamesWon != 1 || row.GamesTied != 0 {
				t.Fatalf("expected 4p cribbage winner to have won=1 tied=0, got %+v", row)
			}
		}
	}
	if foundUsers != 2 {
		t.Fatalf("expected both 4p cribbage winners in leaderboard, found %d (%+v)", foundUsers, board)
	}

	// 2. Win-only v3.1.0 highlights must be rejected when won=false.
	for _, tc := range []struct {
		gameID string
		hlKey  string
	}{
		{"connectfour", "fourInARowWins"},
		{"cribbage", "skunks"},
		{"cribbage", "doubleSkunks"},
	} {
		body, _ := json.Marshal(map[string]any{
			"matchId":    "audit-bad-" + tc.hlKey,
			"gameId":     tc.gameID,
			"won":        false,
			"highlights": map[string]int{tc.hlKey: 1},
		})
		req, _ := http.NewRequest(http.MethodPost, srv.URL+"/api/v1/card-stats/record", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", cfg.PublicBaseURL)
		req.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: u0.Token})
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("record %s: %v", tc.hlKey, err)
		}
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusBadRequest {
			t.Fatalf("expected 400 for %s with won=false, got %d", tc.hlKey, resp.StatusCode)
		}
	}

	// 3. Leaderboard allowlist accepts 'board' and rejects SQLi/invalid gameId.
	for _, tc := range []struct {
		gameID string
		want   int
	}{
		{"board", http.StatusOK},
		{"cribbage", http.StatusOK},
		{"rummy500", http.StatusOK},
		{"connectfour", http.StatusOK},
		{"checkers", http.StatusOK},
		{"reversi", http.StatusOK},
		{"mancala", http.StatusOK},
		{"backgammon", http.StatusOK},
		{"chess", http.StatusOK},
		{"cribbage' OR 1=1--", http.StatusBadRequest},
		{"unknown_game", http.StatusBadRequest},
	} {
		req, _ := http.NewRequest(http.MethodGet, srv.URL+"/api/v1/leaderboards/cards?gameId="+url.QueryEscape(tc.gameID), nil)
		req.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: u0.Token})
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("leaderboard %q: %v", tc.gameID, err)
		}
		_ = resp.Body.Close()
		if resp.StatusCode != tc.want {
			t.Fatalf("leaderboard gameId=%q: got %d, want %d", tc.gameID, resp.StatusCode, tc.want)
		}
	}
}
