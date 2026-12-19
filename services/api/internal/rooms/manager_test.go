package rooms

import (
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/clearings"
	"github.com/gemcdaniel/hearthside/engine/crowns"
	"github.com/gemcdaniel/hearthside/engine/lettergrid"
	"github.com/gemcdaniel/hearthside/engine/nonograms"
	"github.com/gemcdaniel/hearthside/engine/sudoku"
	"github.com/gemcdaniel/hearthside/engine/wordsearch"
	"github.com/gemcdaniel/hearthside/engine/wordtiles"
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

func TestWordtilesRoomLifecycleRankingSpoilerFreeAndReconnect(t *testing.T) {
	t.Parallel()

	targets := []string{"CRANE", "SLATE"}
	var matchIdx int
	var genMu sync.Mutex

	mgr := NewManager(ManagerOptions{
		CountdownDuration: 30 * time.Millisecond,
		ReconnectGrace:    200 * time.Millisecond,
		WordtilesGenerator: func(mode wordtiles.Mode) (wordtiles.Puzzle, error) {
			genMu.Lock()
			defer genMu.Unlock()
			target := targets[matchIdx%len(targets)]
			matchIdx++
			return wordtiles.Puzzle{
				ID:         "wt-room-test-" + string(rune('0'+matchIdx)),
				Mode:       mode,
				WordLength: 5,
				BoardCount: 1,
				MaxGuesses: 6,
				Targets:    []string{target},
			}, nil
		},
	})
	defer mgr.Close()

	host := PlayerIdentity{ProfileID: "p1", Nickname: "Robin", AvatarID: "fox", AccentColor: "amber"}
	guest := PlayerIdentity{ProfileID: "p2", Nickname: "Pip", AvatarID: "hearth", AccentColor: "cobalt"}

	created, err := mgr.CreateRoomWithOptions(host, CreateRoomOptions{
		GameID:        GameWordtiles,
		WordtilesMode: "5-letter",
		HardMode:      false,
	})
	if err != nil {
		t.Fatalf("CreateRoomWithOptions: %v", err)
	}
	if created.GameID != GameWordtiles || created.WordtilesMode != wordtiles.Mode5Letter {
		t.Fatalf("unexpected created room: %+v", created)
	}

	sub1, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	sub2, err := mgr.JoinOrReconnect(created.Code, guest)
	if err != nil {
		t.Fatalf("guest join: %v", err)
	}

	// Host enables Hard Mode in lobby.
	hmTrue := true
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type:     MsgTypeUpdateSettings,
		HardMode: &hmTrue,
	}); err != nil {
		t.Fatalf("update settings: %v", err)
	}

	readyTrue := true
	if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2.ConnID, ClientMessage{
		Type:  MsgTypeReady,
		Ready: &readyTrue,
	}); err != nil {
		t.Fatalf("guest ready: %v", err)
	}

	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type: MsgTypeStartMatch,
	}); err != nil {
		t.Fatalf("start match: %v", err)
	}

	playing1, raw1 := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StatePlaying
	})
	_, raw2 := waitForRoomCondition(t, sub2, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StatePlaying
	})
	if playing1.WordtilesPuzzle == nil || playing1.WordtilesPuzzle.WordLength != 5 || !playing1.WordtilesPuzzle.HardMode {
		t.Fatalf("unexpected wordtiles puzzle snapshot: %+v", playing1.WordtilesPuzzle)
	}
	if strings.Contains(string(raw1), "CRANE") || strings.Contains(string(raw2), "CRANE") {
		t.Fatalf("target CRANE leaked during playing state")
	}

	// Non-dictionary word rejects with ErrInvalidWord.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type: MsgTypeSubmitGuess,
		Word: "ZZZZZ",
	}); !errors.Is(err, ErrInvalidWord) {
		t.Fatalf("expected ErrInvalidWord, got %v", err)
	}

	// Host guesses CHIME (reveals C at 0, E at 4).
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type: MsgTypeSubmitGuess,
		Word: "CHIME",
	}); err != nil {
		t.Fatalf("host guess 1: %v", err)
	}
	// Guest receives spoiler-free color pips with zero letters of CHIME.
	guestAfterHostG1, rawGuestAfter := readLatestRoomSnapshot(t, sub2, time.Second)
	if strings.Contains(string(rawGuestAfter), "CHIME") {
		t.Fatalf("guessed word CHIME leaked into opponent broadcast: %s", string(rawGuestAfter))
	}
	if guestAfterHostG1.Players[0].GuessesUsed != 1 || len(guestAfterHostG1.Players[0].Pips) != 1 {
		t.Fatalf("expected host pip row on guest snapshot, got %+v", guestAfterHostG1.Players[0])
	}

	// Host Hard Mode violation (STOMP omits C and E).
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type: MsgTypeSubmitGuess,
		Word: "STOMP",
	}); !errors.Is(err, ErrHardModeViolation) {
		t.Fatalf("expected ErrHardModeViolation, got %v", err)
	}

	// Guest solves in 3 guesses FIRST (STOMP, CHIME, CRANE).
	for _, w := range []string{"STOMP", "CHIME", "CRANE"} {
		if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2.ConnID, ClientMessage{
			Type: MsgTypeSubmitGuess,
			Word: w,
		}); err != nil {
			t.Fatalf("guest guess %s: %v", w, err)
		}
	}

	// Host disconnects & reconnects mid-match -> restores full guess history (CHIME).
	mgr.Disconnect(created.Code, host.ProfileID, sub1.ConnID)
	sub1Re, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("host reconnect: %v", err)
	}
	reSnap, _ := readLatestRoomSnapshot(t, sub1Re, time.Second)
	if reSnap.MyWordtiles == nil || len(reSnap.MyWordtiles.Rows) != 1 || reSnap.MyWordtiles.Rows[0].Word != "CHIME" {
		t.Fatalf("expected restored guess history on reconnect, got %+v", reSnap.MyWordtiles)
	}

	// Host solves in 2 guesses SECOND (CRANE) -> fewest guesses ranks Host #1 ahead of Guest #2!
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1Re.ConnID, ClientMessage{
		Type: MsgTypeSubmitGuess,
		Word: "CRANE",
	}); err != nil {
		t.Fatalf("host winning guess: %v", err)
	}

	finishedSnap, _ := waitForRoomCondition(t, sub1Re, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateFinished
	})
	if finishedSnap.MyWordtiles == nil || len(finishedSnap.MyWordtiles.Targets) != 1 || finishedSnap.MyWordtiles.Targets[0] != "CRANE" {
		t.Fatalf("expected target CRANE revealed on finish, got %+v", finishedSnap.MyWordtiles)
	}
	if *finishedSnap.Players[0].Rank != 1 || *finishedSnap.Players[1].Rank != 2 {
		t.Fatalf("expected Host #1 (2 guesses) ahead of Guest #2 (3 guesses), got ranks %d, %d",
			*finishedSnap.Players[0].Rank, *finishedSnap.Players[1].Rank)
	}

	// Rematch resets to lobby and generates fresh target SLATE.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1Re.ConnID, ClientMessage{
		Type: MsgTypeRematch,
	}); err != nil {
		t.Fatalf("rematch: %v", err)
	}
	rematchSnap, _ := waitForRoomCondition(t, sub1Re, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateLobby
	})
	if rematchSnap.State != StateLobby || rematchSnap.MyWordtiles != nil {
		t.Fatalf("expected clean lobby on rematch, got %+v", rematchSnap)
	}
}

