package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/gemcdaniel/hearthside/engine/lettergrid"
	"github.com/gemcdaniel/hearthside/engine/nonograms"
	"github.com/gemcdaniel/hearthside/engine/sudoku"
	"github.com/gemcdaniel/hearthside/engine/wordsearch"
	"github.com/gemcdaniel/hearthside/engine/wordtiles"
	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
	"github.com/gemcdaniel/hearthside/services/api/internal/rooms"
)

type syncBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (s *syncBuffer) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.buf.Write(p)
}

func (s *syncBuffer) String() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.buf.String()
}

func deterministicRoomGenerator() func(sudoku.Difficulty) (sudoku.PuzzleRecord, error) {
	var mu sync.Mutex
	var seed uint64 = 500
	return func(diff sudoku.Difficulty) (sudoku.PuzzleRecord, error) {
		mu.Lock()
		seed++
		current := seed
		mu.Unlock()
		return sudoku.GenerateWithOptions(current, diff, sudoku.GenerateOptions{
			Symmetry:     sudoku.SymmetryMixed,
			EasyMinClues: sudoku.DefaultEasyMinClues,
		})
	}
}

func readWSRoomStateUntil(
	ctx context.Context,
	t *testing.T,
	conn *websocket.Conn,
	pred func(rooms.RoomSnapshot, []byte) bool,
) (rooms.RoomSnapshot, []byte) {
	t.Helper()
	readCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	for {
		_, payload, err := conn.Read(readCtx)
		if err != nil {
			t.Fatalf("ws Read failed while waiting for room_state: %v", err)
		}
		var msg rooms.ServerMessage
		if err := json.Unmarshal(payload, &msg); err != nil {
			t.Fatalf("unmarshal ServerMessage: %v", err)
		}
		if msg.Type == rooms.MsgTypeRoomState && msg.Room != nil && pred(*msg.Room, payload) {
			return *msg.Room, payload
		}
	}
}

func readWSError(ctx context.Context, t *testing.T, conn *websocket.Conn) rooms.ErrorPayload {
	t.Helper()
	readCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	for {
		_, payload, err := conn.Read(readCtx)
		if err != nil {
			t.Fatalf("ws Read failed while waiting for error: %v", err)
		}
		var msg rooms.ServerMessage
		if err := json.Unmarshal(payload, &msg); err != nil {
			t.Fatalf("unmarshal ServerMessage: %v", err)
		}
		if msg.Type == rooms.MsgTypeError && msg.Error != nil {
			return *msg.Error
		}
	}
}

func sendWSCommand(ctx context.Context, t *testing.T, conn *websocket.Conn, cmd rooms.ClientMessage) {
	t.Helper()
	raw, err := json.Marshal(cmd)
	if err != nil {
		t.Fatalf("marshal ClientMessage: %v", err)
	}
	writeCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if err := conn.Write(writeCtx, websocket.MessageText, raw); err != nil {
		t.Fatalf("ws Write(%s): %v", cmd.Type, err)
	}
}

func dialRoomWS(ctx context.Context, t *testing.T, baseURL, origin, cookieHeader, code, profileID string) (*websocket.Conn, *http.Response, error) {
	t.Helper()
	wsURL := "ws" + strings.TrimPrefix(baseURL, "http") + "/api/v1/ws/rooms/" + code + "?profileId=" + profileID
	headers := http.Header{}
	if origin != "" {
		headers.Set("Origin", origin)
	}
	if cookieHeader != "" {
		headers.Set("Cookie", cookieHeader)
	}
	return websocket.Dial(ctx, wsURL, &websocket.DialOptions{HTTPHeader: headers})
}

