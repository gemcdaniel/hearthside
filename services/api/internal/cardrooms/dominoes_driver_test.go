package cardrooms

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/board/dominoes"
	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestDominoesDriverHiddenHandIsolationAndPlay(t *testing.T) {
	driver := NewDominoesDriver()
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "Bob"},
		{Index: 2, Kind: cards.SeatCPU, DisplayName: "Zorp", Difficulty: cards.DifficultyMedium},
	}
	state, err := driver.Init(777, seats, json.RawMessage(`{"mode":"all_fives","targetScore":100}`))
	if err != nil {
		t.Fatalf("Init: %v", err)
	}
	st := state.(*dominoes.GameState)

	// Seat 0 snapshot must never contain seat 1 tiles or boneyard tiles/key.
	raw0, err := driver.SnapshotForSeat(state, 0)
	if err != nil {
		t.Fatalf("SnapshotForSeat(0): %v", err)
	}
	s0 := string(raw0)
	if strings.Contains(s0, `"boneyard"`) {
		t.Fatalf("seat 0 snapshot leaked boneyard key")
	}
	for _, tile := range st.Hands[1] {
		if strings.Contains(s0, `"`+tile.ID+`"`) {
			t.Fatalf("seat 0 snapshot leaked seat 1 tile %s", tile.ID)
		}
	}
	for _, tile := range st.Boneyard {
		if strings.Contains(s0, `"`+tile.ID+`"`) {
			t.Fatalf("seat 0 snapshot leaked boneyard tile %s", tile.ID)
		}
	}

	// Out-of-turn play rejected.
	wrongSeat := (st.Turn + 1) % 3
	if _, _, err := driver.ApplyAction(state, wrongSeat, json.RawMessage(`{"type":"pass"}`)); err == nil {
		t.Fatalf("expected out-of-turn action error")
	}

	// Bot completes a legal move on opening turn.
	actRaw, err := driver.ComputeBotAction(state, st.Turn, cards.BotConfig{Difficulty: cards.DifficultyHard})
	if err != nil {
		t.Fatalf("ComputeBotAction: %v", err)
	}
	nextState, _, err := driver.ApplyAction(state, st.Turn, actRaw)
	if err != nil {
		t.Fatalf("ApplyAction(bot): %v", err)
	}
	if nextState.(*dominoes.GameState).MoveCount != 1 {
		t.Fatalf("expected MoveCount=1")
	}
}