func TestListVisibleRoomsPrivacyAndSeated(t *testing.T) {
	mgr := NewManager(ManagerOptions{
		CountdownDuration: 50 * time.Millisecond,
		ReconnectGrace:    time.Second,
	})
	defer mgr.Close()

	hostA := PlayerIdentity{ProfileID: "p-a1", HouseholdID: "hh-a", Nickname: "Alex", AvatarID: "fox", AccentColor: "terracotta"}
	memberA := PlayerIdentity{ProfileID: "p-a2", HouseholdID: "hh-a", Nickname: "Sam", AvatarID: "otter", AccentColor: "cobalt"}
	outsiderB := PlayerIdentity{ProfileID: "p-b1", HouseholdID: "hh-b", Nickname: "Blair", AvatarID: "owl", AccentColor: "forest"}

	roomA, err := mgr.CreateRoomWithOptions(hostA, CreateRoomOptions{
		GameID:        GameWordtiles,
		WordtilesMode: "5-letter",
	})
	if err != nil {
		t.Fatalf("create roomA: %v", err)
	}

	// Same household sees the open lobby room; different household does not.
	visA := mgr.ListVisibleRooms("hh-a", memberA.ProfileID)
	if len(visA) != 1 || visA[0].Code != roomA.Code || visA[0].Seated || visA[0].HostAvatarID != "fox" {
		t.Fatalf("expected household A member to see roomA lobby, got %+v", visA)
	}
	if visB := mgr.ListVisibleRooms("hh-b", outsiderB.ProfileID); len(visB) != 0 {
		t.Fatalf("expected household B not to see unjoined roomA, got %+v", visB)
	}

	// Once outsiderB joins via code, outsiderB sees it with Seated: true even after match starts.
	subA, err := mgr.JoinOrReconnect(roomA.Code, hostA)
	if err != nil {
		t.Fatalf("join hostA: %v", err)
	}
	subB, err := mgr.JoinOrReconnect(roomA.Code, outsiderB)
	if err != nil {
		t.Fatalf("join outsiderB: %v", err)
	}
	ready := true
	if err := mgr.HandleMessage(roomA.Code, outsiderB.ProfileID, subB.ConnID, ClientMessage{Type: MsgTypeReady, Ready: &ready}); err != nil {
		t.Fatalf("ready outsiderB: %v", err)
	}
	if err := mgr.HandleMessage(roomA.Code, hostA.ProfileID, subA.ConnID, ClientMessage{Type: MsgTypeStartMatch}); err != nil {
		t.Fatalf("start match: %v", err)
	}

	// Non-seated memberA no longer sees roomA once playing; seated outsiderB does with Seated: true.
	if visAPlaying := mgr.ListVisibleRooms("hh-a", memberA.ProfileID); len(visAPlaying) != 0 {
		t.Fatalf("expected non-seated memberA not to see playing roomA, got %+v", visAPlaying)
	}
	visBSeated := mgr.ListVisibleRooms("hh-b", outsiderB.ProfileID)
	if len(visBSeated) != 1 || !visBSeated[0].Seated || !visBSeated[0].Joinable {
		t.Fatalf("expected seated outsiderB to see playing roomA for rejoin, got %+v", visBSeated)
	}
}

