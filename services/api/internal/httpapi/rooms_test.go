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
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
	"github.com/gemcdaniel/hearthside/services/api/internal/rooms"
)

func TestRoomsHTTPAndWebSocketTwoPlayerLifecycle(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "rooms-http.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	now := time.Date(2026, 12, 20, 15, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	store := auth.NewStore(database, nowFn)

	hostRes, err := store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject:       "sub-host",
		Email:         testAdminEmail,
		EmailVerified: true,
		DisplayName:   "Host",
	}, testAdminEmail, "ua")
	if err != nil {
		t.Fatalf("host login: %v", err)
	}
	if _, err := store.UpsertPreapprovedEmail(ctx, "guest@family.example", false, hostRes.User.ID); err != nil {
		t.Fatalf("preapprove guest: %v", err)
	}
	guestRes, err := store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject:       "sub-guest",
		Email:         "guest@family.example",
		EmailVerified: true,
		DisplayName:   "Guest",
	}, testAdminEmail, "ua")
	if err != nil {
		t.Fatalf("guest login: %v", err)
	}

	roomMgr := rooms.NewManager(rooms.ManagerOptions{
		CountdownDuration: 50 * time.Millisecond,
		ReconnectGrace:    time.Second,
		Now:               nowFn,
	})
	defer roomMgr.Close()

	srv := httptest.NewServer(NewHandler(Dependencies{
		DB:    database,
		Rooms: roomMgr,
		Config: config.Config{
			Addr:          config.DefaultAddr,
			PublicBaseURL: testPublicBaseURL,
			AdminEmail:    testAdminEmail,
			CookieSecure:  false,
		},
		Now: nowFn,
	}))
	defer srv.Close()

	client := srv.Client()
	doReq := func(method, path string, body any, token string) *http.Response {
		t.Helper()
		var buf bytes.Buffer
		if body != nil {
			if err := json.NewEncoder(&buf).Encode(body); err != nil {
				t.Fatalf("encode body: %v", err)
			}
		}
		req, err := http.NewRequestWithContext(ctx, method, srv.URL+path, &buf)
		if err != nil {
			t.Fatalf("new req: %v", err)
		}
		if method != http.MethodGet {
			req.Header.Set("Origin", testPublicBaseURL)
			req.Header.Set("Content-Type", "application/json")
		}
		if token != "" {
			req.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: token})
		}
		resp, err := client.Do(req)
		if err != nil {
			t.Fatalf("do %s %s: %v", method, path, err)
		}
		return resp
	}

	// Host creates room without profileId.
	createResp := doReq(http.MethodPost, "/api/v1/rooms", map[string]any{
		"gameId":     "sudoku",
		"difficulty": "easy",
	}, hostRes.Token)
	defer func() { _ = createResp.Body.Close() }()
	if createResp.StatusCode != http.StatusCreated {
		t.Fatalf("create room = %d", createResp.StatusCode)
	}
	var envResp roomEnvelopeResponse
	if err := json.NewDecoder(createResp.Body).Decode(&envResp); err != nil {
		t.Fatalf("decode room: %v", err)
	}
	code := envResp.Room.Code

	// Guest sees open lobby in unified family list.
	listResp := doReq(http.MethodGet, "/api/v1/rooms", nil, guestRes.Token)
	defer func() { _ = listResp.Body.Close() }()
	var listBody roomListResponse
	if err := json.NewDecoder(listResp.Body).Decode(&listBody); err != nil {
		t.Fatalf("decode room list: %v", err)
	}
	if len(listBody.Rooms) != 1 || listBody.Rooms[0].Code != code {
		t.Fatalf("expected guest to see room %s, got %+v", code, listBody.Rooms)
	}

	// Summary lookup works without profileId.
	sumResp := doReq(http.MethodGet, "/api/v1/rooms/"+code, nil, guestRes.Token)
	defer func() { _ = sumResp.Body.Close() }()
	if sumResp.StatusCode != http.StatusOK {
		t.Fatalf("get summary = %d", sumResp.StatusCode)
	}

	// Connect both players over WebSocket without profileId query param.
	wsBase := "ws" + strings.TrimPrefix(srv.URL, "http") + "/api/v1/ws/rooms/" + code
	dialWS := func(token string) *websocket.Conn {
		t.Helper()
		hdr := http.Header{
			"Origin": {testPublicBaseURL},
			"Cookie": {auth.SessionCookieName + "=" + token},
		}
		conn, resp, err := websocket.Dial(ctx, wsBase, &websocket.DialOptions{HTTPHeader: hdr})
		if err != nil {
			status := 0
			if resp != nil {
				status = resp.StatusCode
			}
			t.Fatalf("websocket dial failed (status=%d): %v", status, err)
		}
		t.Cleanup(func() { _ = conn.CloseNow() })
		return conn
	}

	hostWS := dialWS(hostRes.Token)
	guestWS := dialWS(guestRes.Token)

	// Guest sends ready; wait until host sees guest ready before sending start_match.
	readyMsg, _ := json.Marshal(map[string]any{"type": "ready", "ready": true})
	if err := guestWS.Write(ctx, websocket.MessageText, readyMsg); err != nil {
		t.Fatalf("guest ready write: %v", err)
	}
	for range 10 {
		_, raw, err := hostWS.Read(ctx)
		if err != nil {
			t.Fatalf("host ws read (waiting ready): %v", err)
		}
		var msg rooms.ServerMessage
		if err := json.Unmarshal(raw, &msg); err != nil {
			t.Fatalf("unmarshal ws msg: %v", err)
		}
		if msg.Room == nil {
			continue
		}
		guestReady := false
		for _, p := range msg.Room.Players {
			if p.ProfileID == guestRes.User.ID && p.Ready {
				guestReady = true
				break
			}
		}
		if guestReady {
			break
		}
	}
	startMsg, _ := json.Marshal(map[string]any{"type": "start_match"})
	if err := hostWS.Write(ctx, websocket.MessageText, startMsg); err != nil {
		t.Fatalf("host start write: %v", err)
	}

	// Wait until host receives playing snapshot with clues.
	var sawPlaying bool
	for range 10 {
		_, raw, err := hostWS.Read(ctx)
		if err != nil {
			t.Fatalf("host ws read: %v", err)
		}
		var msg rooms.ServerMessage
		if err := json.Unmarshal(raw, &msg); err != nil {
			t.Fatalf("unmarshal ws msg: %v", err)
		}
		if msg.Room != nil && msg.Room.State == rooms.StatePlaying && msg.Room.Puzzle != nil {
			sawPlaying = true
			break
		}
	}
	if !sawPlaying {
		t.Fatalf("did not observe playing room state over WebSocket")
	}
}
