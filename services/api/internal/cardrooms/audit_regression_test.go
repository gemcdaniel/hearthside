package cardrooms

import (
	"encoding/json"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/hearts"
)

func TestAuditRegressionsSeatCountLeaveAndHandSummarySync(t *testing.T) {
	nowMu := sync.Mutex{}
	now := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time {
		nowMu.Lock()
		defer nowMu.Unlock()
		return now
	}

	mgr := NewManager(ManagerOptions{
		ReconnectGrace: 60 * time.Second,
		TakeoverGrace:  -1,
		BotTurnDelay:   5 * time.Millisecond,
		Now:            nowFn,
	})
	defer mgr.Close()

	host := PlayerIdentity{UserID: "u-host", Nickname: "Alice"}
	p2 := PlayerIdentity{UserID: "u-p2", Nickname: "Bob"}

	// Fixed-seat validation on CreateRoom.
	if _, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: "hearts", SeatCount: 2}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for 2-seat hearts, got %v", err)
	}
	if _, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: "ginrummy", SeatCount: 4}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for 4-seat ginrummy, got %v", err)
	}
	if _, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: "euchre", SeatCount: 3}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for 3-seat euchre, got %v", err)
	}
	if _, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: "spades", SeatCount: 2}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for 2-seat spades, got %v", err)
	}

	// Mid-game leave assigns a valid CPU character and syncs engine GameState.Seats.
	created, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: "hearts", SeatCount: 4})
	if err != nil {
		t.Fatalf("CreateRoom hearts: %v", err)
	}
	hostSub, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	p2Sub, err := mgr.JoinOrReconnect(created.Code, p2)
	if err != nil {
		t.Fatalf("p2 join: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, host.UserID, hostSub.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("start hearts: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, p2.UserID, p2Sub.ConnID, ClientMessage{Type: ClientMsgLeave}); err != nil {
		t.Fatalf("p2 leave: %v", err)
	}

	mgr.mu.Lock()
	r := mgr.rooms[created.Code]
	slot := r.seats[p2Sub.SeatIndex].slot
	if slot.Kind != cards.SeatCPU || slot.CharacterID == "" {
		mgr.mu.Unlock()
		t.Fatalf("expected valid CPU character after mid-game leave, got %+v", slot)
	}
	hs := r.gameState.(*hearts.GameState)
	if hs.Seats[p2Sub.SeatIndex].Kind != cards.SeatCPU || hs.Seats[p2Sub.SeatIndex].CharacterID == "" {
		mgr.mu.Unlock()
		t.Fatalf("expected engine Seats synced to CPU after leave, got %+v", hs.Seats[p2Sub.SeatIndex])
	}
	// Simulate PhaseHandSummary: the departed human's CPU replacement must NOT be able to auto-advance.
	hs.Phase = hearts.PhaseHandSummary
	hs.ActiveSeatIndex = -1
	botSeat := mgr.nextBotSeatLocked(r)
	mgr.mu.Unlock()
	if botSeat != -1 {
		t.Fatalf("expected no bot scheduled during hand_summary after takeover/leave, got seat %d", botSeat)
	}

	// Ensure bot turn runs without deadlocking once back in passing phase.
	// Read updated r.gameState each poll because ApplyAction returns a cloned *hearts.GameState.
	mgr.mu.Lock()
	hs.Phase = hearts.PhasePassing
	hs.PassSubmitted = []bool{false, false, false, false}
	mgr.maybeScheduleBotTurnLocked(r)
	mgr.mu.Unlock()

	deadline := time.Now().Add(2 * time.Second)
	var submitted bool
	for time.Now().Before(deadline) {
		mgr.mu.Lock()
		cur := r.gameState.(*hearts.GameState)
		submitted = cur.PassSubmitted[p2Sub.SeatIndex]
		mgr.mu.Unlock()
		if submitted {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !submitted {
		t.Fatalf("expected replacement CPU for departed seat to submit pass without deadlocking")
	}

	// SetOnMatchFinishedIfUnset preserves existing callback and sets when nil.
	var called int
	var rawMgr = NewManager(ManagerOptions{BotTurnDelay: 5 * time.Millisecond})
	defer rawMgr.Close()
	rawMgr.SetOnMatchFinishedIfUnset(func(MatchFinishedEvent) { called = 1 })
	rawMgr.SetOnMatchFinishedIfUnset(func(MatchFinishedEvent) { called = 2 })
	rawMgr.mu.Lock()
	cb := rawMgr.onMatchFinished
	rawMgr.mu.Unlock()
	cb(MatchFinishedEvent{MatchID: "m1", GameID: "gofish", Summary: json.RawMessage(`{}`)})
	if called != 1 {
		t.Fatalf("expected first SetOnMatchFinishedIfUnset callback to be preserved, got %d", called)
	}
}

func TestAuditDefaultTakeoverGraceAndLatestSnapshotDelivery(t *testing.T) {
	nowMu := sync.Mutex{}
	now := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time {
		nowMu.Lock()
		defer nowMu.Unlock()
		return now
	}

	mgr := NewManager(ManagerOptions{
		BotTurnDelay: 50 * time.Millisecond,
		Now:          nowFn,
	})
	defer mgr.Close()

	if mgr.takeoverGrace != DefaultTakeoverGrace {
		t.Fatalf("expected default takeoverGrace=%s, got %s", DefaultTakeoverGrace, mgr.takeoverGrace)
	}

	host := PlayerIdentity{UserID: "u-host", Nickname: "Alice"}
	p2 := PlayerIdentity{UserID: "u-p2", Nickname: "Bob"}
	created, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: "gofish", SeatCount: 2})
	if err != nil {
		t.Fatalf("CreateRoom: %v", err)
	}
	hostSub, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	p2Sub, err := mgr.JoinOrReconnect(created.Code, p2)
	if err != nil {
		t.Fatalf("p2 join: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, host.UserID, hostSub.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("start game: %v", err)
	}

	// Disconnect p2: blocked before 15s, allowed at 20s (before 60s auto-eviction).
	mgr.Disconnect(created.Code, p2.UserID, p2Sub.ConnID)
	nowMu.Lock()
	now = now.Add(10 * time.Second)
	nowMu.Unlock()
	if _, err := mgr.TakeoverSeatWithCPU(created.Code, host.UserID, p2Sub.SeatIndex); !errors.Is(err, ErrGraceNotElapsed) {
		t.Fatalf("expected ErrGraceNotElapsed at 10s, got %v", err)
	}
	nowMu.Lock()
	now = now.Add(10 * time.Second)
	nowMu.Unlock()
	if _, err := mgr.TakeoverSeatWithCPU(created.Code, host.UserID, p2Sub.SeatIndex); err != nil {
		t.Fatalf("expected takeover allowed at 20s, got %v", err)
	}

	// Full SendCh drops oldest buffered message so latest snapshot is preserved.
	mgr.mu.Lock()
	r := mgr.rooms[created.Code]
	for len(hostSub.SendCh) > 0 {
		<-hostSub.SendCh
	}
	for range cap(hostSub.SendCh) {
		hostSub.SendCh <- []byte(`{"type":"system_notice","notice":"old"}`)
	}
	r.broadcastSnapshotsLocked()
	var last []byte
	for len(hostSub.SendCh) > 0 {
		last = <-hostSub.SendCh
	}
	mgr.mu.Unlock()
	var msg ServerMessage
	if err := json.Unmarshal(last, &msg); err != nil || msg.Type != ServerMsgStateSnapshot {
		t.Fatalf("expected latest buffered message to be state_snapshot, got %q err=%v", string(last), err)
	}
}
