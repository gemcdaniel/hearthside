package rooms

import (
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/sudoku"
)

func deterministicGenerator() func(sudoku.Difficulty) (sudoku.PuzzleRecord, error) {
	var mu sync.Mutex
	var seq uint64 = 100
	return func(diff sudoku.Difficulty) (sudoku.PuzzleRecord, error) {
		mu.Lock()
		seq++
		seed := seq
		mu.Unlock()
		return sudoku.GenerateWithOptions(seed, diff, sudoku.GenerateOptions{
			Symmetry:     sudoku.SymmetryMixed,
			EasyMinClues: sudoku.DefaultEasyMinClues,
		})
	}
}

func readLatestRoomSnapshot(t *testing.T, sub *Subscription, timeout time.Duration) (RoomSnapshot, []byte) {
	t.Helper()
	timer := time.NewTimer(timeout)
	defer timer.Stop()

	for {
		select {
		case payload := <-sub.SendCh:
			var msg ServerMessage
			if err := json.Unmarshal(payload, &msg); err != nil {
				t.Fatalf("unmarshal ServerMessage: %v", err)
			}
			if msg.Type == MsgTypeRoomState && msg.Room != nil {
				return *msg.Room, payload
			}
		case <-sub.Done:
			t.Fatalf("subscription closed unexpectedly while waiting for room_state")
		case <-timer.C:
			t.Fatalf("timed out waiting for room_state message")
		}
	}
}

func waitForRoomCondition(t *testing.T, sub *Subscription, timeout time.Duration, pred func(RoomSnapshot, []byte) bool) (RoomSnapshot, []byte) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for {
		rem := time.Until(deadline)
		if rem <= 0 {
			t.Fatalf("timed out waiting for room condition")
		}
		snap, raw := readLatestRoomSnapshot(t, sub, rem)
		if pred(snap, raw) {
			return snap, raw
		}
	}
}

func drainMessages(sub *Subscription) {
	for {
		select {
		case <-sub.SendCh:
		default:
			return
		}
	}
}

func TestGenerateAndNormalizeRoomCode(t *testing.T) {
	seen := make(map[string]struct{})
	for range 50 {
		code, err := GenerateRoomCode()
		if err != nil {
			t.Fatalf("GenerateRoomCode: %v", err)
		}
		if len(code) != RoomCodeLength {
			t.Fatalf("code length = %d, want %d", len(code), RoomCodeLength)
		}
		for i := range len(code) {
			if strings.ContainsRune("0O1IL", rune(code[i])) {
				t.Fatalf("code %q contains ambiguous character %c", code, code[i])
			}
		}
		seen[code] = struct{}{}
	}
	if len(seen) < 45 {
		t.Fatalf("expected high uniqueness across generated codes, got %d", len(seen))
	}

	norm, err := NormalizeCode("  k7m-4p2 ")
	if err != nil || norm != "K7M4P2" {
		t.Fatalf("NormalizeCode = (%q, %v), want (K7M4P2, nil)", norm, err)
	}

	for _, bad := range []string{"", "ABC", "ABCDEFG", "K7M4O2", "K7M402", "K7M4I2", "K7M4L2", "K7M412"} {
		if _, err := NormalizeCode(bad); !errors.Is(err, ErrInvalidRoomCode) {
			t.Fatalf("NormalizeCode(%q) = %v, want ErrInvalidRoomCode", bad, err)
		}
	}
}

