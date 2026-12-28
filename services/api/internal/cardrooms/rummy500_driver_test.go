package cardrooms

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/cards/rummy500"
)

func TestRummy500DriverLifecycleAndSecrecy(t *testing.T) {
	d := NewRummy500Driver()
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "Maya", CharacterID: cards.CharMaya, Difficulty: cards.DifficultyMedium},
	}
	st, err := d.Init(99, seats, json.RawMessage(`{"targetScore":250,"includeJokers":true}`))
	if err != nil {
		t.Fatalf("Init: %v", err)
	}
	rState := st.(*rummy500.GameState)
	snap0Raw, err := d.SnapshotForSeat(st, 0)
	if err != nil {
		t.Fatalf("SnapshotForSeat: %v", err)
	}
	for _, opp := range rState.Hands[1] {
		if strings.Contains(string(snap0Raw), `"`+opp.String()+`"`) {
			t.Fatalf("seat 0 snapshot leaked opponent card %s", opp)
		}
	}
	cfg, _ := cards.NewBotConfig(cards.CharMaya, cards.DifficultyMedium)
	actRaw, err := d.ComputeBotAction(st, rState.Turn, cfg)
	if err != nil {
		t.Fatalf("ComputeBotAction: %v", err)
	}
	if _, _, err := d.ApplyAction(st, rState.Turn, actRaw); err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
}
