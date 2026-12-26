package cardrooms

import (
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/cards"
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

func TestGetSummaryOmitsHostUserIDForNonSeatedCallers(t *testing.T) {
	mgr := NewManager(ManagerOptions{BotTurnDelay: 500 * time.Millisecond})
	defer mgr.Close()
	mgr.RegisterDriver("mock", NewMockDriver())

	host := PlayerIdentity{UserID: "u-host-secret", Nickname: "Alice"}
	snap, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: "mock", SeatCount: 2})
	if err != nil {
		t.Fatalf("CreateRoom: %v", err)
	}

	nonSeated, err := mgr.GetSummary(snap.Code, "u-outsider")
	if err != nil {
		t.Fatalf("GetSummary outsider: %v", err)
	}
	if nonSeated.HostUserID != "" {
		t.Fatalf("expected empty HostUserID for non-seated caller, got %q", nonSeated.HostUserID)
	}

	seated, err := mgr.GetSummary(snap.Code, host.UserID)
	if err != nil {
		t.Fatalf("GetSummary host: %v", err)
	}
	if seated.HostUserID != host.UserID {
		t.Fatalf("expected HostUserID=%q for seated caller, got %q", host.UserID, seated.HostUserID)
	}
}

type panickingDriver struct {
	MockDriver
}

func (p *panickingDriver) ComputeBotAction(_ GameState, _ int, _ cards.BotConfig) (json.RawMessage, error) {
	panic("simulated bot panic")
}

