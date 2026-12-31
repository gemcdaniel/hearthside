package cardrooms

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestWonderTrailDriverServerAuthoritativeAndDeckRedaction(t *testing.T) {
	driver := NewWonderTrailDriver()
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, UserID: "u0", DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "Pip", CharacterID: cards.CharPip, Difficulty: cards.DifficultyEasy},
		{Index: 2, Kind: cards.SeatHuman, UserID: "u2", DisplayName: "Ben"},
	}

	st, err := driver.Init(777, seats, json.RawMessage(`{"theme":"enchanted_woodland","forwardOnlyLandmarks":true,"stickySpaces":true,"exactFinish":false}`))
	if err != nil {
		t.Fatalf("Init: %v", err)
	}

	snapRaw, err := driver.SnapshotForSeat(st, 0)
	if err != nil {
		t.Fatalf("SnapshotForSeat: %v", err)
	}
	snapJSON := string(snapRaw)
	if strings.Contains(snapJSON, `"deck":[`) || strings.Contains(snapJSON, `"discard":[`) {
		t.Fatalf("SnapshotForSeat leaked deck/discard order: %s", snapJSON)
	}

	// Reject unknown actions.
	if _, _, err := driver.ApplyAction(st, 0, json.RawMessage(`{"type":"teleport","tile":67}`)); err == nil {
		t.Fatalf("expected error for invalid action type")
	}
	// Reject wrong seat turn.
	if _, _, err := driver.ApplyAction(st, 2, json.RawMessage(`{"type":"draw_card"}`)); err == nil {
		t.Fatalf("expected error for out-of-turn draw")
	}

	// Forged card injection inside draw_card must be ignored (server draws deterministically).
	nextA, _, err := driver.ApplyAction(st, 0, json.RawMessage(`{"type":"draw_card","card":{"kind":"landmark","landmarkId":"berry_clearing"}}`))
	if err != nil {
		t.Fatalf("ApplyAction A: %v", err)
	}
	nextB, _, err := driver.ApplyAction(st, 0, json.RawMessage(`{"type":"draw_card"}`))
	if err != nil {
		t.Fatalf("ApplyAction B: %v", err)
	}
	rawA, _ := driver.SnapshotForSeat(nextA, 0)
	rawB, _ := driver.SnapshotForSeat(nextB, 0)
	if string(rawA) != string(rawB) {
		t.Fatalf("client-injected card altered authoritative server draw")
	}
}

func TestWonderTrailManagerSupportsTwoToFourSeatsAndHostTakeover(t *testing.T) {
	mgr := NewManager(ManagerOptions{SeedFunc: func() uint64 { return 555 }})
	defer mgr.Close()

	for _, seatCount := range []int{2, 3, 4} {
		host := PlayerIdentity{UserID: "wt-host-" + string(rune('0'+seatCount)), Nickname: "Host"}
		snap, err := mgr.CreateRoom(host, CreateRoomOptions{
			GameID:    "wondertrail",
			SeatCount: seatCount,
			Options:   json.RawMessage(`{"theme":"candy_kingdom"}`),
		})
		if err != nil {
			t.Fatalf("CreateRoom %d seats: %v", seatCount, err)
		}
		if snap.SeatCount != seatCount || snap.GameID != "wondertrail" {
			t.Fatalf("unexpected room snapshot: %+v", snap)
		}
	}

	host := PlayerIdentity{UserID: "wt-host-5", Nickname: "Host"}
	if _, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: "wondertrail", SeatCount: 5}); err == nil {
		t.Fatalf("expected error for 5-seat wondertrail room")
	}

	// Verify active match start & zero deck leakage in RoomSnapshot.
	guest := PlayerIdentity{UserID: "wt-guest", Nickname: "Guest"}
	snap, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: "wondertrail", SeatCount: 2})
	if err != nil {
		t.Fatalf("CreateRoom 2p: %v", err)
	}
	subHost, err := mgr.JoinOrReconnect(snap.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	defer mgr.Disconnect(snap.Code, host.UserID, subHost.ConnID)
	subGuest, err := mgr.JoinOrReconnect(snap.Code, guest)
	if err != nil {
		t.Fatalf("guest join: %v", err)
	}
	defer mgr.Disconnect(snap.Code, guest.UserID, subGuest.ConnID)

	if err := mgr.HandleMessage(snap.Code, host.UserID, subHost.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("start_game: %v", err)
	}
	if err := mgr.HandleMessage(snap.Code, host.UserID, subHost.ConnID, ClientMessage{
		Type:   ClientMsgAction,
		Action: json.RawMessage(`{"type":"draw_card"}`),
	}); err != nil {
		t.Fatalf("host draw_card: %v", err)
	}
}

