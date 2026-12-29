package farkle

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func testSeats(n int) []cards.Seat {
	out := make([]cards.Seat, n)
	for i := range n {
		out[i] = cards.Seat{Index: i, Kind: cards.SeatHuman, DisplayName: "P"}
	}
	return out
}

func TestScoringCombosAndInvalidRejection(t *testing.T) {
	cases := []struct {
		faces []int
		want  int
		ok    bool
	}{
		{[]int{1}, 100, true},
		{[]int{5}, 50, true},
		{[]int{1, 1, 1}, 1000, true},
		{[]int{2, 2, 2}, 200, true},
		{[]int{6, 6, 6}, 600, true},
		{[]int{4, 4, 4, 4}, 1000, true},
		{[]int{3, 3, 3, 3, 3}, 2000, true},
		{[]int{2, 2, 2, 2, 2, 2}, 3000, true},
		{[]int{1, 2, 3, 4, 5, 6}, 1500, true},
		{[]int{2, 2, 3, 3, 6, 6}, 1500, true},
		{[]int{2, 2, 2, 4, 4, 4}, 2500, true},
		{[]int{1, 2}, 0, false},
		{[]int{2, 3, 4, 6}, 0, false},
	}
	for _, tc := range cases {
		got, ok := EvaluateSelection(tc.faces)
		if ok != tc.ok || got != tc.want {
			t.Fatalf("EvaluateSelection(%v) = (%d, %v), want (%d, %v)", tc.faces, got, ok, tc.want, tc.ok)
		}
	}
}

func TestNonScoringRejectionAndHotDice(t *testing.T) {
	st, err := NewGame(10, testSeats(2), DefaultOptions())
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.ActiveDice = []int{1, 2, 3, 4, 6, 6}
	st.SelectedMask = make([]bool, 6)
	recomputeDerived(st)

	badIdx := 1 // face 2 (non-scoring)
	if _, _, err := ApplyAction(st, 0, Action{Type: ActionToggleSelect, DieIndex: &badIdx}); err == nil {
		t.Fatalf("expected error selecting non-scoring die")
	}

	// Trigger Hot Dice with straight 1-6.
	st.ActiveDice = []int{1, 2, 3, 4, 5, 6}
	st.SelectedMask = []bool{true, true, true, true, true, true}
	recomputeDerived(st)
	next, events, err := ApplyAction(st, 0, Action{Type: ActionRoll})
	if err != nil {
		t.Fatalf("hot dice roll: %v", err)
	}
	if !next.Farkled && (!next.HotDice || next.TurnBank != 1500 || len(next.ActiveDice) != 6) {
		t.Fatalf("expected hot dice with turnBank=1500, got hot=%v bank=%d active=%v", next.HotDice, next.TurnBank, next.ActiveDice)
	}
	if next.HotDiceCount[0] != 1 {
		t.Fatalf("expected hotDiceCount=1, got %d", next.HotDiceCount[0])
	}
	hasHot := false
	for _, ev := range events {
		if ev == EventFarkleHotDice {
			hasHot = true
		}
	}
	if !hasHot {
		t.Fatalf("expected farkle_hot_dice event, got %v", events)
	}
}

func TestOpeningThresholdAndFinalRound(t *testing.T) {
	opts := Options{TargetScore: 5000, OpeningThreshold: 500, FinalRound: true}
	st, err := NewGame(5, testSeats(2), opts)
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.ActiveDice = []int{1, 5, 2, 3, 4, 6}
	st.SelectedMask = []bool{true, false, false, false, false, false}
	recomputeDerived(st)
	if st.CanBank {
		t.Fatalf("expected CanBank=false under 500 opening threshold")
	}
	if _, _, err := ApplyAction(st, 0, Action{Type: ActionBank}); err == nil {
		t.Fatalf("expected error banking under opening threshold")
	}

	// Score 5000 to trigger final round.
	st.Scores[0] = 4500
	st.ActiveDice = []int{1, 1, 1, 2, 3, 4}
	st.SelectedMask = []bool{true, true, true, false, false, false}
	recomputeDerived(st)
	st, _, err = ApplyAction(st, 0, Action{Type: ActionBank})
	if err != nil {
		t.Fatalf("trigger final round: %v", err)
	}
	if !st.FinalRoundActive || st.Phase != PhasePlaying || st.Turn != 1 {
		t.Fatalf("expected final round for seat 1, got active=%v phase=%s turn=%d", st.FinalRoundActive, st.Phase, st.Turn)
	}
	st.Scores[1] = 1000
	st.ActiveDice = []int{1, 2, 3, 4, 6, 6}
	st.SelectedMask = []bool{true, false, false, false, false, false}
	recomputeDerived(st)
	st, _, err = ApplyAction(st, 1, Action{Type: ActionBank})
	if err != nil {
		t.Fatalf("seat 1 final bank: %v", err)
	}
	if st.Phase != PhaseFinished || st.WinnerSeat != 0 {
		t.Fatalf("expected seat 0 winner after final round, got phase=%s winner=%d", st.Phase, st.WinnerSeat)
	}
}

func TestFullFarkleBotMatch(t *testing.T) {
	st, _ := NewGame(20261229, testSeats(2), Options{TargetScore: 5000, OpeningThreshold: 0, FinalRound: true})
	for i := range 400 {
		if st.Phase == PhaseFinished {
			break
		}
		act, err := ComputeBotAction(st, st.Turn, cards.BotConfig{Difficulty: cards.DifficultyMedium})
		if err != nil {
			t.Fatalf("step %d bot: %v", i, err)
		}
		st, _, err = ApplyAction(st, st.Turn, act)
		if err != nil {
			t.Fatalf("step %d apply: %v", i, err)
		}
	}
	if st.Phase != PhaseFinished {
		t.Fatalf("expected finished Farkle match, got scores=%v", st.Scores)
	}
}