func TestWordsearchRoomLifecycleSpoilerFreeProgressReconnectAndRematch(t *testing.T) {
	var seq uint64 = 10
	mgr := NewManager(ManagerOptions{
		CountdownDuration: 50 * time.Millisecond,
		ReconnectGrace:    2 * time.Second,
		WordsearchGenerator: func(diff wordsearch.Difficulty, theme string) (wordsearch.Puzzle, error) {
			seq++
			return wordsearch.PracticePuzzle(seq, diff, theme)
		},
	})
	defer mgr.Close()

	host := PlayerIdentity{ProfileID: "p-ws-1", HouseholdID: "hh-1", Nickname: "Alex", AvatarID: "fox", AccentColor: "terracotta"}
	guest := PlayerIdentity{ProfileID: "p-ws-2", HouseholdID: "hh-1", Nickname: "Sam", AvatarID: "otter", AccentColor: "cobalt"}

	created, err := mgr.CreateRoomWithOptions(host, CreateRoomOptions{
		GameID:          GameWordsearch,
		Difficulty:      "easy",
		WordsearchTheme: "animals",
	})
	if err != nil {
		t.Fatalf("CreateRoomWithOptions(wordsearch): %v", err)
	}
	if created.GameID != GameWordsearch || created.WordsearchTheme != "animals" {
		t.Fatalf("unexpected created wordsearch room: %+v", created)
	}

	sub1, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("join host: %v", err)
	}
	sub2, err := mgr.JoinOrReconnect(created.Code, guest)
	if err != nil {
		t.Fatalf("join guest: %v", err)
	}

	// Host updates theme to space in lobby; guest readies up and host starts.
	spaceTheme := "space"
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type:            MsgTypeUpdateSettings,
		Difficulty:      "easy",
		WordsearchTheme: &spaceTheme,
	}); err != nil {
		t.Fatalf("update_settings: %v", err)
	}
	ready := true
	if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2.ConnID, ClientMessage{
		Type:  MsgTypeReady,
		Ready: &ready,
	}); err != nil {
		t.Fatalf("ready: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type: MsgTypeStartMatch,
	}); err != nil {
		t.Fatalf("start_match: %v", err)
	}

	playSnap, playRaw := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StatePlaying
	})
	if playSnap.WordsearchPuzzle == nil || len(playSnap.WordsearchPuzzle.Words) == 0 {
		t.Fatalf("expected wordsearchPuzzle on playing snapshot, got %+v", playSnap)
	}
	if strings.Contains(string(playRaw), `"placements"`) {
		t.Fatalf("broadcast leaked canonical placements: %s", string(playRaw))
	}

	// Look up canonical puzzle placements from manager for test verification.
	mgr.mu.RLock()
	r := mgr.rooms[created.Code]
	mgr.mu.RUnlock()
	r.mu.Lock()
	canonicalPuzzle := r.wsPuzzle.puzzle
	r.mu.Unlock()

	totalWords := len(canonicalPuzzle.Words)
	selections := make([]FoundSelection, len(canonicalPuzzle.Placements))
	for i, pl := range canonicalPuzzle.Placements {
		selections[i] = FoundSelection{
			StartRow: pl.Start.Row,
			StartCol: pl.Start.Col,
			EndRow:   pl.End.Row,
			EndCol:   pl.End.Col,
		}
	}

	// Host reports foundCount=2 -> spoiler-free broadcast updates guest without leaking words or coordinates.
	two := 2
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type:        MsgTypeProgress,
		FilledCount: &two,
	}); err != nil {
		t.Fatalf("progress: %v", err)
	}
	guestProgSnap, guestProgRaw := waitForRoomCondition(t, sub2, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.Players[0].FoundCount == 2
	})
	if guestProgSnap.Players[0].TotalWords != totalWords || guestProgSnap.Players[0].Progress <= 0 {
		t.Fatalf("unexpected spoiler-free progress snapshot: %+v", guestProgSnap.Players[0])
	}
	if strings.Contains(string(guestProgRaw), `"startRow"`) || strings.Contains(string(guestProgRaw), `"placements"`) {
		t.Fatalf("progress broadcast leaked coordinates: %s", string(guestProgRaw))
	}

	// Tampered/incomplete submit_solution rejected with ErrInvalidSolution.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type:            MsgTypeSubmitSolution,
		FoundSelections: selections[:1],
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for incomplete submission, got %v", err)
	}

	// Guest disconnects and reconnects within grace window -> restores WordsearchPuzzle.
	mgr.Disconnect(created.Code, guest.ProfileID, sub2.ConnID)
	sub2Re, err := mgr.JoinOrReconnect(created.Code, guest)
	if err != nil {
		t.Fatalf("reconnect guest: %v", err)
	}
	reSnap, _ := readLatestRoomSnapshot(t, sub2Re, time.Second)
	if reSnap.WordsearchPuzzle == nil || reSnap.WordsearchPuzzle.PuzzleID != canonicalPuzzle.ID {
		t.Fatalf("expected restored wordsearch puzzle on reconnect, got %+v", reSnap.WordsearchPuzzle)
	}

	// Host and Guest both submit valid selections -> Host #1, Guest #2, state=finished.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type:            MsgTypeSubmitSolution,
		FoundSelections: selections,
	}); err != nil {
		t.Fatalf("host submit_solution: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2Re.ConnID, ClientMessage{
		Type:            MsgTypeSubmitSolution,
		FoundSelections: selections,
	}); err != nil {
		t.Fatalf("guest submit_solution: %v", err)
	}

	finSnap, _ := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateFinished
	})
	if *finSnap.Players[0].Rank != 1 || *finSnap.Players[1].Rank != 2 || finSnap.Players[0].FoundCount != totalWords {
		t.Fatalf("unexpected finished standings: %+v", finSnap.Players)
	}

	// Rematch resets to lobby.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type: MsgTypeRematch,
	}); err != nil {
		t.Fatalf("rematch: %v", err)
	}
	rematchSnap, _ := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateLobby
	})
	if rematchSnap.State != StateLobby || rematchSnap.WordsearchPuzzle != nil {
		t.Fatalf("expected clean lobby after rematch, got %+v", rematchSnap)
	}
}