func TestSecurityHardeningChildSafetySwapEvictionPanicAndSixDriverSecrecy(t *testing.T) {
	// 1. Child host requesting adultBanter has it forced false and stripped from ListOpenRooms().
	var mu sync.Mutex
	now := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		return now
	}
	mgr := NewManager(ManagerOptions{
		MaxRoomsPerHost: 2,
		EmptyRoomTTL:    1 * time.Minute,
		IdleRoomTTL:     10 * time.Minute,
		SweepInterval:   10 * time.Second,
		BotTurnDelay:    5 * time.Millisecond,
		TakeoverGrace:   -1,
		Now:             nowFn,
	})
	defer mgr.Close()

	kid := PlayerIdentity{UserID: "u-kid", Nickname: "Sam", IsChild: true}
	adult := PlayerIdentity{UserID: "u-adult", Nickname: "Alice", IsChild: false}

	childRoom, err := mgr.CreateRoom(kid, CreateRoomOptions{
		GameID:    "hearts",
		SeatCount: 4,
		Options:   json.RawMessage(`{"adultBanter":true,"cpuSpeed":"fast"}`),
	})
	if err != nil {
		t.Fatalf("child CreateRoom: %v", err)
	}
	open := mgr.ListOpenRooms()
	if len(open) != 1 || strings.Contains(string(open[0].Options), `"adultBanter"`) {
		t.Fatalf("expected adultBanter stripped from open room options, got %+v", open)
	}
	mgr.mu.Lock()
	if mgr.effectiveAdultBanterLocked(mgr.rooms[childRoom.Code]) {
		mgr.mu.Unlock()
		t.Fatal("child-hosted room must have effectiveAdultBanter=false")
	}
	mgr.mu.Unlock()

	// 2. Oversized and malformed options JSON rejected.
	oversized := `{"pad":"` + strings.Repeat("a", maxRoomOptionsBytes) + `"}`
	if _, err := mgr.CreateRoom(adult, CreateRoomOptions{
		GameID: "hearts", SeatCount: 4, Options: json.RawMessage(oversized),
	}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for oversized options, got %v", err)
	}
	if _, err := mgr.CreateRoom(adult, CreateRoomOptions{
		GameID: "hearts", SeatCount: 4, Options: json.RawMessage(`{not-json`),
	}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for malformed options, got %v", err)
	}

	// 3. Per-host room limit enforced.
	rA, err := mgr.CreateRoom(adult, CreateRoomOptions{
		GameID: "hearts", SeatCount: 4, Options: json.RawMessage(`{"adultBanter":true}`),
	})
	if err != nil {
		t.Fatalf("adult room 1: %v", err)
	}
	if _, err := mgr.CreateRoom(adult, CreateRoomOptions{GameID: "hearts", SeatCount: 4}); err != nil {
		t.Fatalf("adult room 2: %v", err)
	}
	if _, err := mgr.CreateRoom(adult, CreateRoomOptions{GameID: "hearts", SeatCount: 4}); !errors.Is(err, ErrTooManyRooms) {
		t.Fatalf("expected ErrTooManyRooms for 3rd room, got %v", err)
	}

	// 4. Non-host swap_seat cannot displace host/human; host cannot self-takeover; reconnect updates IsChild.
	hostSub, err := mgr.JoinOrReconnect(rA.Code, adult)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	guest := PlayerIdentity{UserID: "u-guest", Nickname: "Bob", IsChild: false}
	guestSub, err := mgr.JoinOrReconnect(rA.Code, guest)
	if err != nil {
		t.Fatalf("guest join: %v", err)
	}
	hostSeat := 0
	if err := mgr.HandleMessage(rA.Code, guest.UserID, guestSub.ConnID, ClientMessage{
		Type: ClientMsgSwapSeat, TargetSeat: &hostSeat,
	}); !errors.Is(err, ErrNotHost) {
		t.Fatalf("expected ErrNotHost when non-host swaps onto host seat, got %v", err)
	}
	cpuSeat := 2
	if err := mgr.HandleMessage(rA.Code, guest.UserID, guestSub.ConnID, ClientMessage{
		Type: ClientMsgSwapSeat, TargetSeat: &cpuSeat,
	}); err != nil {
		t.Fatalf("non-host swap onto CPU seat failed: %v", err)
	}
	if err := mgr.HandleMessage(rA.Code, adult.UserID, hostSub.ConnID, ClientMessage{
		Type: ClientMsgStartGame,
	}); err != nil {
		t.Fatalf("start game: %v", err)
	}
	// Host cannot self-takeover.
	mgr.Disconnect(rA.Code, adult.UserID, hostSub.ConnID)
	if _, err := mgr.TakeoverSeatWithCPU(rA.Code, adult.UserID, 0); !errors.Is(err, ErrInvalidState) {
		t.Fatalf("expected ErrInvalidState for host self-takeover, got %v", err)
	}
	// Reconnecting with IsChild=true immediately disables banter.AllowAdult().
	guestChild := guest
	guestChild.IsChild = true
	if _, err := mgr.JoinOrReconnect(rA.Code, guestChild); err != nil {
		t.Fatalf("guest reconnect as child: %v", err)
	}
	mgr.mu.Lock()
	r := mgr.rooms[rA.Code]
	if r.banter != nil && r.banter.AllowAdult() {
		mgr.mu.Unlock()
		t.Fatal("expected banter.AllowAdult() forced false after reconnect with IsChild=true")
	}
	mgr.mu.Unlock()

	// 5. EmptyRoomTTL evicts abandoned rooms with no active sockets.
	mu.Lock()
	now = now.Add(2 * time.Minute)
	mu.Unlock()
	if openAfter := mgr.ListOpenRooms(); len(openAfter) != 0 {
		t.Fatalf("expected abandoned rooms evicted, got %+v", openAfter)
	}

	// 6. Panic in bot turn is recovered without leaving Manager locked or crashing.
	panicMgr := NewManager(ManagerOptions{BotTurnDelay: 5 * time.Millisecond})
	defer panicMgr.Close()
	panicMgr.RegisterDriver("panic", &panickingDriver{})
	pr, err := panicMgr.CreateRoom(adult, CreateRoomOptions{GameID: "panic", SeatCount: 2})
	if err != nil {
		t.Fatalf("panic CreateRoom: %v", err)
	}
	psub, err := panicMgr.JoinOrReconnect(pr.Code, adult)
	if err != nil {
		t.Fatalf("panic Join: %v", err)
	}
	if err := panicMgr.HandleMessage(pr.Code, adult.UserID, psub.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("panic start: %v", err)
	}
	snap := drainToLatestSnapshot(t, psub)
	var ds mockSnapshot
	if err := json.Unmarshal(snap.DriverState, &ds); err != nil {
		t.Fatalf("unmarshal ds: %v", err)
	}
	actBytes, _ := json.Marshal(mockAction{Card: ds.MyHand[0]})
	if err := panicMgr.HandleMessage(pr.Code, adult.UserID, psub.ConnID, ClientMessage{
		Type: ClientMsgAction, Action: actBytes,
	}); err != nil {
		t.Fatalf("panic trigger action: %v", err)
	}
	time.Sleep(50 * time.Millisecond)
	if _, err := panicMgr.GetSummary(pr.Code, adult.UserID); err != nil {
		t.Fatalf("manager should remain usable after bot panic: %v", err)
	}

	// 7. Zero private card leakage across all 6 real card game drivers.
	games := []struct {
		id    string
		seats int
	}{
		{"crazyeights", 4},
		{"gofish", 4},
		{"hearts", 4},
		{"euchre", 4},
		{"spades", 4},
		{"ginrummy", 2},
	}
	for _, g := range games {
		secMgr := NewManager(ManagerOptions{BotTurnDelay: 10 * time.Second})
		created, err := secMgr.CreateRoom(adult, CreateRoomOptions{GameID: g.id, SeatCount: g.seats})
		if err != nil {
			secMgr.Close()
			t.Fatalf("%s CreateRoom: %v", g.id, err)
		}
		hSub, err := secMgr.JoinOrReconnect(created.Code, adult)
		if err != nil {
			secMgr.Close()
			t.Fatalf("%s host join: %v", g.id, err)
		}
		gSub, err := secMgr.JoinOrReconnect(created.Code, guest)
		if err != nil {
			secMgr.Close()
			t.Fatalf("%s guest join: %v", g.id, err)
		}
		if err := secMgr.HandleMessage(created.Code, adult.UserID, hSub.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
			secMgr.Close()
			t.Fatalf("%s start: %v", g.id, err)
		}
		s0 := drainToLatestSnapshot(t, hSub)
		s1 := drainToLatestSnapshot(t, gSub)
		var hand0, hand1 struct {
			MyHand []string `json:"myHand"`
		}
		if err := json.Unmarshal(s0.DriverState, &hand0); err != nil {
			secMgr.Close()
			t.Fatalf("%s unmarshal seat 0: %v", g.id, err)
		}
		if err := json.Unmarshal(s1.DriverState, &hand1); err != nil {
			secMgr.Close()
			t.Fatalf("%s unmarshal seat 1: %v", g.id, err)
		}
		if len(hand0.MyHand) == 0 || len(hand1.MyHand) == 0 {
			secMgr.Close()
			t.Fatalf("%s expected non-empty hands, got %d / %d", g.id, len(hand0.MyHand), len(hand1.MyHand))
		}
		raw0 := string(s0.DriverState)
		for _, c := range hand1.MyHand {
			if strings.Contains(raw0, `"`+c+`"`) {
				secMgr.Close()
				t.Fatalf("%s private card leak: seat 0 snapshot contains seat 1 card %q", g.id, c)
			}
		}
		secMgr.Close()
	}
}
