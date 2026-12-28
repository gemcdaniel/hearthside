package mancala

import (
	"encoding/json"
	"slices"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func testSeats() []cards.Seat {
	return []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "Barnaby", CharacterID: cards.CharBarnaby, Difficulty: cards.DifficultyMedium},
	}
}

func TestExtraTurnAndSowingSteps(t *testing.T) {
	st, err := NewGame(42, testSeats(), DefaultOptions())
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	// Pit 2 with 4 stones lands in store 6 -> extra turn.
	next, events, err := ApplyAction(st, 0, Action{Type: ActionSow, Pit: 2})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	if !next.LastExtraTurn || next.Turn != 0 || next.ExtraTurns[0] != 1 {
		t.Fatalf("expected extra turn for seat 0, got turn=%d extra=%v count=%d", next.Turn, next.LastExtraTurn, next.ExtraTurns[0])
	}
	wantSteps := []int{3, 4, 5, 6}
	if !slices.Equal(next.LastSowingSteps, wantSteps) {
		t.Fatalf("steps=%v want %v", next.LastSowingSteps, wantSteps)
	}
	if !slices.Contains(events, EventExtraTurn) {
		t.Fatalf("expected EventExtraTurn in %v", events)
	}
}

func TestSkipsOpponentStore(t *testing.T) {
	st, _ := NewGame(7, testSeats(), DefaultOptions())
	st.Pits = [14]int{0, 0, 0, 0, 0, 9, 0, 1, 1, 1, 1, 1, 1, 0}
	next, _, err := ApplyAction(st, 0, Action{Type: ActionSow, Pit: 5})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	if slices.Contains(next.LastSowingSteps, Store1) {
		t.Fatalf("seat 0 must skip opponent store 13, steps=%v", next.LastSowingSteps)
	}
	if next.Pits[Store1] != 0 {
		t.Fatalf("opponent store got stones: %d", next.Pits[Store1])
	}
	// 9th stone lands in empty pit 1, capturing opposite pit 11 (2 stones) + 1 = 3 (+1 already dropped in store 6 = 4).
	if next.Pits[Store0] != 4 || next.Pits[0] != 1 || next.Pits[1] != 0 || next.LastCapturedCount != 3 {
		t.Fatalf("unexpected pits after wrap-around sow + capture: %v captured=%d", next.Pits, next.LastCapturedCount)
	}
}

func TestCaptureRuleOnAndOff(t *testing.T) {
	// Capture ON: seat 0 sows pit 1 (1 stone) into empty pit 2, opposite is pit 10 (5 stones).
	st, _ := NewGame(1, testSeats(), Options{StonesPerPit: 4, CaptureRule: true})
	st.Pits = [14]int{0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 5, 1, 0, 0}
	next, events, err := ApplyAction(st, 0, Action{Type: ActionSow, Pit: 1})
	if err != nil {
		t.Fatalf("ApplyAction capture on: %v", err)
	}
	if next.Pits[Store0] != 6 || next.Pits[2] != 0 || next.Pits[10] != 0 {
		t.Fatalf("capture failed: pits=%v", next.Pits)
	}
	if next.LastCapturedCount != 6 || next.Captures[0] != 1 || !slices.Contains(events, EventCapture) {
		t.Fatalf("expected capture metadata & event, got count=%d captures=%v events=%v", next.LastCapturedCount, next.Captures, events)
	}

	// Capture OFF: same position should NOT capture.
	stOff, _ := NewGame(1, testSeats(), Options{StonesPerPit: 4, CaptureRule: false})
	stOff.Pits = [14]int{0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 5, 1, 0, 0}
	nextOff, eventsOff, err := ApplyAction(stOff, 0, Action{Type: ActionSow, Pit: 1})
	if err != nil {
		t.Fatalf("ApplyAction capture off: %v", err)
	}
	if nextOff.Pits[Store0] != 0 || nextOff.Pits[2] != 1 || nextOff.Pits[10] != 5 {
		t.Fatalf("expected no capture when disabled, pits=%v", nextOff.Pits)
	}
	if slices.Contains(eventsOff, EventCapture) {
		t.Fatalf("unexpected EventCapture when disabled")
	}
}

func TestEndOfGameSweepAndTie(t *testing.T) {
	st, _ := NewGame(9, testSeats(), DefaultOptions())
	st.Pits = [14]int{0, 0, 0, 0, 0, 1, 11, 2, 2, 2, 2, 2, 2, 0}
	next, _, err := ApplyAction(st, 0, Action{Type: ActionSow, Pit: 5})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	if next.Phase != PhaseFinished {
		t.Fatalf("expected finished phase, got %s", next.Phase)
	}
	if !next.IsTie || next.WinnerSeat != -1 {
		t.Fatalf("expected tie 12-12, got isTie=%v winner=%d stores=%d/%d", next.IsTie, next.WinnerSeat, next.Pits[Store0], next.Pits[Store1])
	}
}

func TestOptionsDefaultCaptureRuleTrue(t *testing.T) {
	var opts Options
	if err := json.Unmarshal([]byte(`{"stonesPerPit":3}`), &opts); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if opts.StonesPerPit != 3 || !opts.CaptureRule {
		t.Fatalf("got %+v, want StonesPerPit=3 CaptureRule=true", opts)
	}
}

func TestBotsProduceLegalMovesAndFullGameCompletes(t *testing.T) {
	for _, diff := range []cards.Difficulty{cards.DifficultyEasy, cards.DifficultyMedium, cards.DifficultyHard} {
		st, _ := NewGame(123, testSeats(), Options{StonesPerPit: 3, CaptureRule: true})
		cfg, _ := cards.NewBotConfig(cards.CharZorp, diff)
		for step := 0; step < 200 && st.Phase == PhasePlaying; step++ {
			act, err := ComputeBotAction(st, st.Turn, cfg)
			if err != nil {
				t.Fatalf("diff=%s step=%d ComputeBotAction: %v", diff, step, err)
			}
			st, _, err = ApplyAction(st, st.Turn, act)
			if err != nil {
				t.Fatalf("diff=%s step=%d ApplyAction(%+v): %v", diff, step, act, err)
			}
		}
		if st.Phase != PhaseFinished {
			t.Fatalf("diff=%s game did not terminate", diff)
		}
		total := 0
		for _, v := range st.Pits {
			total += v
		}
		if total != 36 {
			t.Fatalf("diff=%s stone conservation broken: total=%d want 36", diff, total)
		}
	}
}
