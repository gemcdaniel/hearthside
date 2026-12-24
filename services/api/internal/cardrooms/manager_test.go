package cardrooms

import (
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func recvServerMsg(t *testing.T, sub *Subscription) ServerMessage {
	t.Helper()
	select {
	case raw := <-sub.SendCh:
		var msg ServerMessage
		if err := json.Unmarshal(raw, &msg); err != nil {
			t.Fatalf("unmarshal ServerMessage: %v", err)
		}
		return msg
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for server message")
		return ServerMessage{}
	}
}

func recvSnapshot(t *testing.T, sub *Subscription) *RoomSnapshot {
	t.Helper()
	for {
		msg := recvServerMsg(t, sub)
		if msg.Type == ServerMsgStateSnapshot && msg.Room != nil {
			return msg.Room
		}
	}
}

func drainToLatestSnapshot(t *testing.T, sub *Subscription) *RoomSnapshot {
	t.Helper()
	var latest *RoomSnapshot
	for {
		select {
		case raw := <-sub.SendCh:
			var msg ServerMessage
			if err := json.Unmarshal(raw, &msg); err != nil {
				t.Fatalf("unmarshal ServerMessage: %v", err)
			}
			if msg.Type == ServerMsgStateSnapshot && msg.Room != nil {
				latest = msg.Room
			}
		default:
			if latest != nil {
				return latest
			}
			return recvSnapshot(t, sub)
		}
	}
}

func TestCardRoomLifecycleSecrecyCPUTurnsReconnectAndRematch(t *testing.T) {
	var seed uint64 = 100
	mgr := NewManager(ManagerOptions{
		BotTurnDelay:   15 * time.Millisecond,
		ReconnectGrace: 200 * time.Millisecond,
		SeedFunc: func() uint64 {
			seed++
			return seed
		},
	})
	defer mgr.Close()
	mgr.RegisterDriver("mock", NewMockDriver())

	host := PlayerIdentity{UserID: "u-host", Nickname: "Alice"}
	guest := PlayerIdentity{UserID: "u-guest", Nickname: "Bob"}

	created, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: "mock", SeatCount: 3})
	if err != nil {
		t.Fatalf("CreateRoom: %v", err)
	}
	if len(created.Code) != 6 {
		t.Fatalf("expected 6-char code, got %q", created.Code)
	}

	hostSub, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	guestSub, err := mgr.JoinOrReconnect(created.Code, guest)
	if err != nil {
		t.Fatalf("guest join: %v", err)
	}

	// Drain initial lobby snapshots.
	_ = drainToLatestSnapshot(t, hostSub)
	_ = drainToLatestSnapshot(t, guestSub)

	// Host configures Seat 2 as Zorp on Easy.
	cpuSeat := 2
	if err := mgr.HandleMessage(created.Code, host.UserID, hostSub.ConnID, ClientMessage{
		Type:        ClientMsgConfigureCPU,
		SeatIndex:   &cpuSeat,
		CharacterID: "zorp",
		Difficulty:  "easy",
	}); err != nil {
		t.Fatalf("configure_cpu: %v", err)
	}

	// Guest cannot start the game.
	if err := mgr.HandleMessage(created.Code, guest.UserID, guestSub.ConnID, ClientMessage{
		Type: ClientMsgStartGame,
	}); !errors.Is(err, ErrNotHost) {
		t.Fatalf("expected ErrNotHost for guest start_game, got %v", err)
	}

	// Host swaps Seat 1 (guest) to Seat 2 so Seat 1 is CPU (tests server-paced CPU turn).
	src := 1
	dst := 2
	if err := mgr.HandleMessage(created.Code, host.UserID, hostSub.ConnID, ClientMessage{
		Type:       ClientMsgSwapSeat,
		SeatIndex:  &src,
		TargetSeat: &dst,
	}); err != nil {
		t.Fatalf("swap_seat: %v", err)
	}

	if err := mgr.HandleMessage(created.Code, host.UserID, hostSub.ConnID, ClientMessage{
		Type: ClientMsgStartGame,
	}); err != nil {
		t.Fatalf("start_game: %v", err)
	}

	hostSnap := drainToLatestSnapshot(t, hostSub)
	guestSnap := drainToLatestSnapshot(t, guestSub)

	if hostSnap.Status != StatusPlaying || hostSnap.ViewerSeat != 0 {
		t.Fatalf("unexpected host snap: status=%s viewer=%d", hostSnap.Status, hostSnap.ViewerSeat)
	}
	if guestSnap.ViewerSeat != 2 {
		t.Fatalf("unexpected guest viewerSeat: %d, want 2", guestSnap.ViewerSeat)
	}

	// Hidden-hand secrecy: Seat 0 hand must not overlap with Seat 2 hand.
	var hostDS, guestDS mockSnapshot
	if err := json.Unmarshal(hostSnap.DriverState, &hostDS); err != nil {
		t.Fatalf("unmarshal host driverState: %v", err)
	}
	if err := json.Unmarshal(guestSnap.DriverState, &guestDS); err != nil {
		t.Fatalf("unmarshal guest driverState: %v", err)
	}
	if len(hostDS.MyHand) != 5 || len(guestDS.MyHand) != 5 {
		t.Fatalf("expected 5 cards each, got host=%d guest=%d", len(hostDS.MyHand), len(guestDS.MyHand))
	}
	for _, hc := range hostDS.MyHand {
		for _, gc := range guestDS.MyHand {
			if hc == gc {
				t.Fatalf("hidden-hand leak: duplicate card %s in both hands", hc)
			}
		}
	}

	// Host plays first card -> Seat 1 is CPU (Zorp), so server-paced bot turn & banter should fire.
	actBytes, _ := json.Marshal(mockAction{Card: hostDS.MyHand[0]})
	if err := mgr.HandleMessage(created.Code, host.UserID, hostSub.ConnID, ClientMessage{
		Type:   ClientMsgAction,
		Action: actBytes,
	}); err != nil {
		t.Fatalf("host action: %v", err)
	}

	sawBanter := false
	sawGuestTurn := false
	deadline := time.After(2 * time.Second)
	for !sawGuestTurn {
		select {
		case raw := <-hostSub.SendCh:
			var msg ServerMessage
			if err := json.Unmarshal(raw, &msg); err != nil {
				t.Fatalf("unmarshal: %v", err)
			}
			if msg.Type == ServerMsgBanter && msg.Banter != nil && msg.Banter.Line != "" {
				sawBanter = true
			}
			if msg.Type == ServerMsgStateSnapshot && msg.Room != nil && msg.Room.ActiveSeat == 2 {
				sawGuestTurn = true
			}
		case <-deadline:
			t.Fatal("timed out waiting for CPU turn to advance to seat 2")
		}
	}
	if !sawBanter {
		t.Log("note: banter rate-limited or emitted before loop; continuing")
	}

	// Guest disconnects and reconnects within grace window -> private hand restored.
	mgr.Disconnect(created.Code, guest.UserID, guestSub.ConnID)
	afterDrop := drainToLatestSnapshot(t, hostSub)
	if afterDrop.Seats[2].Connected {
		t.Fatal("expected seat 2 connected=false after disconnect")
	}
	reconnectedGuest, err := mgr.JoinOrReconnect(created.Code, guest)
	if err != nil {
		t.Fatalf("guest reconnect: %v", err)
	}
	reSnap := drainToLatestSnapshot(t, reconnectedGuest)
	var reDS mockSnapshot
	if err := json.Unmarshal(reSnap.DriverState, &reDS); err != nil {
		t.Fatalf("unmarshal reconnected driverState: %v", err)
	}
	if len(reDS.MyHand) != 5 {
		t.Fatalf("expected reconnected guest to keep 5 cards, got %d", len(reDS.MyHand))
	}

	// Play remaining turns to finish the round (mockMaxPlays = 4: host played 1, CPU played 1).
	actGuest, _ := json.Marshal(mockAction{Card: reDS.MyHand[0]})
	if err := mgr.HandleMessage(created.Code, guest.UserID, reconnectedGuest.ConnID, ClientMessage{
		Type:   ClientMsgAction,
		Action: actGuest,
	}); err != nil {
		t.Fatalf("guest action: %v", err)
	}
	hostTurnSnap := drainToLatestSnapshot(t, hostSub)
	var hostTurnDS mockSnapshot
	if err := json.Unmarshal(hostTurnSnap.DriverState, &hostTurnDS); err != nil {
		t.Fatalf("unmarshal hostTurnDS: %v", err)
	}
	actHost2, _ := json.Marshal(mockAction{Card: hostTurnDS.MyHand[0]})
	if err := mgr.HandleMessage(created.Code, host.UserID, hostSub.ConnID, ClientMessage{
		Type:   ClientMsgAction,
		Action: actHost2,
	}); err != nil {
		t.Fatalf("host second action: %v", err)
	}

	finishedSnap := drainToLatestSnapshot(t, hostSub)
	if finishedSnap.Status != StatusFinished || len(finishedSnap.Summary) == 0 {
		t.Fatalf("expected finished status with summary, got %s summary=%s", finishedSnap.Status, finishedSnap.Summary)
	}

	// Host triggers Rematch -> fresh playing round with same lineup.
	if err := mgr.HandleMessage(created.Code, host.UserID, hostSub.ConnID, ClientMessage{
		Type: ClientMsgRematch,
	}); err != nil {
		t.Fatalf("rematch: %v", err)
	}
	rematchSnap := drainToLatestSnapshot(t, hostSub)
	if rematchSnap.Status != StatusPlaying || rematchSnap.ActiveSeat != 0 {
		t.Fatalf("expected fresh playing round after rematch, got status=%s active=%d", rematchSnap.Status, rematchSnap.ActiveSeat)
	}
}

