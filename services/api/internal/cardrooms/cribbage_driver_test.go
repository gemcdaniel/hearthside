package cardrooms

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/cards/cribbage"
)

func TestCribbageDriverLifecycleAndSecrecy(t *testing.T) {
	d := NewCribbageDriver()
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "Zorp", CharacterID: cards.CharZorp, Difficulty: cards.DifficultyMedium},
	}
	st, err := d.Init(42, seats, json.RawMessage(`{"targetScore":61}`))
	if err != nil {
		t.Fatalf("Init: %v", err)
	}
	cState := st.(*cribbage.GameState)
	snap0Raw, err := d.SnapshotForSeat(st, 0)
	if err != nil {
		t.Fatalf("SnapshotForSeat: %v", err)
	}
	var snap0 cribbage.SeatSnapshot
	if err := json.Unmarshal(snap0Raw, &snap0); err != nil {
		t.Fatalf("unmarshal snap0: %v", err)
	}
	for _, opp := range cState.Hands[1] {
		if strings.Contains(string(snap0Raw), `"`+opp.String()+`"`) {
			t.Fatalf("seat 0 snapshot leaked opponent card %s", opp)
		}
	}
	if len(snap0.CribCards) != 0 {
		t.Fatal("crib leaked before show_crib")
	}
	cfg, _ := cards.NewBotConfig(cards.CharZorp, cards.DifficultyMedium)
	actRaw, err := d.ComputeBotAction(st, 0, cfg)
	if err != nil {
		t.Fatalf("ComputeBotAction: %v", err)
	}
	if _, _, err := d.ApplyAction(st, 0, actRaw); err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
}