func TestLettergridRoomLifecycleScoringBreakdownAndReconnect(t *testing.T) {
	var mu sync.Mutex
	var seq uint64 = 500
	var lastPuzzle lettergrid.Puzzle

	mgr := NewManager(ManagerOptions{
		CountdownDuration:          30 * time.Millisecond,
		ReconnectGrace:             2 * time.Second,
		LettergridDurationOverride: 5 * time.Second,
		LettergridGenerator: func(diff lettergrid.Difficulty) (lettergrid.Puzzle, error) {
			mu.Lock()
			seq++
			seed := seq
			mu.Unlock()
			p, err := lettergrid.PracticePuzzle(seed, diff)
			if err == nil {
				mu.Lock()
				lastPuzzle = p
				mu.Unlock()
			}
			return p, err
		},
	})
	defer mgr.Close()

	host := PlayerIdentity{ProfileID: "lg-h", HouseholdID: "hh-1", Nickname: "Host"}
	guest := PlayerIdentity{ProfileID: "lg-g", HouseholdID: "hh-2", Nickname: "Guest"}

	created, err := mgr.CreateRoomWithOptions(host, CreateRoomOptions{
		GameID:     GameLettergrid,
		Difficulty: "easy",
	})
	if err != nil {
		t.Fatalf("CreateRoomWithOptions(lettergrid): %v", err)
	}
	if created.GameID != GameLettergrid || created.Difficulty != "easy" {
		t.Fatalf("unexpected created lettergrid room: %+v", created)
	}

	sub1, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	sub2, err := mgr.JoinOrReconnect(created.Code, guest)
	if err != nil {
		t.Fatalf("guest join: %v", err)
	}

	ready := true
	if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2.ConnID, ClientMessage{Type: MsgTypeReady, Ready: &ready}); err != nil {
		t.Fatalf("guest ready: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{Type: MsgTypeStartMatch}); err != nil {
		t.Fatalf("start_match: %v", err)
	}

	playSnap, _ := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StatePlaying
	})
	if playSnap.LettergridPuzzle == nil || playSnap.EndsAt == nil {
		t.Fatalf("expected lettergridPuzzle and endsAt on playing snapshot, got %+v", playSnap)
	}

	mu.Lock()
	canonical := lastPuzzle
	mu.Unlock()
	solved := lettergrid.SolveBoard(canonical)
	if len(solved) < 4 {
		t.Fatalf("expected >= 4 solved words on lettergrid room board, got %d", len(solved))
	}
	toPath := func(coords []lettergrid.CellCoord) []LettergridCellCoord {
		out := make([]LettergridCellCoord, len(coords))
		for i, c := range coords {
			out[i] = LettergridCellCoord{Row: c.Row, Col: c.Col}
		}
		return out
	}

	// Host submits solved[0] (shared) and solved[1] (unique to host).
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type: MsgTypeSubmitWord,
		Path: toPath(solved[0].Path),
	}); err != nil {
		t.Fatalf("host submit word 0: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type: MsgTypeSubmitWord,
		Path: toPath(solved[1].Path),
	}); err != nil {
		t.Fatalf("host submit word 1: %v", err)
	}
	// Duplicate rejected.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type: MsgTypeSubmitWord,
		Path: toPath(solved[0].Path),
	}); err == nil {
		t.Fatalf("expected duplicate word rejection")
	}

	// Guest sees spoiler-free score/wordsFound for host (never host's word text).
	_, rawGuestMsg := waitForRoomCondition(t, sub2, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.Players[0].WordsFound == 2
	})
	if strings.Contains(string(rawGuestMsg), `"`+solved[1].Word+`"`) {
		t.Fatalf("peer snapshot leaked opponent word %q: %s", solved[1].Word, string(rawGuestMsg))
	}

	// Guest submits solved[0] (shared) -> 1 word.
	if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2.ConnID, ClientMessage{
		Type: MsgTypeSubmitWord,
		Path: toPath(solved[0].Path),
	}); err != nil {
		t.Fatalf("guest submit word 0: %v", err)
	}

	// Guest disconnects & reconnects -> restores MyLettergrid.FoundWords.
	mgr.Disconnect(created.Code, guest.ProfileID, sub2.ConnID)
	sub2Re, err := mgr.JoinOrReconnect(created.Code, guest)
	if err != nil {
		t.Fatalf("guest reconnect: %v", err)
	}
	reSnap, _ := readLatestRoomSnapshot(t, sub2Re, time.Second)
	if reSnap.MyLettergrid == nil || len(reSnap.MyLettergrid.FoundWords) != 1 || reSnap.MyLettergrid.FoundWords[0].Word != solved[0].Word {
		t.Fatalf("expected restored MyLettergrid on reconnect, got %+v", reSnap.MyLettergrid)
	}

	// Both finish early -> Host #1 (2 words), Guest #2 (1 word), breakdown populated.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{Type: MsgTypeFinishEarly}); err != nil {
		t.Fatalf("host finish_early: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2Re.ConnID, ClientMessage{Type: MsgTypeFinishEarly}); err != nil {
		t.Fatalf("guest finish_early: %v", err)
	}

	finSnap, _ := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateFinished
	})
	if finSnap.Players[0].Rank == nil || *finSnap.Players[0].Rank != 1 || finSnap.Players[1].Rank == nil || *finSnap.Players[1].Rank != 2 {
		t.Fatalf("unexpected lettergrid podium ranks: %+v", finSnap.Players)
	}
	if finSnap.LettergridBreakdown == nil || len(finSnap.LettergridBreakdown.TopMissedWords) == 0 {
		t.Fatalf("expected lettergridBreakdown on finished snapshot, got %+v", finSnap.LettergridBreakdown)
	}
	if len(finSnap.LettergridBreakdown.Players[0].UniqueWords) != 1 || finSnap.LettergridBreakdown.Players[0].UniqueWords[0].Word != solved[1].Word {
		t.Fatalf("expected host unique word %q, got %+v", solved[1].Word, finSnap.LettergridBreakdown.Players[0])
	}

	// Rematch resets to lobby cleanly.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{Type: MsgTypeRematch}); err != nil {
		t.Fatalf("rematch: %v", err)
	}
	rematchSnap, _ := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateLobby
	})
	if rematchSnap.LettergridPuzzle != nil || rematchSnap.LettergridBreakdown != nil || rematchSnap.EndsAt != nil {
		t.Fatalf("expected clean lobby after rematch, got %+v", rematchSnap)
	}
}