func TestRoomsHTTPAndWebSocketE2E(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "rooms-http.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	var logBuf syncBuffer
	logger := slog.New(slog.NewJSONHandler(&logBuf, &slog.HandlerOptions{Level: slog.LevelInfo}))
	roomMgr := rooms.NewManager(rooms.ManagerOptions{
		Logger:            logger,
		CountdownDuration: 30 * time.Millisecond,
		ReconnectGrace:    120 * time.Millisecond,
		PuzzleGenerator:   deterministicRoomGenerator(),
	})
	defer roomMgr.Close()

	ts := httptest.NewUnstartedServer(nil)
	baseURL := "http://" + ts.Listener.Addr().String()
	handler := NewHandler(Dependencies{
		DB:     database,
		Logger: logger,
		Config: config.Config{
			Addr:             config.DefaultAddr,
			PublicBaseURL:    baseURL,
			CookieSecure:     false,
			TrustedProxies:   config.DefaultTrustedProxyPrefixes(),
			RateLimitEnabled: false,
		},
		Rooms: roomMgr,
	})
	ts.Config.Handler = handler
	ts.Start()
	defer ts.Close()

	env := &testAPIEnv{handler: handler}

	// Bootstrap Household A + create child profile + invite Household B.
	const (
		emailA  = "canary-host@example.com"
		nickA   = "CanaryHostFox"
		emailB  = "canary-friend@example.com"
		nickB   = "CanaryFriendBear"
		childNm = "CanaryKidOtter"
	)
	bootA := env.doJSONWithOrigin(t, baseURL, http.MethodPost, "/api/v1/auth/bootstrap", map[string]string{
		"householdName": "Household Alpha",
		"displayName":   nickA,
		"email":         emailA,
		"password":      "alpha-pass-1234",
	}, nil)
	if bootA.Code != http.StatusCreated {
		t.Fatalf("bootstrap A = %d (%s)", bootA.Code, bootA.Body.String())
	}
	var resA auth.Result
	if err := json.NewDecoder(bootA.Body).Decode(&resA); err != nil {
		t.Fatalf("decode bootstrap A: %v", err)
	}
	cookieA := extractSessionCookie(t, bootA)
	profileA := resA.Profiles[0]

	childRec := env.doJSONWithOrigin(t, baseURL, http.MethodPost, "/api/v1/household/profiles", map[string]string{
		"name":        childNm,
		"avatarId":    "otter",
		"accentColor": "sage",
	}, cookieA)
	if childRec.Code != http.StatusCreated {
		t.Fatalf("create child = %d (%s)", childRec.Code, childRec.Body.String())
	}
	var childEnvelope struct {
		Profile auth.Profile `json:"profile"`
	}
	if err := json.NewDecoder(childRec.Body).Decode(&childEnvelope); err != nil {
		t.Fatalf("decode child: %v", err)
	}
	childProfile := childEnvelope.Profile

	invRec := env.doJSONWithOrigin(t, baseURL, http.MethodPost, "/api/v1/invites", map[string]string{
		"mode":      auth.InviteModeNewHousehold,
		"emailHint": emailB,
	}, cookieA)
	if invRec.Code != http.StatusCreated {
		t.Fatalf("create invite = %d (%s)", invRec.Code, invRec.Body.String())
	}
	var invPayload struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(invRec.Body).Decode(&invPayload); err != nil {
		t.Fatalf("decode invite: %v", err)
	}

	regB := env.doJSONWithOrigin(t, baseURL, http.MethodPost, "/api/v1/auth/register", map[string]string{
		"inviteToken":   invPayload.Token,
		"householdName": "Household Beta",
		"displayName":   nickB,
		"email":         emailB,
		"password":      "beta-pass-1234",
	}, nil)
	if regB.Code != http.StatusCreated {
		t.Fatalf("register B = %d (%s)", regB.Code, regB.Body.String())
	}
	var resB auth.Result
	if err := json.NewDecoder(regB.Body).Decode(&resB); err != nil {
		t.Fatalf("decode register B: %v", err)
	}
	cookieB := extractSessionCookie(t, regB)
	profileB := resB.Profiles[0]

	// 1. Security gates: unauthenticated rejected, cross-household rejected, bad Origin rejected.
	unauthCreate := env.doJSONWithOrigin(t, baseURL, http.MethodPost, "/api/v1/rooms", map[string]any{
		"profileId":  profileA.ID,
		"difficulty": "easy",
	}, nil)
	if unauthCreate.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated create room = %d, want 401", unauthCreate.Code)
	}

	crossHouseCreate := env.doJSONWithOrigin(t, baseURL, http.MethodPost, "/api/v1/rooms", map[string]any{
		"profileId":  profileA.ID,
		"difficulty": "easy",
	}, cookieB)
	if crossHouseCreate.Code != http.StatusNotFound {
		t.Fatalf("cross-household create room = %d, want 404", crossHouseCreate.Code)
	}

	// Host creates room legitimately.
	createRec := env.doJSONWithOrigin(t, baseURL, http.MethodPost, "/api/v1/rooms", map[string]any{
		"profileId":    profileA.ID,
		"difficulty":   "easy",
		"hintsAllowed": false,
	}, cookieA)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create room = %d (%s)", createRec.Code, createRec.Body.String())
	}
	var createdEnv struct {
		Room rooms.RoomSnapshot `json:"room"`
	}
	if err := json.NewDecoder(createRec.Body).Decode(&createdEnv); err != nil {
		t.Fatalf("decode created room: %v", err)
	}
	code := createdEnv.Room.Code

	// Summary inspection works for Household B with lowercase code.
	sumRec := env.doJSON(t, http.MethodGet, "/api/v1/rooms/"+strings.ToLower(code)+"?profileId="+profileB.ID, nil, cookieB, nil)
	if sumRec.Code != http.StatusOK {
		t.Fatalf("get summary = %d (%s)", sumRec.Code, sumRec.Body.String())
	}

	// Unauthenticated WS upgrade fails 401.
	if c, resp, dialErr := dialRoomWS(ctx, t, baseURL, baseURL, "", code, profileA.ID); dialErr == nil {
		_ = c.CloseNow()
		t.Fatalf("expected unauthenticated WS dial failure")
	} else if resp == nil || resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("unauth WS status = %v, want 401", resp)
	}

	// Bad Origin WS upgrade fails 403.
	if c, resp, dialErr := dialRoomWS(ctx, t, baseURL, "https://evil.example.com", cookieA.String(), code, profileA.ID); dialErr == nil {
		_ = c.CloseNow()
		t.Fatalf("expected bad Origin WS dial failure")
	} else if resp == nil || resp.StatusCode != http.StatusForbidden {
		t.Fatalf("bad Origin WS status = %v, want 403", resp)
	}

	// Cross-household profileId WS upgrade fails 404.
	if c, resp, dialErr := dialRoomWS(ctx, t, baseURL, baseURL, cookieB.String(), code, profileA.ID); dialErr == nil {
		_ = c.CloseNow()
		t.Fatalf("expected cross-household WS dial failure")
	} else if resp == nil || resp.StatusCode != http.StatusNotFound {
		t.Fatalf("cross-household WS status = %v, want 404", resp)
	}

	// 2. Host, Household B adult, and Household A child connect via live WebSocket.
	wsA, _, err := dialRoomWS(ctx, t, baseURL, baseURL, cookieA.String(), code, profileA.ID)
	if err != nil {
		t.Fatalf("dial wsA: %v", err)
	}
	defer func() { _ = wsA.CloseNow() }()
	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		return len(s.Players) == 1 && s.Players[0].Connected
	})

	wsB, _, err := dialRoomWS(ctx, t, baseURL, baseURL, cookieB.String(), code, profileB.ID)
	if err != nil {
		t.Fatalf("dial wsB: %v", err)
	}
	defer func() { _ = wsB.CloseNow() }()

	wsChild, _, err := dialRoomWS(ctx, t, baseURL, baseURL, cookieA.String(), code, childProfile.ID)
	if err != nil {
		t.Fatalf("dial wsChild: %v", err)
	}
	defer func() { _ = wsChild.CloseNow() }()

	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		return len(s.Players) == 3
	})

	// Players mark ready and host starts match.
	readyTrue := true
	sendWSCommand(ctx, t, wsB, rooms.ClientMessage{Type: rooms.MsgTypeReady, Ready: &readyTrue})
	sendWSCommand(ctx, t, wsChild, rooms.ClientMessage{Type: rooms.MsgTypeReady, Ready: &readyTrue})
	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		readyCount := 0
		for _, p := range s.Players {
			if p.Ready {
				readyCount++
			}
		}
		return readyCount == 2
	})

	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeStartMatch})
	playingSnap, rawPlaying := readWSRoomStateUntil(ctx, t, wsB, func(s rooms.RoomSnapshot, _ []byte) bool {
		return s.State == rooms.StatePlaying
	})
	if playingSnap.Puzzle == nil || len(playingSnap.Puzzle.Clues) != 81 {
		t.Fatalf("expected 81-char clues in playing snapshot")
	}

	// Solve authoritatively on test side using pure-Go solver just to get exact canonical solution
	// and prove it never appeared in any WS frame.
	board, err := sudoku.ParseBoardString(playingSnap.Puzzle.Clues)
	if err != nil {
		t.Fatalf("sudoku.ParseBoardString: %v", err)
	}
	solvedBoard, ok, err := sudoku.SolveBacktrack(board)
	if err != nil || !ok {
		t.Fatalf("expected solvable match puzzle: ok=%v err=%v", ok, err)
	}
	canonicalSolution := solvedBoard.String()
	if strings.Contains(string(rawPlaying), canonicalSolution) {
		t.Fatalf("WS frame leaked canonical solution!")
	}

	// Live progress broadcast (40 / 81 = 49%).
	count40 := 40
	sendWSCommand(ctx, t, wsB, rooms.ClientMessage{Type: rooms.MsgTypeProgress, FilledCount: &count40})
	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		for _, p := range s.Players {
			if p.ProfileID == profileB.ID && p.Progress == 49 {
				return true
			}
		}
		return false
	})

	// Drop child WS and reconnect inside 120ms grace window -> receives full puzzle state cleanly.
	_ = wsChild.CloseNow()
	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		for _, p := range s.Players {
			if p.ProfileID == childProfile.ID && !p.Connected {
				return true
			}
		}
		return false
	})
	wsChildReconn, _, err := dialRoomWS(ctx, t, baseURL, baseURL, cookieA.String(), code, childProfile.ID)
	if err != nil {
		t.Fatalf("child reconnect: %v", err)
	}
	defer func() { _ = wsChildReconn.CloseNow() }()
	reconnSnap, _ := readWSRoomStateUntil(ctx, t, wsChildReconn, func(s rooms.RoomSnapshot, _ []byte) bool {
		return s.State == rooms.StatePlaying && s.Puzzle != nil
	})
	if reconnSnap.Puzzle.PuzzleID != playingSnap.Puzzle.PuzzleID {
		t.Fatalf("reconnected child got wrong puzzleId")
	}

	// Wrong solution receives non-fatal error event over WS.
	sendWSCommand(ctx, t, wsB, rooms.ClientMessage{
		Type:         rooms.MsgTypeSubmitSolution,
		SolutionGrid: strings.Repeat("2", 81),
	})
	wsErr := readWSError(ctx, t, wsB)
	if wsErr.Code != "invalid_solution" {
		t.Fatalf("ws error code = %q, want invalid_solution", wsErr.Code)
	}

	// Valid finishes lock podium #1 (wsB), #2 (wsA), #3 (child), transitioning room to finished.
	sendWSCommand(ctx, t, wsB, rooms.ClientMessage{Type: rooms.MsgTypeSubmitSolution, SolutionGrid: canonicalSolution})
	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		for _, p := range s.Players {
			if p.ProfileID == profileB.ID && p.Rank != nil && *p.Rank == 1 {
				return true
			}
		}
		return false
	})
	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeSubmitSolution, SolutionGrid: canonicalSolution})
	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		for _, p := range s.Players {
			if p.ProfileID == profileA.ID && p.Rank != nil && *p.Rank == 2 {
				return true
			}
		}
		return false
	})
	sendWSCommand(ctx, t, wsChildReconn, rooms.ClientMessage{Type: rooms.MsgTypeSubmitSolution, SolutionGrid: canonicalSolution})

	finSnap, _ := readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		return s.State == rooms.StateFinished
	})
	ranks := make(map[string]int)
	for _, p := range finSnap.Players {
		if p.Rank == nil {
			t.Fatalf("expected non-nil rank for finished player %s", p.ProfileID)
		}
		ranks[p.ProfileID] = *p.Rank
	}
	if ranks[profileB.ID] != 1 || ranks[profileA.ID] != 2 || ranks[childProfile.ID] != 3 {
		t.Fatalf("unexpected podium ranks: %+v", ranks)
	}

	// Host triggers rematch -> lobby reset with fresh puzzle on start.
	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeRematch})
	readWSRoomStateUntil(ctx, t, wsB, func(s rooms.RoomSnapshot, _ []byte) bool {
		return s.State == rooms.StateLobby
	})

	// Drop child permanently (> 120ms grace) -> removed cleanly in lobby.
	_ = wsChildReconn.CloseNow()
	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		return len(s.Players) == 2
	})

	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeStartMatch, Force: true})
	match2, _ := readWSRoomStateUntil(ctx, t, wsB, func(s rooms.RoomSnapshot, _ []byte) bool {
		return s.MatchNumber == 2 && s.Puzzle != nil
	})
	if match2.Puzzle.PuzzleID == playingSnap.Puzzle.PuzzleID {
		t.Fatalf("rematch reused previous puzzleId %q", playingSnap.Puzzle.PuzzleID)
	}

	// Shut down sockets and server cleanly before auditing captured logs.
	_ = wsA.CloseNow()
	_ = wsB.CloseNow()
	roomMgr.Close()
	ts.Close()

	// Assert zero PII / solutions leaked into structured slog output.
	loggedRaw := logBuf.String()
	loggedLower := strings.ToLower(loggedRaw)
	for _, canary := range []string{
		emailA, emailB, nickA, nickB, childNm,
		cookieA.Value, cookieB.Value, canonicalSolution,
	} {
		if strings.Contains(loggedLower, strings.ToLower(canary)) {
			t.Fatalf("PII/secret %q leaked into slog output:\n%s", canary, loggedRaw)
		}
	}
}

