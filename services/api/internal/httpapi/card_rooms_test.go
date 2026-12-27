package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/cardrooms"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func TestCardRoomsHTTPAndWebSocketSecrecy(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "cardrooms-http.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	now := time.Date(2026, 12, 20, 15, 30, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	store := auth.NewStore(database, nowFn)

	hostRes, err := store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject:       "card-host",
		Email:         testAdminEmail,
		EmailVerified: true,
		DisplayName:   "Alice",
	}, testAdminEmail, "ua")
	if err != nil {
		t.Fatalf("host login: %v", err)
	}
	if _, err := store.UpsertPreapprovedEmail(ctx, "bob@family.example", false, hostRes.User.ID); err != nil {
		t.Fatalf("preapprove bob: %v", err)
	}
	guestRes, err := store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject:       "card-guest",
		Email:         "bob@family.example",
		EmailVerified: true,
		DisplayName:   "Bob",
	}, testAdminEmail, "ua")
	if err != nil {
		t.Fatalf("guest login: %v", err)
	}

	cardMgr := cardrooms.NewManager(cardrooms.ManagerOptions{
		BotTurnDelay:   10 * time.Millisecond,
		ReconnectGrace: 200 * time.Millisecond,
		Now:            nowFn,
	})
	defer cardMgr.Close()
	cardMgr.RegisterDriver("mock", cardrooms.NewMockDriver())

	const baseURL = "http://hearthside.test"
	handler := NewHandler(Dependencies{
		DB: database,
		Config: config.Config{
			PublicBaseURL: baseURL,
			CookieSecure:  false,
		},
		CardRooms: cardMgr,
		Now:       nowFn,
	})
	srv := httptest.NewServer(handler)
	defer srv.Close()

	// Create a 3-seat card room (2 humans + 1 CPU filler).
	body, _ := json.Marshal(map[string]any{"gameId": "mock", "seatCount": 3})
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, srv.URL+"/api/v1/card-rooms", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", baseURL)
	req.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: hostRes.Token})
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("POST /api/v1/card-rooms: %v", err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("POST status = %d, want 201", resp.StatusCode)
	}
	var created cardRoomEnvelopeResponse
	if err := json.NewDecoder(resp.Body).Decode(&created); err != nil {
		t.Fatalf("decode create response: %v", err)
	}
	code := created.Room.Code

	// Verify GET summary.
	getReq, _ := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/api/v1/card-rooms/"+code, nil)
	getReq.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: guestRes.Token})
	getResp, err := http.DefaultClient.Do(getReq)
	if err != nil {
		t.Fatalf("GET summary: %v", err)
	}
	defer func() { _ = getResp.Body.Close() }()
	if getResp.StatusCode != http.StatusOK {
		t.Fatalf("GET summary status = %d, want 200", getResp.StatusCode)
	}

	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/api/v1/card-rooms/" + code + "/ws"
	dialOpts := func(tok string) *websocket.DialOptions {
		h := http.Header{}
		h.Set("Origin", baseURL)
		h.Set("Cookie", auth.SessionCookieName+"="+tok)
		return &websocket.DialOptions{HTTPHeader: h}
	}

	hostWS, _, err := websocket.Dial(ctx, wsURL, dialOpts(hostRes.Token))
	if err != nil {
		t.Fatalf("host dial: %v", err)
	}
	defer func() { _ = hostWS.CloseNow() }()

	guestWS, _, err := websocket.Dial(ctx, wsURL, dialOpts(guestRes.Token))
	if err != nil {
		t.Fatalf("guest dial: %v", err)
	}
	defer func() { _ = guestWS.CloseNow() }()

	readSnapByStatus := func(ws *websocket.Conn, wantStatus cardrooms.RoomStatus) (cardrooms.ServerMessage, []byte) {
		for {
			_, raw, readErr := ws.Read(ctx)
			if readErr != nil {
				t.Fatalf("ws.Read: %v", readErr)
			}
			var msg cardrooms.ServerMessage
			if err := json.Unmarshal(raw, &msg); err != nil {
				t.Fatalf("unmarshal ws msg: %v", err)
			}
			if msg.Type == cardrooms.ServerMsgStateSnapshot && msg.Room != nil && msg.Room.Status == wantStatus {
				return msg, raw
			}
		}
	}

	// Wait until both host and guest subscriptions are registered in the lobby
	// before starting the match (avoids racing guest JoinAndSubscribe against start_game).
	readSnapByStatus(hostWS, cardrooms.StatusLobby)
	readSnapByStatus(guestWS, cardrooms.StatusLobby)

	// Start game as host.
	startPayload, _ := json.Marshal(cardrooms.ClientMessage{Type: cardrooms.ClientMsgStartGame})
	if err := hostWS.Write(ctx, websocket.MessageText, startPayload); err != nil {
		t.Fatalf("host start_game write: %v", err)
	}

	hostMsg, hostRaw := readSnapByStatus(hostWS, cardrooms.StatusPlaying)
	guestMsg, _ := readSnapByStatus(guestWS, cardrooms.StatusPlaying)

	var hostDS, guestDS struct {
		MyHand []string `json:"myHand"`
	}
	if err := json.Unmarshal(hostMsg.Room.DriverState, &hostDS); err != nil {
		t.Fatalf("unmarshal host driverState: %v", err)
	}
	if err := json.Unmarshal(guestMsg.Room.DriverState, &guestDS); err != nil {
		t.Fatalf("unmarshal guest driverState: %v", err)
	}
	if len(hostDS.MyHand) != 5 || len(guestDS.MyHand) != 5 {
		t.Fatalf("expected 5 cards each, got host=%d guest=%d", len(hostDS.MyHand), len(guestDS.MyHand))
	}

	// Ensure Seat 0's raw WebSocket JSON never contains any card code from Seat 1's hand.
	rawStr := string(hostRaw)
	for _, guestCard := range guestDS.MyHand {
		if strings.Contains(rawStr, `"`+guestCard+`"`) {
			t.Fatalf("hidden-hand leak: host payload contained guest card %q", guestCard)
		}
	}
}