func TestNonogramsH2HRoomLifecycleSpoilerFreeAndRematch(t *testing.T) {
	var genSeq uint64
	var lastPuzzle nonograms.Puzzle

	mgr := NewManager(ManagerOptions{
		CountdownDuration: 30 * time.Millisecond,
		ReconnectGrace:    2 * time.Second,
		NonogramsGenerator: func(diff nonograms.Difficulty) (nonograms.Puzzle, error) {
			genSeq++
			// Use seed=0 for the first curated picture (has Title & Category).
			seed := (genSeq - 1) * 3
			p, err := nonograms.PracticePuzzle(seed, diff)
			if err != nil {
				return nonograms.Puzzle{}, err
			}
			lastPuzzle = p
			return p, nil
		},
	})
	defer mgr.Close()

	host := PlayerIdentity{ProfileID: "p-ng-1", HouseholdID: "hh-1", Nickname: "Fox", AvatarID: "fox", AccentColor: "terracotta"}
	guest := PlayerIdentity{ProfileID: "p-ng-2", HouseholdID: "hh-1", Nickname: "Owl", AvatarID: "owl", AccentColor: "sage"}

	created, err := mgr.CreateRoomWithOptions(host, CreateRoomOptions{
		GameID:     GameNonograms,
		Difficulty: "easy",
	})
	if err != nil {
		t.Fatalf("CreateRoomWithOptions(nonograms): %v", err)
	}
	if created.GameID != GameNonograms || created.Difficulty != sudoku.DifficultyEasy {
		t.Fatalf("unexpected created nonograms room: %+v", created)
	}

	sub1, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	sub2, err := mgr.JoinOrReconnect(created.Code, guest)
	if err != nil {
		t.Fatalf("guest join: %v", err)
	}

	readyTrue := true
	if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2.ConnID, ClientMessage{Type: MsgTypeReady, Ready: &readyTrue}); err != nil {
		t.Fatalf("guest ready: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{Type: MsgTypeStartMatch}); err != nil {
		t.Fatalf("start match: %v", err)
	}

	playSnap, rawPlay := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StatePlaying
	})
	if playSnap.NonogramsPuzzle == nil || playSnap.NonogramsPuzzle.Size != 5 || playSnap.NonogramsPuzzle.TotalFilled <= 0 {
		t.Fatalf("expected nonogramsPuzzle on playing snapshot, got %+v", playSnap.NonogramsPuzzle)
	}
	if len(playSnap.NonogramsPuzzle.Solution) != 0 || playSnap.NonogramsPuzzle.Title != "" || strings.Contains(string(rawPlay), `"solution"`) {
		t.Fatalf("playing snapshot leaked nonograms solution or title: %s", string(rawPlay))
	}

	canonical := lastPuzzle

	// Progress clamps to [0, TotalFilled].
	tooMany := canonical.TotalFilled + 99
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type:        MsgTypeProgress,
		FilledCount: &tooMany,
	}); err != nil {
		t.Fatalf("progress update: %v", err)
	}
	waitForRoomCondition(t, sub2, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.Players[0].Progress == 100
	})

	// Tampered solution rejected.
	tampered := append([]bool(nil), canonical.Solution...)
	tampered[0] = !tampered[0]
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type: MsgTypeSubmitSolution,
		Grid: tampered,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for tampered grid, got %v", err)
	}

	// Host finishes validly -> gets rank #1 and revealed solution/title.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type: MsgTypeSubmitSolution,
		Grid: canonical.Solution,
	}); err != nil {
		t.Fatalf("host submit valid grid: %v", err)
	}
	hostFin, _ := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.Players[0].Status == PlayerFinished
	})
	if hostFin.Players[0].Rank == nil || *hostFin.Players[0].Rank != 1 {
		t.Fatalf("expected host rank #1, got %+v", hostFin.Players[0])
	}
	if hostFin.NonogramsPuzzle == nil || len(hostFin.NonogramsPuzzle.Solution) != len(canonical.Solution) {
		t.Fatalf("expected revealed solution for finished host, got %+v", hostFin.NonogramsPuzzle)
	}

	// Guest (still playing) MUST NOT receive solution or title yet!
	guestMid, rawGuestMid := waitForRoomCondition(t, sub2, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.Players[0].Status == PlayerFinished
	})
	if guestMid.NonogramsPuzzle == nil || len(guestMid.NonogramsPuzzle.Solution) != 0 || guestMid.NonogramsPuzzle.Title != "" || strings.Contains(string(rawGuestMid), `"solution"`) {
		t.Fatalf("active guest snapshot leaked solution/title after host finished: %s", string(rawGuestMid))
	}

	// Guest disconnects & reconnects -> seat preserved and puzzle restored.
	mgr.Disconnect(created.Code, guest.ProfileID, sub2.ConnID)
	sub2Re, err := mgr.JoinOrReconnect(created.Code, guest)
	if err != nil {
		t.Fatalf("guest reconnect: %v", err)
	}
	reSnap, _ := readLatestRoomSnapshot(t, sub2Re, time.Second)
	if reSnap.NonogramsPuzzle == nil || reSnap.NonogramsPuzzle.PuzzleID != canonical.ID || len(reSnap.NonogramsPuzzle.Solution) != 0 {
		t.Fatalf("unexpected nonograms snapshot on reconnect: %+v", reSnap.NonogramsPuzzle)
	}

	// Guest finishes -> room transitions to finished, both see revealed solution.
	if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2Re.ConnID, ClientMessage{
		Type: MsgTypeSubmitSolution,
		Grid: canonical.Solution,
	}); err != nil {
		t.Fatalf("guest submit valid grid: %v", err)
	}
	finSnap, _ := waitForRoomCondition(t, sub2Re, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateFinished
	})
	if finSnap.Players[1].Rank == nil || *finSnap.Players[1].Rank != 2 || len(finSnap.NonogramsPuzzle.Solution) != len(canonical.Solution) {
		t.Fatalf("unexpected finished guest snapshot: %+v", finSnap)
	}

	// Rematch resets to lobby with fresh puzzle queued.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{Type: MsgTypeRematch}); err != nil {
		t.Fatalf("rematch: %v", err)
	}
	rematchSnap, _ := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateLobby
	})
	if rematchSnap.NonogramsPuzzle != nil {
		t.Fatalf("expected nonogramsPuzzle cleared in rematch lobby, got %+v", rematchSnap.NonogramsPuzzle)
	}
}