func (e *testAPIEnv) doJSONWithOrigin(
	t *testing.T,
	origin string,
	method string,
	path string,
	body any,
	cookie *http.Cookie,
) *httptest.ResponseRecorder {
	t.Helper()
	return e.doJSON(t, method, path, body, cookie, map[string]string{"Origin": origin})
}

func TestWordtilesRoomsHTTPAndWebSocketFlow(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "wt-rooms-http.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	defer func() {
		_ = database.Close()
	}()
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	roomMgr := rooms.NewManager(rooms.ManagerOptions{
		CountdownDuration: 30 * time.Millisecond,
		ReconnectGrace:    2 * time.Second,
		WordtilesGenerator: func(mode wordtiles.Mode) (wordtiles.Puzzle, error) {
			return wordtiles.Puzzle{
				ID:         "wt-ws-apple",
				Mode:       mode,
				WordLength: 5,
				BoardCount: 1,
				MaxGuesses: 6,
				Targets:    []string{"APPLE"},
			}, nil
		},
	})
	defer roomMgr.Close()

	cfg := config.Config{
		Addr:          config.DefaultAddr,
		PublicBaseURL: testPublicBaseURL,
		CookieSecure:  false,
	}
	handler := NewHandler(Dependencies{
		DB:     database,
		Config: cfg,
		Rooms:  roomMgr,
	})
	ts := httptest.NewServer(handler)
	defer ts.Close()

	env := &testAPIEnv{
		handler: handler,
		now:     func() *time.Time { now := time.Now(); return &now }(),
	}

	bootA := env.doJSON(t, http.MethodPost, "/api/v1/auth/bootstrap", map[string]string{
		"householdName": "Cedar",
		"displayName":   "Robin",
		"email":         "robin-wt-ws@example.com",
		"password":      "cedar-pass-123",
	}, nil, nil)
	var resA auth.Result
	_ = json.NewDecoder(bootA.Body).Decode(&resA)
	cookieA := extractSessionCookie(t, bootA)
	host := resA.Profiles[0]

	childRec := env.doJSON(t, http.MethodPost, "/api/v1/household/profiles", map[string]string{"name": "Pip"}, cookieA, nil)
	var childResp struct {
		Profile auth.Profile `json:"profile"`
	}
	_ = json.NewDecoder(childRec.Body).Decode(&childResp)
	guest := childResp.Profile

	createRec := env.doJSONWithOrigin(t, testPublicBaseURL, http.MethodPost, "/api/v1/rooms", map[string]any{
		"profileId":     host.ID,
		"gameId":        "wordtiles",
		"wordtilesMode": "5-letter",
		"hardMode":      false,
	}, cookieA)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create wordtiles room = %d (%s)", createRec.Code, createRec.Body.String())
	}
	var createPayload struct {
		Room rooms.RoomSnapshot `json:"room"`
	}
	_ = json.NewDecoder(createRec.Body).Decode(&createPayload)
	code := createPayload.Room.Code

	// Same-household profile sees the open lobby room via GET /api/v1/rooms.
	listRec := env.doJSON(t, http.MethodGet, "/api/v1/rooms?profileId="+guest.ID, nil, cookieA, nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list rooms = %d (%s)", listRec.Code, listRec.Body.String())
	}
	var listPayload struct {
		Rooms []rooms.RoomSummary `json:"rooms"`
	}
	_ = json.NewDecoder(listRec.Body).Decode(&listPayload)
	if len(listPayload.Rooms) != 1 || listPayload.Rooms[0].Code != code || listPayload.Rooms[0].Seated {
		t.Fatalf("unexpected GET /api/v1/rooms payload: %+v", listPayload.Rooms)
	}

	cookieHeaderA := cookieA.Name + "=" + cookieA.Value
	wsA, _, err := dialRoomWS(ctx, t, ts.URL, testPublicBaseURL, cookieHeaderA, code, host.ID)
	if err != nil {
		t.Fatalf("dial host ws: %v", err)
	}
	defer func() { _ = wsA.CloseNow() }()

	wsB, _, err := dialRoomWS(ctx, t, ts.URL, testPublicBaseURL, cookieHeaderA, code, guest.ID)
	if err != nil {
		t.Fatalf("dial guest ws: %v", err)
	}
	defer func() { _ = wsB.CloseNow() }()

	readyTrue := true
	sendWSCommand(ctx, t, wsB, rooms.ClientMessage{Type: rooms.MsgTypeReady, Ready: &readyTrue})
	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		return len(s.Players) == 2 && s.Players[1].Ready
	})
	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeStartMatch})

	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool { return s.State == rooms.StatePlaying })
	readWSRoomStateUntil(ctx, t, wsB, func(s rooms.RoomSnapshot, _ []byte) bool { return s.State == rooms.StatePlaying })

	// Guest exhausts 6 wrong guesses -> DNF, while Host solves in 1 guess -> Host #1, Guest DNF.
	for range 6 {
		sendWSCommand(ctx, t, wsB, rooms.ClientMessage{Type: rooms.MsgTypeSubmitGuess, Word: "CRANE"})
	}
	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeSubmitGuess, Word: "APPLE"})

	finA, _ := readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool { return s.State == rooms.StateFinished })
	if *finA.Players[0].Rank != 1 || finA.Players[1].Status != rooms.PlayerDNF || finA.Players[1].Rank != nil {
		t.Fatalf("unexpected final standings: %+v", finA.Players)
	}
}