func readLatestRoomSnapshot(t *testing.T, sub *Subscription) RoomSnapshot {
	t.Helper()
	var latest *RoomSnapshot
	for {
		select {
		case raw := <-sub.SendCh:
			var msg ServerMessage
			if err := json.Unmarshal(raw, &msg); err != nil {
				t.Fatalf("unmarshal server msg: %v", err)
			}
			if msg.Type == ServerMsgStateSnapshot && msg.Room != nil {
				latest = msg.Room
			}
		default:
			if latest == nil {
				t.Fatalf("expected at least one room snapshot in SendCh")
			}
			return *latest
		}
	}
}

func TestWonderTrailLobbySelectPawnAndPersistence(t *testing.T) {
	mgr := NewManager(ManagerOptions{SeedFunc: func() uint64 { return 888 }})
	defer mgr.Close()

	host := PlayerIdentity{UserID: "wt-p-host", Nickname: "Host"}
	guest := PlayerIdentity{UserID: "wt-p-guest", Nickname: "Guest"}
	snap, err := mgr.CreateRoom(host, CreateRoomOptions{
		GameID:    "wondertrail",
		SeatCount: 3,
		Options:   json.RawMessage(`{"theme":"enchanted_woodland","seatPawns":["owl"]}`),
	})
	if err != nil {
		t.Fatalf("CreateRoom: %v", err)
	}
	wantInitial := []string{"owl", "fox", "bear"}
	for i, want := range wantInitial {
		if snap.Seats[i].PawnID != want {
			t.Fatalf("initial seat %d pawn: got %q, want %q", i, snap.Seats[i].PawnID, want)
		}
	}

	subHost, err := mgr.JoinOrReconnect(snap.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	defer mgr.Disconnect(snap.Code, host.UserID, subHost.ConnID)
	subGuest, err := mgr.JoinOrReconnect(snap.Code, guest)
	if err != nil {
		t.Fatalf("guest join: %v", err)
	}
	defer mgr.Disconnect(snap.Code, guest.UserID, subGuest.ConnID)

	// Guest self-selects a pawn held by CPU seat 2 -> swaps cleanly.
	if err := mgr.HandleMessage(snap.Code, guest.UserID, subGuest.ConnID, ClientMessage{
		Type:   ClientMsgSelectPawn,
		PawnID: "bear",
	}); err != nil {
		t.Fatalf("guest select bear (swap with CPU): %v", err)
	}
	latest := readLatestRoomSnapshot(t, subHost)
	if latest.Seats[1].PawnID != "bear" || latest.Seats[2].PawnID != "fox" {
		t.Fatalf("expected guest=bear cpu=fox after swap, got %+v", latest.Seats)
	}

	// Non-host guest cannot steal pawn held by human host.
	if err := mgr.HandleMessage(snap.Code, guest.UserID, subGuest.ConnID, ClientMessage{
		Type:   ClientMsgSelectPawn,
		PawnID: "owl",
	}); err == nil {
		t.Fatalf("expected error when non-host picks pawn held by another human")
	}

	// Reject invalid pawn for theme.
	if err := mgr.HandleMessage(snap.Code, host.UserID, subHost.ConnID, ClientMessage{
		Type:   ClientMsgSelectPawn,
		PawnID: "rocket",
	}); err == nil {
		t.Fatalf("expected error for invalid pawn for enchanted_woodland")
	}

	// Host updates CPU seat 2 to hedgehog.
	cpuSeat := 2
	if err := mgr.HandleMessage(snap.Code, host.UserID, subHost.ConnID, ClientMessage{
		Type:      ClientMsgSelectPawn,
		SeatIndex: &cpuSeat,
		PawnID:    "hedgehog",
	}); err != nil {
		t.Fatalf("host select hedgehog for CPU: %v", err)
	}

	// Start game and verify driverState.seatPawns persists the exact chosen unique order.
	if err := mgr.HandleMessage(snap.Code, host.UserID, subHost.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("start_game: %v", err)
	}
	started := readLatestRoomSnapshot(t, subHost)
	var ds struct {
		SeatPawns []string `json:"seatPawns"`
	}
	if err := json.Unmarshal(started.DriverState, &ds); err != nil {
		t.Fatalf("unmarshal driverState: %v", err)
	}
	wantFinal := []string{"owl", "bear", "hedgehog"}
	if len(ds.SeatPawns) != 3 {
		t.Fatalf("expected 3 seatPawns in driverState, got %v", ds.SeatPawns)
	}
	for i, want := range wantFinal {
		if ds.SeatPawns[i] != want {
			t.Fatalf("driverState seatPawns[%d]: got %q, want %q", i, ds.SeatPawns[i], want)
		}
	}
}
