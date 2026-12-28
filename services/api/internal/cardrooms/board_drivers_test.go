package cardrooms

import (
	"encoding/json"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestBoardDriversLifecycleAndSeatValidation(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatCPU, DisplayName: "A", CharacterID: cards.CharZorp, Difficulty: cards.DifficultyEasy},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "B", CharacterID: cards.CharMaya, Difficulty: cards.DifficultyEasy},
	}

	drivers := []struct {
		name   string
		driver CardGameDriver
		opts   json.RawMessage
	}{
		{"connectfour", NewConnectFourDriver(), json.RawMessage(`{"boardSize":"standard"}`)},
		{"checkers", NewCheckersDriver(), json.RawMessage(`{"forcedJump":true}`)},
		{"reversi", NewReversiDriver(), json.RawMessage(`{"openingStyle":"cross","showHints":true}`)},
		{"mancala", NewMancalaDriver(), json.RawMessage(`{"stonesPerPit":4,"captureRule":true}`)},
		{"backgammon", NewBackgammonDriver(), json.RawMessage(`{"matchTarget":1,"doublingCube":false,"showPipCount":true}`)},
		{"chess", NewChessDriver(), json.RawMessage(`{"playAs":"white","moveHints":true,"allowUndo":true}`)},
	}

	for _, tc := range drivers {
		st, err := tc.driver.Init(42, seats, tc.opts)
		if err != nil {
			t.Fatalf("%s Init: %v", tc.name, err)
		}
		if _, err := tc.driver.SnapshotForSeat(st, 0); err != nil {
			t.Fatalf("%s SnapshotForSeat: %v", tc.name, err)
		}
		act, err := tc.driver.ComputeBotAction(st, st.ActiveSeat(), cards.BotConfig{Difficulty: cards.DifficultyEasy})
		if err != nil {
			t.Fatalf("%s ComputeBotAction: %v", tc.name, err)
		}
		next, _, err := tc.driver.ApplyAction(st, st.ActiveSeat(), act)
		if err != nil {
			t.Fatalf("%s ApplyAction: %v", tc.name, err)
		}
		if next == nil {
			t.Fatalf("%s ApplyAction returned nil state", tc.name)
		}
		if _, err := tc.driver.Summary(next); err != nil {
			t.Fatalf("%s Summary: %v", tc.name, err)
		}
	}

	mgr := NewManager(ManagerOptions{SeedFunc: func() uint64 { return 1 }})
	defer mgr.Close()
	host := PlayerIdentity{UserID: "u1", Nickname: "Host"}
	for idx, gid := range []string{"connectfour", "checkers", "reversi", "mancala", "backgammon", "chess"} {
		gameHost := PlayerIdentity{UserID: "u-" + gid, Nickname: host.Nickname + string(rune('1'+idx))}
		if _, err := mgr.CreateRoom(gameHost, CreateRoomOptions{GameID: gid, SeatCount: 3}); err == nil {
			t.Fatalf("expected error creating 3-seat %s room", gid)
		}
		snap, err := mgr.CreateRoom(gameHost, CreateRoomOptions{GameID: gid, SeatCount: 2})
		if err != nil {
			t.Fatalf("CreateRoom %s: %v", gid, err)
		}
		if snap.GameID != gid {
			t.Fatalf("expected gameId %s, got %s", gid, snap.GameID)
		}
	}
}