func TestWordsearchRoomsHTTPAndWebSocketFlow(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "ws-rooms-http.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	defer func() {
		_ = database.Close()
	}()
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	fixedPuzzle, err := wordsearch.PracticePuzzle(777, wordsearch.DifficultyEasy, "animals")
	if err != nil {
		t.Fatalf("wordsearch.PracticePuzzle: %v", err)
	}

	roomMgr := rooms.NewManager(rooms.ManagerOptions{
		CountdownDuration: 30 * time.Millisecond,
		ReconnectGrace:    2 * time.Second,
		WordsearchGenerator: func(_ wordsearch.Difficulty, _ string) (wordsearch.Puzzle, error) {
			return fixedPuzzle, nil
		},
	})
	defer roomMgr.Close()

	authStore := auth.NewStore(database, nil)
	bootA, err := authStore.BootstrapWithPassword(ctx, auth.BootstrapInput{
		HouseholdName: "Search Home",
		DisplayName:   "Alex",
		Email:         "ws-h2h@example.com",
		Password:      "search-pass-1234",
	}, "")
	if err != nil {
		t.Fatalf("bootstrap: %v", err)
	}
	host := bootA.Profiles[0]
	guest, err := authStore.CreateChildProfile(ctx, bootA.Household.ID, auth.CreateProfileInput{Name: "Riley"})
	if err != nil {
		t.Fatalf("create guest: %v", err)
	}

	handler := NewHandler(Dependencies{
		DB: database,
		Config: config.Config{
			DBPath:        ":memory:",
			Addr:          config.DefaultAddr,
			PublicBaseURL: testPublicBaseURL,
			CookieSecure:  false,
		},
		Rooms: roomMgr,
	})
	ts := httptest.NewServer(handler)
	defer ts.Close()

	env := &testAPIEnv{handler: handler}
	loginRec := env.doJSONWithOrigin(t, testPublicBaseURL, http.MethodPost, "/api/v1/auth/login", map[string]string{
		"email":    "ws-h2h@example.com",
		"password": "search-pass-1234",
	}, nil)
	if loginRec.Code != http.StatusOK {
		t.Fatalf("login = %d", loginRec.Code)
	}
	cookieA := extractSessionCookie(t, loginRec)

	createRec := env.doJSONWithOrigin(t, testPublicBaseURL, http.MethodPost, "/api/v1/rooms", map[string]any{
		"profileId":       host.ID,
		"gameId":          "wordsearch",
		"difficulty":      "easy",
		"wordsearchTheme": "animals",
	}, cookieA)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create wordsearch room = %d (%s)", createRec.Code, createRec.Body.String())
	}
	var createPayload struct {
		Room rooms.RoomSnapshot `json:"room"`
	}
	_ = json.NewDecoder(createRec.Body).Decode(&createPayload)
	code := createPayload.Room.Code

	cookieHeaderA := cookieA.Name + "=" + cookieA.Value
	wsA, _, err := dialRoomWS(ctx, t, ts.URL, testPublicBaseURL, cookieHeaderA, code, host.ID)
	if err != nil {
		t.Fatalf("dial host ws: %v", err)
	}
	defer func() { _ = wsA.CloseNow() }()

	wsB, _, err := dialRoomWS(ctx, t, ts.URL, testPublicBaseURL, cookieHeaderA, code, guest.ID)
	if err != nil {
		t.Fatalf("dial guest ws: %v", err)
	}
	defer func() { _ = wsB.CloseNow() }()

	readyTrue := true
	sendWSCommand(ctx, t, wsB, rooms.ClientMessage{Type: rooms.MsgTypeReady, Ready: &readyTrue})
	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		return len(s.Players) == 2 && s.Players[1].Ready
	})
	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeStartMatch})

	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool { return s.State == rooms.StatePlaying })
	readWSRoomStateUntil(ctx, t, wsB, func(s rooms.RoomSnapshot, _ []byte) bool { return s.State == rooms.StatePlaying })

	selections := make([]rooms.FoundSelection, len(fixedPuzzle.Placements))
	for i, pl := range fixedPuzzle.Placements {
		selections[i] = rooms.FoundSelection{
			StartRow: pl.Start.Row,
			StartCol: pl.Start.Col,
			EndRow:   pl.End.Row,
			EndCol:   pl.End.Col,
		}
	}

	// Host submits valid selections; Guest submits valid selections -> Host #1, Guest #2.
	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeSubmitSolution, FoundSelections: selections})
	readWSRoomStateUntil(ctx, t, wsB, func(s rooms.RoomSnapshot, _ []byte) bool {
		return s.Players[0].Status == rooms.PlayerFinished
	})
	sendWSCommand(ctx, t, wsB, rooms.ClientMessage{Type: rooms.MsgTypeSubmitSolution, FoundSelections: selections})

	finA, _ := readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool { return s.State == rooms.StateFinished })
	if *finA.Players[0].Rank != 1 || *finA.Players[1].Rank != 2 || finA.Players[0].FoundCount != len(fixedPuzzle.Words) {
		t.Fatalf("unexpected final standings: %+v", finA.Players)
	}
}

