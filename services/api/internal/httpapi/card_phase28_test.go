package httpapi

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/cardrooms"
	"github.com/gemcdaniel/hearthside/services/api/internal/cardstats"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func cardStatsStoreForTest(_ *testing.T, database *sql.DB, nowFn func() time.Time) *cardstats.Store {
	return cardstats.NewStore(database, nowFn)
}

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

	// Verify 401 unauthenticated and 403 pending/denied on protected endpoints.
	pendingRes, err := store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject: "p28-pending", Email: "pending@other.example", EmailVerified: true, DisplayName: "Pending",
	}, testAdminEmail, "ua")
	if err != nil {
		t.Fatalf("pending login: %v", err)
	}
	protected := []struct {
		method string
		path   string
		body   []byte
	}{
		{http.MethodGet, "/api/v1/card-rooms/open", nil},
		{http.MethodPost, "/api/v1/card-stats/record", statBody},
		{http.MethodGet, "/api/v1/leaderboards/cards?gameId=all", nil},
		{http.MethodPost, "/api/v1/card-rooms/" + created.Room.Code + "/seats/1/takeover-cpu", []byte(`{}`)},
		{http.MethodGet, "/api/v1/admin/users", nil},
	}
	for _, ep := range protected {
		unauthReq, _ := http.NewRequest(ep.method, srv.URL+ep.path, bytes.NewReader(ep.body))
		if ep.body != nil {
			unauthReq.Header.Set("Content-Type", "application/json")
			unauthReq.Header.Set("Origin", cfg.PublicBaseURL)
		}
		unauthResp, err := http.DefaultClient.Do(unauthReq)
		if err != nil {
			t.Fatalf("unauth %s %s: %v", ep.method, ep.path, err)
		}
		_ = unauthResp.Body.Close()
		if unauthResp.StatusCode != http.StatusUnauthorized {
			t.Fatalf("unauth %s %s = %d, want 401", ep.method, ep.path, unauthResp.StatusCode)
		}

		pendReq, _ := http.NewRequest(ep.method, srv.URL+ep.path, bytes.NewReader(ep.body))
		if ep.body != nil {
			pendReq.Header.Set("Content-Type", "application/json")
			pendReq.Header.Set("Origin", cfg.PublicBaseURL)
		}
		pendReq.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: pendingRes.Token})
		pendResp, err := http.DefaultClient.Do(pendReq)
		if err != nil {
			t.Fatalf("pending %s %s: %v", ep.method, ep.path, err)
		}
		_ = pendResp.Body.Close()
		if pendResp.StatusCode != http.StatusForbidden {
			t.Fatalf("pending %s %s = %d, want 403", ep.method, ep.path, pendResp.StatusCode)
		}
	}

	// Reject reserved "room:" matchId prefix and invalid highlights via HTTP.
	for _, badBody := range []string{
		`{"matchId":"room:ABC123:1:u1","gameId":"hearts","won":true}`,
		`{"matchId":"neg-hl-1","gameId":"hearts","won":true,"highlights":{"moonShots":-1}}`,
		`{"matchId":"cross-hl-1","gameId":"gofish","won":true,"highlights":{"moonShots":1}}`,
		`{"matchId":"absurd-hl-1","gameId":"gofish","won":true,"highlights":{"booksCompleted":99}}`,
	} {
		br, _ := http.NewRequest(http.MethodPost, srv.URL+"/api/v1/card-stats/record", bytes.NewBufferString(badBody))
		br.Header.Set("Content-Type", "application/json")
		br.Header.Set("Origin", cfg.PublicBaseURL)
		br.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: hostRes.Token})
		bResp, err := http.DefaultClient.Do(br)
		if err != nil {
			t.Fatalf("bad stat request: %v", err)
		}
		_ = bResp.Body.Close()
		if bResp.StatusCode != http.StatusBadRequest {
			t.Fatalf("expected 400 for %s, got %d", badBody, bResp.StatusCode)
		}
	}

	// Non-host takeover-cpu returns 403 not_host.
	hostSub, err := cardMgr.JoinOrReconnect(created.Room.Code, cardPlayerIdentity(&hostRes.User))
	if err != nil {
		t.Fatalf("host join room: %v", err)
	}
	bobSub, err := cardMgr.JoinOrReconnect(created.Room.Code, cardPlayerIdentity(&bobRes.User))
	if err != nil {
		t.Fatalf("bob join room: %v", err)
	}
	if err := cardMgr.HandleMessage(created.Room.Code, hostRes.User.ID, hostSub.ConnID, cardrooms.ClientMessage{Type: cardrooms.ClientMsgStartGame}); err != nil {
		t.Fatalf("start room: %v", err)
	}
	cardMgr.Disconnect(created.Room.Code, bobRes.User.ID, bobSub.ConnID)

	takeoverReq, _ := http.NewRequest(http.MethodPost, srv.URL+"/api/v1/card-rooms/"+created.Room.Code+"/seats/1/takeover-cpu", bytes.NewBufferString(`{}`))
	takeoverReq.Header.Set("Content-Type", "application/json")
	takeoverReq.Header.Set("Origin", cfg.PublicBaseURL)
	takeoverReq.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: bobRes.Token})
	takeoverResp, err := http.DefaultClient.Do(takeoverReq)
	if err != nil {
		t.Fatalf("non-host takeover: %v", err)
	}
	_ = takeoverResp.Body.Close()
	if takeoverResp.StatusCode != http.StatusForbidden {
		t.Fatalf("non-host takeover status = %d, want 403", takeoverResp.StatusCode)
	}

	// Pre-created CardRooms manager wired via SetOnMatchFinishedIfUnset records tied online Go Fish stats + highlights.
	tiedSummary := `{"winnerSeats":[0,1],"isTie":true,"seats":[{"index":0,"books":[2,3,4,5,6,7]},{"index":1,"books":[8,9,10,11,12,13]}]}`
	recordOnlineCardMatch(
		cardStatsStoreForTest(t, database, nowFn),
		nil,
		cardrooms.MatchFinishedEvent{
			MatchID: "room:TEST99:1",
			GameID:  "gofish",
			Seats: []cardrooms.SeatSlot{
				{Index: 0, Kind: "human", UserID: hostRes.User.ID},
				{Index: 1, Kind: "human", UserID: bobRes.User.ID},
			},
			Summary: json.RawMessage(tiedSummary),
		},
	)
	gfLBReq, _ := http.NewRequest(http.MethodGet, srv.URL+"/api/v1/leaderboards/cards?gameId=gofish", nil)
	gfLBReq.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: hostRes.Token})
	gfLBResp, err := http.DefaultClient.Do(gfLBReq)
	if err != nil {
		t.Fatalf("get gofish lb: %v", err)
	}
	var gfLB struct {
		Entries []struct {
			UserID      string         `json:"userId"`
			GamesPlayed int            `json:"gamesPlayed"`
			GamesWon    int            `json:"gamesWon"`
			GamesTied   int            `json:"gamesTied"`
			Highlights  map[string]int `json:"highlights"`
		} `json:"entries"`
	}
	_ = json.NewDecoder(gfLBResp.Body).Decode(&gfLB)
	_ = gfLBResp.Body.Close()
	if gfLBResp.StatusCode != http.StatusOK || len(gfLB.Entries) != 2 {
		t.Fatalf("unexpected gofish leaderboard: status=%d data=%+v", gfLBResp.StatusCode, gfLB)
	}
	for _, entry := range gfLB.Entries {
		if entry.GamesPlayed != 1 || entry.GamesWon != 0 || entry.GamesTied != 1 || entry.Highlights["booksCompleted"] != 6 {
			t.Fatalf("expected tied gofish entry (1P/0W/1T/6 books), got %+v", entry)
		}
	}
}
