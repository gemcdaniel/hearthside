package cardrooms

import (
	"encoding/json"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestDiceDriversServerAuthoritativeRollsAndValidation(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, UserID: "u0", DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "Pip", CharacterID: cards.CharPip, Difficulty: cards.DifficultyMedium},
	}

	yd := NewYachtDriver()
	yst, err := yd.Init(77, seats, json.RawMessage(`{"yachtBonus":true}`))
	if err != nil {
		t.Fatalf("yacht Init: %v", err)
	}
	if _, _, err := yd.ApplyAction(yst, 1, json.RawMessage(`{"type":"roll"}`)); err == nil {
		t.Fatalf("expected error on out-of-turn yacht roll")
	}
	yA, _, err := yd.ApplyAction(yst, 0, json.RawMessage(`{"type":"roll","dice":[6,6,6,6,6]}`))
	if err != nil {
		t.Fatalf("yacht roll A: %v", err)
	}
	yB, _, err := yd.ApplyAction(yst, 0, json.RawMessage(`{"type":"roll"}`))
	if err != nil {
		t.Fatalf("yacht roll B: %v", err)
	}
	sA, _ := yd.SnapshotForSeat(yA, 0)
	sB, _ := yd.SnapshotForSeat(yB, 0)
	if string(sA) != string(sB) {
		t.Fatalf("client-injected dice altered authoritative yacht roll")
	}

	fd := NewFarkleDriver()
	fst, err := fd.Init(88, seats, json.RawMessage(`{"targetScore":5000,"openingThreshold":0,"finalRound":true}`))
	if err != nil {
		t.Fatalf("farkle Init: %v", err)
	}
	if _, _, err := fd.ApplyAction(fst, 1, json.RawMessage(`{"type":"roll"}`)); err == nil {
		t.Fatalf("expected error on out-of-turn farkle roll")
	}
	fA, _, err := fd.ApplyAction(fst, 0, json.RawMessage(`{"type":"roll","activeDice":[1,1,1,1,1,1]}`))
	if err != nil {
		t.Fatalf("farkle roll A: %v", err)
	}
	fB, _, err := fd.ApplyAction(fst, 0, json.RawMessage(`{"type":"roll"}`))
	if err != nil {
		t.Fatalf("farkle roll B: %v", err)
	}
	fsA, _ := fd.SnapshotForSeat(fA, 0)
	fsB, _ := fd.SnapshotForSeat(fB, 0)
	if string(fsA) != string(fsB) {
		t.Fatalf("client-injected dice altered authoritative farkle roll")
	}
}

func TestDiceManagerSupportsTwoToFourSeats(t *testing.T) {
	mgr := NewManager(ManagerOptions{SeedFunc: func() uint64 { return 321 }})
	defer mgr.Close()

	for _, gid := range []string{"yacht", "farkle"} {
		for _, n := range []int{2, 3, 4} {
			host := PlayerIdentity{UserID: gid + "-h-" + string(rune('0'+n)), Nickname: "Host"}
			snap, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: gid, SeatCount: n})
			if err != nil {
				t.Fatalf("CreateRoom %s %d seats: %v", gid, n, err)
			}
			if snap.SeatCount != n || snap.GameID != gid {
				t.Fatalf("unexpected snapshot: %+v", snap)
			}
		}
	}
}