func TestLettergridRoomHTTPAndWSFlow(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "lg-rooms-http.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	defer func() { _ = database.Close() }()
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	authStore := auth.NewStore(database, nil)
	boot, err := authStore.BootstrapWithPassword(ctx, auth.BootstrapInput{
		HouseholdName: "Letter House",
		DisplayName:   "Host",
		Email:         "lg-h2h@example.com",
		Password:      "letter-pass-1234",
	}, "")
	if err != nil {
		t.Fatalf("bootstrap: %v", err)
	}
	host := boot.Profiles[0]
	guest, err := authStore.CreateChildProfile(ctx, boot.Household.ID, auth.CreateProfileInput{
		Name:        "Guest",
		AvatarID:    "owl",
		AccentColor: "cobalt",
	})
	if err != nil {
		t.Fatalf("create guest: %v", err)
	}

	fixedPuzzle, err := lettergrid.PracticePuzzle(777, lettergrid.DifficultyEasy)
	if err != nil {
		t.Fatalf("PracticePuzzle: %v", err)
	}
	solved := lettergrid.SolveBoard(fixedPuzzle)
	if len(solved) < 2 {
		t.Fatalf("expected >= 2 solved words, got %d", len(solved))
	}

	roomMgr := rooms.NewManager(rooms.ManagerOptions{
		CountdownDuration:          30 * time.Millisecond,
		ReconnectGrace:             2 * time.Second,
		LettergridDurationOverride: 10 * time.Second,
		LettergridGenerator: func(_ lettergrid.Difficulty) (lettergrid.Puzzle, error) {
			return fixedPuzzle, nil
		},
	})
	defer roomMgr.Close()

	cfg := config.Config{
		DBPath:        ":memory:",
		Addr:          config.DefaultAddr,
		PublicBaseURL: testPublicBaseURL,
		CookieSecure:  false,
	}
	handler := NewHandler(Dependencies{
		DB:     database,
		Config: cfg,
		Rooms:  roomMgr,
	})
	ts := httptest.NewServer(handler)
	defer ts.Close()

	env := &testAPIEnv{handler: handler}
	loginRec := env.doJSONWithOrigin(t, testPublicBaseURL, http.MethodPost, "/api/v1/auth/login", map[string]string{
		"email":    "lg-h2h@example.com",
		"password": "letter-pass-1234",
	}, nil)
	if loginRec.Code != http.StatusOK {
		t.Fatalf("login = %d", loginRec.Code)
	}
	cookieA := extractSessionCookie(t, loginRec)

	createRec := env.doJSONWithOrigin(t, testPublicBaseURL, http.MethodPost, "/api/v1/rooms", map[string]any{
		"profileId":  host.ID,
		"gameId":     "lettergrid",
		"difficulty": "easy",
	}, cookieA)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create lettergrid room = %d (%s)", createRec.Code, createRec.Body.String())
	}
	var createPayload struct {
		Room rooms.RoomSnapshot `json:"room"`
	}
	_ = json.NewDecoder(createRec.Body).Decode(&createPayload)
	code := createPayload.Room.Code

	cookieHeaderA := cookieA.Name + "=" + cookieA.Value
	wsA, _, err := dialRoomWS(ctx, t, ts.URL, testPublicBaseURL, cookieHeaderA, code, host.ID)
	if err != nil {
		t.Fatalf("dial host ws: %v", err)
	}
	defer func() { _ = wsA.CloseNow() }()

	wsB, _, err := dialRoomWS(ctx, t, ts.URL, testPublicBaseURL, cookieHeaderA, code, guest.ID)
	if err != nil {
		t.Fatalf("dial guest ws: %v", err)
	}
	defer func() { _ = wsB.CloseNow() }()

	readyTrue := true
	sendWSCommand(ctx, t, wsB, rooms.ClientMessage{Type: rooms.MsgTypeReady, Ready: &readyTrue})
	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		return len(s.Players) == 2 && s.Players[1].Ready
	})
	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeStartMatch})

	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool { return s.State == rooms.StatePlaying })
	readWSRoomStateUntil(ctx, t, wsB, func(s rooms.RoomSnapshot, _ []byte) bool { return s.State == rooms.StatePlaying })

	path := make([]rooms.LettergridCellCoord, len(solved[0].Path))
	for i, c := range solved[0].Path {
		path[i] = rooms.LettergridCellCoord{Row: c.Row, Col: c.Col}
	}
	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeSubmitWord, Path: path})
	readWSRoomStateUntil(ctx, t, wsB, func(s rooms.RoomSnapshot, _ []byte) bool {
		return s.Players[0].WordsFound == 1
	})

	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeFinishEarly})
	sendWSCommand(ctx, t, wsB, rooms.ClientMessage{Type: rooms.MsgTypeFinishEarly})

	finA, _ := readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool { return s.State == rooms.StateFinished })
	if finA.LettergridBreakdown == nil || len(finA.LettergridBreakdown.Players) != 2 {
		t.Fatalf("expected lettergridBreakdown on WS finished snapshot, got %+v", finA.LettergridBreakdown)
	}
	if finA.Players[0].Rank == nil || *finA.Players[0].Rank != 1 {
		t.Fatalf("expected host rank 1, got %+v", finA.Players)
	}
}