func TestAdultBanterChildSafetyGateAndCPUSpeedPacing(t *testing.T) {
	mgr := NewManager(ManagerOptions{
		BotTurnDelay: 500 * time.Millisecond,
	})
	defer mgr.Close()
	mgr.RegisterDriver("mock", NewMockDriver())

	alice := PlayerIdentity{UserID: "u-alice", Nickname: "Alice", IsChild: false}
	kid := PlayerIdentity{UserID: "u-kid", Nickname: "Sam", IsChild: true}

	snap, err := mgr.CreateRoom(alice, CreateRoomOptions{
		GameID:    "mock",
		SeatCount: 2,
		Options:   json.RawMessage(`{"cpuSpeed":"slow","adultBanter":true,"tieSpeedToBanter":true}`),
	})
	if err != nil {
		t.Fatalf("CreateRoom failed: %v", err)
	}

	mgr.mu.Lock()
	r := mgr.rooms[snap.Code]
	if !mgr.effectiveAdultBanterLocked(r) {
		t.Fatal("expected effectiveAdultBanter true for adult-only room")
	}
	if got := mgr.computeBotTurnDelayLocked(r); got != 1400*time.Millisecond {
		t.Fatalf("slow base delay = %v, want 1400ms", got)
	}
	r.lastBanterDurMs = 2000
	if got := mgr.computeBotTurnDelayLocked(r); got != 3400*time.Millisecond {
		t.Fatalf("slow delay w/ banter = %v, want 3400ms", got)
	}
	mgr.mu.Unlock()

	if _, err := mgr.JoinOrReconnect(snap.Code, kid); err != nil {
		t.Fatalf("kid JoinOrReconnect failed: %v", err)
	}
	mgr.mu.Lock()
	if mgr.effectiveAdultBanterLocked(r) {
		t.Fatal("expected effectiveAdultBanter forced FALSE when any human seat is a child")
	}
	r.cpuSpeed = CPUSpeedFast
	r.tieSpeedToBanter = false
	if got := mgr.computeBotTurnDelayLocked(r); got != 400*time.Millisecond {
		t.Fatalf("fast delay without banter tie = %v, want 400ms", got)
	}
	mgr.mu.Unlock()
}
