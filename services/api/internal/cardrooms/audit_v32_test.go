package cardrooms

import (
	"encoding/json"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/board/backgammon"
	"github.com/gemcdaniel/hearthside/engine/board/chess"
	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestAuditV32DriversEnforceServerDiceAndSeatOwnership(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "Bob"},
	}

	// Backgammon driver strictly ignores client-supplied dice values on roll.
	bgDriver := NewBackgammonDriver()
	bgState, err := bgDriver.Init(42, seats, nil)
	if err != nil {
		t.Fatalf("bg Init: %v", err)
	}
	bs := bgState.(*backgammon.GameState)
	bs.Phase = backgammon.PhaseRolling
	bs.RemainingDice = nil
	bs.Turn = 0

	// Wrong seat cannot roll.
	if _, _, err := bgDriver.ApplyAction(bs, 1, json.RawMessage(`{"type":"roll","dice":[6,6]}`)); err == nil {
		t.Fatal("expected non-active seat roll rejection")
	}
	// Forged dice=[6,6] from active seat produces server PRNG roll, not guaranteed [6,6].
	nextBG, _, err := bgDriver.ApplyAction(bs, 0, json.RawMessage(`{"type":"roll","dice":[6,6]}`))
	if err != nil {
		t.Fatalf("server roll failed: %v", err)
	}
	ns := nextBG.(*backgammon.GameState)
	if ns.Dice[0] == 6 && ns.Dice[1] == 6 {
		t.Fatalf("server roll unexpectedly matched forged [6,6] (seed 42)")
	}

	// Chess driver supports off-turn draw accept/decline/resign via CanSeatAct.
	chDriver := NewChessDriver()
	chState, err := chDriver.Init(7, seats, json.RawMessage(`{"playAs":"white"}`))
	if err != nil {
		t.Fatalf("chess Init: %v", err)
	}
	cs := chState.(*chess.GameState)
	if !cs.CanSeatAct(1) {
		t.Fatal("expected off-turn seat to satisfy CanSeatAct")
	}
	afterOffer, _, err := chDriver.ApplyAction(cs, 0, json.RawMessage(`{"type":"offer_draw"}`))
	if err != nil {
		t.Fatalf("offer_draw: %v", err)
	}
	// Seat 1 (off-turn) accepts draw -> finished tie.
	afterAccept, _, err := chDriver.ApplyAction(afterOffer, 1, json.RawMessage(`{"type":"accept_draw"}`))
	if err != nil {
		t.Fatalf("off-turn accept_draw failed: %v", err)
	}
	if !chDriver.IsFinished(afterAccept) {
		t.Fatal("expected Chess match finished after accepted draw")
	}

	// Mancala driver rejects forged/missing pit cleanly.
	mcDriver := NewMancalaDriver()
	mcState, err := mcDriver.Init(5, seats, nil)
	if err != nil {
		t.Fatalf("mancala Init: %v", err)
	}
	if _, _, err := mcDriver.ApplyAction(mcState, 0, json.RawMessage(`{"type":"sow"}`)); err == nil {
		t.Fatal("expected missing pit rejection")
	}
	if _, _, err := mcDriver.ApplyAction(mcState, 0, json.RawMessage(`{"type":"sow","pit":9}`)); err == nil {
		t.Fatal("expected opponent pit rejection")
	}
}