func TestNonogramsH2HRoomWebSocketIntegration(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "rooms-ng-ws.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	authStore := auth.NewStore(database, nil)
	boot, err := authStore.BootstrapWithPassword(ctx, auth.BootstrapInput{
		HouseholdName: "Nonograms House",
		DisplayName:   "Host",
		Email:         "ng-h2h@example.com",
		Password:      "nonograms-pass-1234",
	}, "")
	if err != nil {
		t.Fatalf("bootstrap: %v", err)
	}
	host := boot.Profiles[0]
	guest, err := authStore.CreateChildProfile(ctx, boot.Household.ID, auth.CreateProfileInput{
		Name:        "Guest",
		AvatarID:    "owl",
		AccentColor: "cobalt",
	})
	if err != nil {
		t.Fatalf("create guest: %v", err)
	}

	fixedPuzzle, err := nonograms.PracticePuzzle(0, nonograms.DifficultyEasy)
	if err != nil {
		t.Fatalf("PracticePuzzle(nonograms): %v", err)
	}

	roomMgr := rooms.NewManager(rooms.ManagerOptions{
		CountdownDuration: 30 * time.Millisecond,
		ReconnectGrace:    2 * time.Second,
		NonogramsGenerator: func(_ nonograms.Difficulty) (nonograms.Puzzle, error) {
			return fixedPuzzle, nil
		},
	})
	defer roomMgr.Close()

	cfg := config.Config{
		DBPath:        ":memory:",
		Addr:          config.DefaultAddr,
		PublicBaseURL: testPublicBaseURL,
		CookieSecure:  false,
	}
	handler := NewHandler(Dependencies{
		DB:     database,
		Config: cfg,
		Rooms:  roomMgr,
	})
	ts := httptest.NewServer(handler)
	defer ts.Close()

	env := &testAPIEnv{handler: handler}
	loginRec := env.doJSONWithOrigin(t, testPublicBaseURL, http.MethodPost, "/api/v1/auth/login", map[string]string{
		"email":    "ng-h2h@example.com",
		"password": "nonograms-pass-1234",
	}, nil)
	if loginRec.Code != http.StatusOK {
		t.Fatalf("login = %d", loginRec.Code)
	}
	cookieA := extractSessionCookie(t, loginRec)

	createRec := env.doJSONWithOrigin(t, testPublicBaseURL, http.MethodPost, "/api/v1/rooms", map[string]any{
		"profileId":  host.ID,
		"gameId":     "nonograms",
		"difficulty": "easy",
	}, cookieA)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create nonograms room = %d (%s)", createRec.Code, createRec.Body.String())
	}
	var createPayload struct {
		Room rooms.RoomSnapshot `json:"room"`
	}
	_ = json.NewDecoder(createRec.Body).Decode(&createPayload)
	code := createPayload.Room.Code

	cookieHeaderA := cookieA.Name + "=" + cookieA.Value
	wsA, _, err := dialRoomWS(ctx, t, ts.URL, testPublicBaseURL, cookieHeaderA, code, host.ID)
	if err != nil {
		t.Fatalf("dial host ws: %v", err)
	}
	defer func() { _ = wsA.CloseNow() }()

	wsB, _, err := dialRoomWS(ctx, t, ts.URL, testPublicBaseURL, cookieHeaderA, code, guest.ID)
	if err != nil {
		t.Fatalf("dial guest ws: %v", err)
	}
	defer func() { _ = wsB.CloseNow() }()

	readyTrue := true
	sendWSCommand(ctx, t, wsB, rooms.ClientMessage{Type: rooms.MsgTypeReady, Ready: &readyTrue})
	readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool {
		return len(s.Players) == 2 && s.Players[1].Ready
	})
	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeStartMatch})

	playA, rawA := readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool { return s.State == rooms.StatePlaying })
	if playA.NonogramsPuzzle == nil || len(playA.NonogramsPuzzle.Solution) != 0 || strings.Contains(string(rawA), `"solution"`) {
		t.Fatalf("WS playing snapshot leaked solution: %s", string(rawA))
	}
	readWSRoomStateUntil(ctx, t, wsB, func(s rooms.RoomSnapshot, _ []byte) bool { return s.State == rooms.StatePlaying })

	half := max(1, fixedPuzzle.TotalFilled/2)
	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeProgress, FilledCount: &half})
	readWSRoomStateUntil(ctx, t, wsB, func(s rooms.RoomSnapshot, _ []byte) bool {
		return s.Players[0].Progress > 0
	})

	sendWSCommand(ctx, t, wsA, rooms.ClientMessage{Type: rooms.MsgTypeSubmitSolution, Grid: fixedPuzzle.Solution})
	sendWSCommand(ctx, t, wsB, rooms.ClientMessage{Type: rooms.MsgTypeSubmitSolution, Grid: fixedPuzzle.Solution})

	finA, _ := readWSRoomStateUntil(ctx, t, wsA, func(s rooms.RoomSnapshot, _ []byte) bool { return s.State == rooms.StateFinished })
	if finA.NonogramsPuzzle == nil || len(finA.NonogramsPuzzle.Solution) != len(fixedPuzzle.Solution) {
		t.Fatalf("expected revealed nonograms solution on WS finish, got %+v", finA.NonogramsPuzzle)
	}
	if finA.Players[0].Rank == nil || *finA.Players[0].Rank != 1 {
		t.Fatalf("expected host rank 1, got %+v", finA.Players)
	}
}