func TestClearingsH2HRoomLifecycleSpoilerFreeDNFAndReconnect(t *testing.T) {
	var mu sync.Mutex
	var genSeq uint64 = 700
	var lastPuzzle clearings.Puzzle

	mgr := NewManager(ManagerOptions{
		CountdownDuration: 30 * time.Millisecond,
		ReconnectGrace:    2 * time.Second,
		ClearingsGenerator: func(diff clearings.Difficulty) (clearings.Puzzle, error) {
			mu.Lock()
			genSeq++
			seed := genSeq
			mu.Unlock()
			p, err := clearings.PracticePuzzle(seed, diff)
			if err == nil {
				mu.Lock()
				lastPuzzle = p
				mu.Unlock()
			}
			return p, err
		},
	})
	defer mgr.Close()

	host := PlayerIdentity{ProfileID: "cl-h", HouseholdID: "hh-1", Nickname: "Host"}
	guest := PlayerIdentity{ProfileID: "cl-g", HouseholdID: "hh-2", Nickname: "Guest"}

	created, err := mgr.CreateRoomWithOptions(host, CreateRoomOptions{
		GameID:     GameClearings,
		Difficulty: "easy",
	})
	if err != nil {
		t.Fatalf("CreateRoomWithOptions(clearings): %v", err)
	}
	if created.GameID != GameClearings || created.Difficulty != "easy" {
		t.Fatalf("unexpected created clearings room: %+v", created)
	}

	sub1, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	sub2, err := mgr.JoinOrReconnect(created.Code, guest)
	if err != nil {
		t.Fatalf("guest join: %v", err)
	}

	ready := true
	if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2.ConnID, ClientMessage{Type: MsgTypeReady, Ready: &ready}); err != nil {
		t.Fatalf("guest ready: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{Type: MsgTypeStartMatch}); err != nil {
		t.Fatalf("start_match: %v", err)
	}

	playSnap, rawPlay := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StatePlaying
	})
	if playSnap.ClearingsPuzzle == nil || playSnap.MyClearings == nil {
		t.Fatalf("expected clearingsPuzzle and myClearings on playing snapshot")
	}
	if strings.Contains(string(rawPlay), `"mines"`) {
		t.Fatalf("playing snapshot leaked mines array: %s", string(rawPlay))
	}

	mu.Lock()
	canonical := lastPuzzle
	mu.Unlock()

	// Host reveals safe opening clearing.
	sr, sc := canonical.StartRow, canonical.StartCol
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type: MsgTypeRevealCell,
		Row:  &sr,
		Col:  &sc,
	}); err != nil {
		t.Fatalf("host reveal start cell: %v", err)
	}

	// Guest sees spoiler-free progress (> 0%) and zero mine leakage.
	guestSnap, rawGuest := waitForRoomCondition(t, sub2, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.Players[0].Progress > 0
	})
	if strings.Contains(string(rawGuest), `"mines"`) {
		t.Fatalf("peer progress snapshot leaked mines: %s", string(rawGuest))
	}
	if guestSnap.MyClearings == nil || guestSnap.MyClearings.Revealed[sr*canonical.Cols+sc] {
		t.Fatalf("expected guest board to remain independent of host reveal")
	}

	// Host disconnects and reconnects within grace window -> restores revealed cells.
	mgr.Disconnect(created.Code, host.ProfileID, sub1.ConnID)
	sub1Re, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("host reconnect: %v", err)
	}
	reSnap, _ := readLatestRoomSnapshot(t, sub1Re, time.Second)
	if reSnap.MyClearings == nil || !reSnap.MyClearings.Revealed[sr*canonical.Cols+sc] {
		t.Fatalf("expected host revealed start cell restored on reconnect")
	}

	// Guest hits a mine -> marked DNF and receives mines array; Host stays active.
	mineRow, mineCol := -1, -1
	for i, isMine := range canonical.Mines {
		if isMine {
			mineRow = i / canonical.Cols
			mineCol = i % canonical.Cols
			break
		}
	}
	if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2.ConnID, ClientMessage{
		Type: MsgTypeRevealCell,
		Row:  &mineRow,
		Col:  &mineCol,
	}); err != nil {
		t.Fatalf("guest hit mine: %v", err)
	}
	guestDNF, _ := waitForRoomCondition(t, sub2, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.Players[1].Status == PlayerDNF
	})
	if guestDNF.MyClearings == nil || len(guestDNF.MyClearings.Mines) != len(canonical.Mines) {
		t.Fatalf("expected DNF player to receive mine locations")
	}

	// Host finishes all remaining safe cells -> wins #1 and room transitions to finished.
	for i, isMine := range canonical.Mines {
		if isMine {
			continue
		}
		r, c := i/canonical.Cols, i%canonical.Cols
		_ = mgr.HandleMessage(created.Code, host.ProfileID, sub1Re.ConnID, ClientMessage{
			Type: MsgTypeRevealCell,
			Row:  &r,
			Col:  &c,
		})
	}
	finSnap, _ := waitForRoomCondition(t, sub1Re, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateFinished
	})
	if finSnap.Players[0].Status != PlayerFinished || finSnap.Players[0].Rank == nil || *finSnap.Players[0].Rank != 1 {
		t.Fatalf("expected host #1 finished, got %+v", finSnap.Players[0])
	}
	if finSnap.Players[1].Status != PlayerDNF || finSnap.Players[1].Rank != nil {
		t.Fatalf("expected guest DNF with nil rank, got %+v", finSnap.Players[1])
	}

	// Rematch resets to lobby with clearingsPuzzle cleared.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1Re.ConnID, ClientMessage{Type: MsgTypeRematch}); err != nil {
		t.Fatalf("rematch: %v", err)
	}
	rematchSnap, _ := waitForRoomCondition(t, sub1Re, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateLobby
	})
	if rematchSnap.ClearingsPuzzle != nil {
		t.Fatalf("expected clearingsPuzzle cleared in rematch lobby, got %+v", rematchSnap.ClearingsPuzzle)
	}
}

