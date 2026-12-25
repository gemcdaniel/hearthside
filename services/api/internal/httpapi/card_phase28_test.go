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
	"github.com/gemcdaniel/hearthside/services/api/internal/cardrooms"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func TestPhase28OpenRoomsCardStatsAndTakeoverHTTP(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "phase28-http.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	now := time.Date(2026, 12, 25, 18, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	store := auth.NewStore(database, nowFn)

	hostRes, err := store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject: "p28-host", Email: testAdminEmail, EmailVerified: true, DisplayName: "Alice",
	}, testAdminEmail, "ua")
	if err != nil {
		t.Fatalf("host login: %v", err)
	}
	_, _ = store.UpsertPreapprovedEmail(ctx, "bob@family.example", false, hostRes.User.ID)
	bobRes, err := store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject: "p28-bob", Email: "bob@family.example", EmailVerified: true, DisplayName: "Bob",
	}, testAdminEmail, "ua")
	if err != nil {
		t.Fatalf("bob login: %v", err)
	}

	cardMgr := cardrooms.NewManager(cardrooms.ManagerOptions{
		ReconnectGrace: 60 * time.Second,
		TakeoverGrace:  -1, // immediate takeover allowed in test
		BotTurnDelay:   10 * time.Millisecond,
		Now:            nowFn,
	})
	defer cardMgr.Close()

	cfg := config.Config{PublicBaseURL: "http://example.test", CookieSecure: false}
	handler := NewHandler(Dependencies{DB: database, Config: cfg, CardRooms: cardMgr, Now: nowFn})
	srv := httptest.NewServer(handler)
	defer srv.Close()

	// Unauthenticated GET /api/v1/card-rooms/open -> 401.
	resp, err := http.Get(srv.URL + "/api/v1/card-rooms/open")
	if err != nil {
		t.Fatalf("unauth open rooms: %v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unauth open rooms, got %d", resp.StatusCode)
	}

	// Host creates an open Crazy Eights room.
	reqBody, _ := json.Marshal(map[string]any{"gameId": "crazyeights", "seatCount": 3, "options": map[string]any{"targetScore": 100}})
	req, _ := http.NewRequest(http.MethodPost, srv.URL+"/api/v1/card-rooms", bytes.NewReader(reqBody))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", cfg.PublicBaseURL)
	req.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: hostRes.Token})
	createResp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("create room: %v", err)
	}
	var created struct {
		Room cardrooms.RoomSnapshot `json:"room"`
	}
	_ = json.NewDecoder(createResp.Body).Decode(&created)
	_ = createResp.Body.Close()
	if createResp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 create room, got %d", createResp.StatusCode)
	}

	// Authenticated GET /api/v1/card-rooms/open returns the open room.
	openReq, _ := http.NewRequest(http.MethodGet, srv.URL+"/api/v1/card-rooms/open", nil)
	openReq.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: bobRes.Token})
	openResp, err := http.DefaultClient.Do(openReq)
	if err != nil {
		t.Fatalf("get open rooms: %v", err)
	}
	var openData struct {
		Rooms []cardrooms.OpenRoomSummary `json:"rooms"`
	}
	_ = json.NewDecoder(openResp.Body).Decode(&openData)
	_ = openResp.Body.Close()
	if openResp.StatusCode != http.StatusOK || len(openData.Rooms) != 1 || openData.Rooms[0].RoomCode != created.Room.Code {
		t.Fatalf("unexpected open rooms response: status=%d data=%+v", openResp.StatusCode, openData)
	}

	// Record card stats (idempotent) + fetch Family Card Room leaderboard.
	statBody, _ := json.Marshal(map[string]any{
		"matchId":    "http-solo-1",
		"gameId":     "ginrummy",
		"won":        true,
		"highlights": map[string]int{"gins": 1},
	})
	for i := range 2 {
		sr, _ := http.NewRequest(http.MethodPost, srv.URL+"/api/v1/card-stats/record", bytes.NewReader(statBody))
		sr.Header.Set("Content-Type", "application/json")
		sr.Header.Set("Origin", cfg.PublicBaseURL)
		sr.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: hostRes.Token})
		sResp, err := http.DefaultClient.Do(sr)
		if err != nil {
			t.Fatalf("record stat %d: %v", i, err)
		}
		_ = sResp.Body.Close()
		if sResp.StatusCode != http.StatusOK {
			t.Fatalf("expected 200 record stat, got %d", sResp.StatusCode)
		}
	}

	lbReq, _ := http.NewRequest(http.MethodGet, srv.URL+"/api/v1/leaderboards/cards?gameId=ginrummy", nil)
	lbReq.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: bobRes.Token})
	lbResp, err := http.DefaultClient.Do(lbReq)
	if err != nil {
		t.Fatalf("get card lb: %v", err)
	}
	var lbData struct {
		Entries []struct {
			UserID      string         `json:"userId"`
			GamesPlayed int            `json:"gamesPlayed"`
			GamesWon    int            `json:"gamesWon"`
			Highlights  map[string]int `json:"highlights"`
		} `json:"entries"`
	}
	_ = json.NewDecoder(lbResp.Body).Decode(&lbData)
	_ = lbResp.Body.Close()
	if lbResp.StatusCode != http.StatusOK || len(lbData.Entries) != 1 || lbData.Entries[0].GamesPlayed != 1 || lbData.Entries[0].Highlights["gins"] != 1 {
		t.Fatalf("unexpected card leaderboard: status=%d data=%+v", lbResp.StatusCode, lbData)
	}
}