func TestRoomLifecycleCapacityCountdownSpoilerFreeAndFinish(t *testing.T) {
	mgr := NewManager(ManagerOptions{
		CountdownDuration: 30 * time.Millisecond,
		ReconnectGrace:    200 * time.Millisecond,
		PuzzleGenerator:   deterministicGenerator(),
	})
	defer mgr.Close()

	host := PlayerIdentity{ProfileID: "p1", Nickname: "Host Fox", AvatarID: "fox", AccentColor: "terracotta"}
	created, err := mgr.CreateRoom(host, "easy", false)
	if err != nil {
		t.Fatalf("CreateRoom: %v", err)
	}
	if created.State != StateLobby || created.HostProfileID != "p1" || created.HintsAllowed {
		t.Fatalf("unexpected created snapshot: %+v", created)
	}

	p1Sub, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	p2 := PlayerIdentity{ProfileID: "p2", Nickname: "Otter", AvatarID: "otter", AccentColor: "sage", IsChild: true}
	p2Sub, err := mgr.JoinOrReconnect(created.Code, p2)
	if err != nil {
		t.Fatalf("p2 join: %v", err)
	}
	p3 := PlayerIdentity{ProfileID: "p3", Nickname: "Owl", AvatarID: "owl", AccentColor: "cobalt"}
	if _, err := mgr.JoinOrReconnect(created.Code, p3); err != nil {
		t.Fatalf("p3 join: %v", err)
	}
	p4 := PlayerIdentity{ProfileID: "p4", Nickname: "Bear", AvatarID: "bear", AccentColor: "plum"}
	if _, err := mgr.JoinOrReconnect(created.Code, p4); err != nil {
		t.Fatalf("p4 join: %v", err)
	}

	// 5th player hits room capacity limit.
	p5 := PlayerIdentity{ProfileID: "p5", Nickname: "Panda", AvatarID: "panda", AccentColor: "amber"}
	if _, err := mgr.JoinOrReconnect(created.Code, p5); !errors.Is(err, ErrRoomFull) {
		t.Fatalf("5th player join = %v, want ErrRoomFull", err)
	}

	// Non-host cannot update settings or start.
	if err := mgr.HandleMessage(created.Code, p2.ProfileID, 1, ClientMessage{Type: MsgTypeUpdateSettings, Difficulty: "hard"}); !errors.Is(err, ErrNotHost) {
		t.Fatalf("non-host update_settings = %v, want ErrNotHost", err)
	}
	if err := mgr.HandleMessage(created.Code, p2.ProfileID, 1, ClientMessage{Type: MsgTypeStartMatch}); !errors.Is(err, ErrNotHost) {
		t.Fatalf("non-host start_match = %v, want ErrNotHost", err)
	}

	// Cannot start without all ready unless force=true.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, p1Sub.ConnID, ClientMessage{Type: MsgTypeStartMatch}); !errors.Is(err, ErrNotAllReady) {
		t.Fatalf("start_match before ready = %v, want ErrNotAllReady", err)
	}

	// Host updates rules and force-starts with 4 connected players.
	hintsOn := true
	if err := mgr.HandleMessage(created.Code, host.ProfileID, p1Sub.ConnID, ClientMessage{
		Type:         MsgTypeUpdateSettings,
		Difficulty:   "medium",
		HintsAllowed: &hintsOn,
	}); err != nil {
		t.Fatalf("update_settings: %v", err)
	}

	drainMessages(p1Sub)
	drainMessages(p2Sub)

	if err := mgr.HandleMessage(created.Code, host.ProfileID, p1Sub.ConnID, ClientMessage{
		Type:  MsgTypeStartMatch,
		Force: true,
	}); err != nil {
		t.Fatalf("force start_match: %v", err)
	}

	// Verify countdown snapshot delivers puzzle without solution.
	countdownSnap, rawCountdown := waitForRoomCondition(t, p1Sub, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateCountdown
	})
	if countdownSnap.Puzzle == nil || !countdownSnap.Puzzle.HintsAllowed || countdownSnap.Puzzle.Difficulty != sudoku.DifficultyMedium {
		t.Fatalf("unexpected countdown puzzle: %+v", countdownSnap.Puzzle)
	}
	if countdownSnap.StartAt == nil {
		t.Fatalf("expected startAt during countdown")
	}

	// Lookup internal solution only to assert it never leaks over the wire AND to test validation.
	mgr.mu.RLock()
	internalRoom := mgr.rooms[created.Code]
	internalRoom.mu.Lock()
	canonicalSolution := internalRoom.puzzle.solution
	puzzleID := internalRoom.puzzle.snapshot.PuzzleID
	internalRoom.mu.Unlock()
	mgr.mu.RUnlock()

	if strings.Contains(string(rawCountdown), canonicalSolution) || strings.Contains(string(rawCountdown), `"solution"`) {
		t.Fatalf("countdown payload leaked solution: %s", string(rawCountdown))
	}

	// New player cannot join once match started.
	if err := mgr.CanJoin(created.Code, "p6"); !errors.Is(err, ErrMatchInProgress) {
		t.Fatalf("CanJoin mid-match = %v, want ErrMatchInProgress", err)
	}

	// Wait for transition to playing.
	playingSnap, _ := waitForRoomCondition(t, p1Sub, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StatePlaying
	})
	if playingSnap.Puzzle.PuzzleID != puzzleID {
		t.Fatalf("puzzleId changed during playing transition")
	}

	// Progress clamps to 0..100 without exposing digits or cell coordinates.
	countOver := 150
	if err := mgr.HandleMessage(created.Code, p2.ProfileID, p2Sub.ConnID, ClientMessage{
		Type:        MsgTypeProgress,
		FilledCount: &countOver,
	}); err != nil {
		t.Fatalf("progress clamp: %v", err)
	}
	progSnap, rawProg := waitForRoomCondition(t, p1Sub, time.Second, func(s RoomSnapshot, _ []byte) bool {
		for _, p := range s.Players {
			if p.ProfileID == p2.ProfileID && p.Progress == 100 {
				return true
			}
		}
		return false
	})
	_ = progSnap
	if strings.Contains(string(rawProg), canonicalSolution) {
		t.Fatalf("progress payload leaked solution")
	}

	// Wrong solution rejected cleanly.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, p1Sub.ConnID, ClientMessage{
		Type:         MsgTypeSubmitSolution,
		SolutionGrid: strings.Repeat("1", 81),
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("wrong solution = %v, want ErrInvalidSolution", err)
	}

	// P2 finishes first (#1), then P1 (#2). Leave P3 & P4 to leave explicitly so room finishes.
	if err := mgr.HandleMessage(created.Code, p2.ProfileID, p2Sub.ConnID, ClientMessage{
		Type:         MsgTypeSubmitSolution,
		SolutionGrid: canonicalSolution,
	}); err != nil {
		t.Fatalf("p2 valid finish: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, host.ProfileID, p1Sub.ConnID, ClientMessage{
		Type:         MsgTypeSubmitSolution,
		SolutionGrid: canonicalSolution,
	}); err != nil {
		t.Fatalf("host valid finish: %v", err)
	}

	// Forfeit P3 and P4 so match completes cleanly.
	if err := mgr.HandleMessage(created.Code, "p3", 1, ClientMessage{Type: MsgTypeLeave}); err != nil {
		t.Fatalf("p3 leave: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, "p4", 1, ClientMessage{Type: MsgTypeLeave}); err != nil {
		t.Fatalf("p4 leave: %v", err)
	}

	finishedSnap, _ := waitForRoomCondition(t, p1Sub, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateFinished
	})

	ranks := make(map[string]int)
	for _, p := range finishedSnap.Players {
		if p.Rank != nil {
			ranks[p.ProfileID] = *p.Rank
		}
	}
	if ranks["p2"] != 1 || ranks["p1"] != 2 {
		t.Fatalf("unexpected podium ranks: %+v", ranks)
	}

	// Rematch resets back to lobby with only connected non-forfeited players, then starting serves a new puzzleId.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, p1Sub.ConnID, ClientMessage{Type: MsgTypeRematch}); err != nil {
		t.Fatalf("rematch: %v", err)
	}
	lobbySnap, _ := waitForRoomCondition(t, p1Sub, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateLobby
	})
	if len(lobbySnap.Players) != 2 || lobbySnap.Puzzle != nil {
		t.Fatalf("unexpected rematch lobby state: %+v", lobbySnap)
	}

	if err := mgr.HandleMessage(created.Code, host.ProfileID, p1Sub.ConnID, ClientMessage{Type: MsgTypeStartMatch, Force: true}); err != nil {
		t.Fatalf("second match start: %v", err)
	}
	secondMatch, _ := waitForRoomCondition(t, p1Sub, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.MatchNumber == 2 && s.Puzzle != nil
	})
	if secondMatch.Puzzle.PuzzleID == puzzleID {
		t.Fatalf("expected rematch to generate a fresh puzzleId, got same %q", puzzleID)
	}
}