func TestCrownsH2HRoomLifecycleSpoilerFreeAndRematch(t *testing.T) {
	var mu sync.Mutex
	var genSeq uint64 = 900
	var lastPuzzle crowns.Puzzle

	mgr := NewManager(ManagerOptions{
		CountdownDuration: 30 * time.Millisecond,
		ReconnectGrace:    2 * time.Second,
		CrownsGenerator: func(diff crowns.Difficulty) (crowns.Puzzle, error) {
			mu.Lock()
			genSeq++
			seed := genSeq
			mu.Unlock()
			p, err := crowns.PracticePuzzle(seed, diff)
			if err == nil {
				mu.Lock()
				lastPuzzle = p
				mu.Unlock()
			}
			return p, err
		},
	})
	defer mgr.Close()

	host := PlayerIdentity{ProfileID: "cr-h", HouseholdID: "hh-1", Nickname: "Host"}
	guest := PlayerIdentity{ProfileID: "cr-g", HouseholdID: "hh-2", Nickname: "Guest"}

	created, err := mgr.CreateRoomWithOptions(host, CreateRoomOptions{
		GameID:     GameCrowns,
		Difficulty: "easy",
	})
	if err != nil {
		t.Fatalf("CreateRoomWithOptions(crowns): %v", err)
	}
	sub1, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	sub2, err := mgr.JoinOrReconnect(created.Code, guest)
	if err != nil {
		t.Fatalf("guest join: %v", err)
	}

	ready := true
	if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2.ConnID, ClientMessage{Type: MsgTypeReady, Ready: &ready}); err != nil {
		t.Fatalf("guest ready: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{Type: MsgTypeStartMatch}); err != nil {
		t.Fatalf("start_match: %v", err)
	}

	playSnap, rawPlay := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StatePlaying
	})
	if playSnap.CrownsPuzzle == nil {
		t.Fatalf("expected crownsPuzzle on playing snapshot")
	}
	if strings.Contains(string(rawPlay), `"solution"`) {
		t.Fatalf("playing snapshot leaked solution: %s", string(rawPlay))
	}

	// Spoiler-free progress update.
	filled := 3
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type:        MsgTypeProgress,
		FilledCount: &filled,
	}); err != nil {
		t.Fatalf("progress: %v", err)
	}
	waitForRoomCondition(t, sub2, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.Players[0].Progress == 50
	})

	// Tampered submission rejected.
	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type:   MsgTypeSubmitSolution,
		Crowns: make([]bool, 36),
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for empty crowns submit, got %v", err)
	}

	// Guest disconnects & reconnects -> restores CrownsPuzzle.
	mgr.Disconnect(created.Code, guest.ProfileID, sub2.ConnID)
	sub2Re, err := mgr.JoinOrReconnect(created.Code, guest)
	if err != nil {
		t.Fatalf("guest reconnect: %v", err)
	}
	reSnap, _ := readLatestRoomSnapshot(t, sub2Re, time.Second)
	if reSnap.CrownsPuzzle == nil || reSnap.CrownsPuzzle.Size != 6 {
		t.Fatalf("expected restored crownsPuzzle on reconnect, got %+v", reSnap.CrownsPuzzle)
	}

	mu.Lock()
	canonical := lastPuzzle
	mu.Unlock()
	valid := make([]bool, canonical.Size*canonical.Size)
	for r, c := range canonical.Solution {
		valid[r*canonical.Size+c] = true
	}

	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{
		Type:   MsgTypeSubmitSolution,
		Crowns: valid,
	}); err != nil {
		t.Fatalf("host submit valid crowns: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, guest.ProfileID, sub2Re.ConnID, ClientMessage{
		Type:   MsgTypeSubmitSolution,
		Crowns: valid,
	}); err != nil {
		t.Fatalf("guest submit valid crowns: %v", err)
	}

	finSnap, _ := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateFinished
	})
	if finSnap.Players[0].Rank == nil || *finSnap.Players[0].Rank != 1 || finSnap.Players[1].Rank == nil || *finSnap.Players[1].Rank != 2 {
		t.Fatalf("unexpected crowns podium ranks: %+v", finSnap.Players)
	}

	if err := mgr.HandleMessage(created.Code, host.ProfileID, sub1.ConnID, ClientMessage{Type: MsgTypeRematch}); err != nil {
		t.Fatalf("rematch: %v", err)
	}
	rematchSnap, _ := waitForRoomCondition(t, sub1, time.Second, func(s RoomSnapshot, _ []byte) bool {
		return s.State == StateLobby
	})
	if rematchSnap.CrownsPuzzle != nil {
		t.Fatalf("expected crownsPuzzle cleared in rematch lobby")
	}
}