func TestReconnectWithinGraceAndGraceExpiry(t *testing.T) {
	mgr := NewManager(ManagerOptions{
		CountdownDuration: 10 * time.Millisecond,
		ReconnectGrace:    90 * time.Millisecond,
		PuzzleGenerator:   deterministicGenerator(),
	})
	defer mgr.Close()

	p1 := PlayerIdentity{ProfileID: "p1", Nickname: "Alice"}
	p2 := PlayerIdentity{ProfileID: "p2", Nickname: "Bob"}

	created, err := mgr.CreateRoom(p1, "easy", false)
	if err != nil {
		t.Fatalf("CreateRoom: %v", err)
	}
	p1Sub, err := mgr.JoinOrReconnect(created.Code, p1)
	if err != nil {
		t.Fatalf("p1 join: %v", err)
	}
	p2Sub, err := mgr.JoinOrReconnect(created.Code, p2)
	if err != nil {
		t.Fatalf("p2 join: %v", err)
	}

	readyTrue := true
	if err := mgr.HandleMessage(created.Code, p2.ProfileID, p2Sub.ConnID, ClientMessage{Type: MsgTypeReady, Ready: &readyTrue}); err != nil {
		t.Fatalf("p2 ready: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, p1.ProfileID, p1Sub.ConnID, ClientMessage{Type: MsgTypeStartMatch}); err != nil {
		t.Fatalf("start_match: %v", err)
	}
	waitForRoomCondition(t, p1Sub, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StatePlaying
	})

	// P2 drops connection during active play -> marked disconnected with reconnectDeadline.
	oldConnID := p2Sub.ConnID
	mgr.Disconnect(created.Code, p2.ProfileID, oldConnID)
	discSnap, _ := waitForRoomCondition(t, p1Sub, time.Second, func(s RoomSnapshot, _ []byte) bool {
		for _, p := range s.Players {
			if p.ProfileID == p2.ProfileID && !p.Connected && p.ReconnectDeadline != nil && p.Status == PlayerActive {
				return true
			}
		}
		return false
	})
	if discSnap.State != StatePlaying {
		t.Fatalf("room should remain playing during grace window, got %s", discSnap.State)
	}

	// Reconnect within 90ms grace restores seat with full puzzle clues.
	p2Reconn, err := mgr.JoinOrReconnect(created.Code, p2)
	if err != nil {
		t.Fatalf("p2 reconnect inside grace: %v", err)
	}
	reconnSnap, _ := waitForRoomCondition(t, p2Reconn, time.Second, func(s RoomSnapshot, _ []byte) bool {
		for _, p := range s.Players {
			if p.ProfileID == p2.ProfileID && p.Connected && p.ReconnectDeadline == nil {
				return true
			}
		}
		return false
	})
	if reconnSnap.Puzzle == nil || len(reconnSnap.Puzzle.Clues) != 81 {
		t.Fatalf("expected full puzzle clues on reconnect, got %+v", reconnSnap.Puzzle)
	}

	// Wait longer than 90ms while connected -> stale timer from oldConnID must NOT forfeit P2.
	time.Sleep(120 * time.Millisecond)
	mgr.Disconnect(created.Code, p2.ProfileID, oldConnID) // stale connID disconnect must be ignored
	summary, err := mgr.GetSummary(created.Code, p2.ProfileID)
	if err != nil || !summary.Joinable {
		t.Fatalf("expected connected P2 seat intact after stale disconnect, got (%+v, %v)", summary, err)
	}

	// Now disconnect active P2 connID and let grace expire -> marked forfeited.
	mgr.Disconnect(created.Code, p2.ProfileID, p2Reconn.ConnID)
	waitForRoomCondition(t, p1Sub, time.Second, func(s RoomSnapshot, _ []byte) bool {
		for _, p := range s.Players {
			if p.ProfileID == p2.ProfileID && p.Status == PlayerForfeited {
				return true
			}
		}
		return false
	})

	// P2 cannot rejoin after forfeit.
	if err := mgr.CanJoin(created.Code, p2.ProfileID); !errors.Is(err, ErrPlayerForfeited) {
		t.Fatalf("CanJoin after forfeit = %v, want ErrPlayerForfeited", err)
	}
}

func TestSweepExpiredRooms(t *testing.T) {
	now := time.Date(2026, 12, 12, 15, 0, 0, 0, time.UTC)
	var mu sync.Mutex
	nowFn := func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		return now
	}

	mgr := NewManager(ManagerOptions{
		Now:             nowFn,
		EmptyRoomTTL:    1 * time.Minute,
		IdleRoomTTL:     5 * time.Minute,
		SweepInterval:   20 * time.Millisecond,
		PuzzleGenerator: deterministicGenerator(),
	})
	defer mgr.Close()

	created, err := mgr.CreateRoom(PlayerIdentity{ProfileID: "p1", Nickname: "Host"}, "easy", false)
	if err != nil {
		t.Fatalf("CreateRoom: %v", err)
	}

	mu.Lock()
	now = now.Add(2 * time.Minute)
	mu.Unlock()

	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		if _, err := mgr.GetSummary(created.Code, ""); errors.Is(err, ErrRoomNotFound) {
			return
		}
		time.Sleep(15 * time.Millisecond)
	}
	t.Fatalf("expected empty room %s to be swept after EmptyRoomTTL", created.Code)
}
