package wordtiles

import (
	"errors"
	"testing"
)

func TestValidateHardMode(t *testing.T) {
	t.Parallel()

	// Empty history accepts any valid candidate.
	if err := ValidateHardMode(nil, "CRANE"); err != nil {
		t.Fatalf("expected nil on empty history, got %v", err)
	}

	// KEBAB vs ABBEY: K=absent, E=present, B=correct (pos 2), A=present, B=present -> locks pos 2 = 'B' and requires >= 2 'B's, 1 'E', 1 'A'.
	states1, err := EvaluateGuess("ABBEY", "KEBAB")
	if err != nil {
		t.Fatalf("EvaluateGuess failed: %v", err)
	}
	history := []EvaluatedGuess{{Word: "KEBAB", States: states1}}

	// Violates locked green at 3rd letter (pos 2 must be B).
	err = ValidateHardMode(history, "BEADY")
	var viol *HardModeViolation
	if !errors.As(err, &viol) {
		t.Fatalf("expected *HardModeViolation, got %v", err)
	}
	if viol.Kind != ViolationLockedGreen || viol.Position != 2 || viol.Letter != "B" {
		t.Fatalf("unexpected locked green violation: %+v", viol)
	}

	// Keeps green B at pos 2, has A and E, but only 1 B -> violates duplicate count >= 2 B's.
	err = ValidateHardMode(history, "CABAL")
	if !errors.As(err, &viol) {
		t.Fatalf("expected *HardModeViolation for duplicate B count, got %v", err)
	}
	if viol.Kind != ViolationMissingYellow || viol.Letter != "B" || viol.RequiredCount != 2 {
		t.Fatalf("unexpected duplicate yellow violation: %+v", viol)
	}

	// Satisfies pos 2 = B, 2 B's, A, and E.
	if err := ValidateHardMode(history, "ABBEY"); err != nil {
		t.Fatalf("expected ABBEY to pass Hard Mode, got %v", err)
	}

	// Multiple prior guesses each revealing 1 A still only require max(1, 1) = 1 A (not cumulative 2).
	sA1, _ := EvaluateGuess("PLANT", "CRANE")
	sA2, _ := EvaluateGuess("PLANT", "STARE")
	multiHistory := []EvaluatedGuess{
		{Word: "CRANE", States: sA1},
		{Word: "STARE", States: sA2},
	}
	if err := ValidateHardMode(multiHistory, "PLANT"); err != nil {
		t.Fatalf("expected PLANT (with one A) to satisfy multi-guess history, got %v", err)
	}
}

func TestValidateQuordleHardMode(t *testing.T) {
	t.Parallel()

	// 1. Combined satisfiable clues across unsolved boards are enforced; solved boards are ignored.
	s0, _ := EvaluateGuess("CRANE", "CHIME") // C at pos 0, E at pos 4
	s1, _ := EvaluateGuess("SLATE", "PLAIN") // L at pos 1, A at pos 2
	sSolved, _ := EvaluateGuess("CLOUD", "CLOUD")
	boards := []QuordleBoardState{
		{Index: 0, Target: "CRANE", Rows: []EvaluatedGuess{{Word: "CHIME", States: s0}}, Solved: false},
		{Index: 1, Target: "SLATE", Rows: []EvaluatedGuess{{Word: "PLAIN", States: s1}}, Solved: false},
		{Index: 2, Target: "CLOUD", Rows: []EvaluatedGuess{{Word: "CLOUD", States: sSolved}}, Solved: true, SolvedAtGuess: 1},
		{Index: 3, Target: "BRINK", Rows: []EvaluatedGuess{{Word: "STOMP", States: []TileState{TileAbsent, TileAbsent, TileAbsent, TileAbsent, TileAbsent}}}, Solved: false},
	}

	// Candidate missing L at pos 1 violates combined lock (C _ _ _ E + _ L A _ _ => C L A _ E).
	err := ValidateQuordleHardMode(boards, "CRANE")
	var viol *HardModeViolation
	if !errors.As(err, &viol) {
		t.Fatalf("expected *HardModeViolation when combined clues violated, got %v", err)
	}

	// Candidate CLAVE satisfies C at 0, L at 1, A at 2, E at 4 (ignoring solved board CLOUD).
	if err := ValidateQuordleHardMode(boards, "CLAVE"); err != nil {
		t.Fatalf("expected CLAVE to satisfy combined unsolved clues, got %v", err)
	}

	// 2. Conflicting clues across unsolved boards: must satisfy at least one constrained unsolved board.
	c0, _ := EvaluateGuess("CRANE", "CRISP") // C at 0, R at 1
	c1, _ := EvaluateGuess("BLAME", "BLACK") // B at 0, L at 1, A at 2
	conflicting := []QuordleBoardState{
		{Index: 0, Target: "CRANE", Rows: []EvaluatedGuess{{Word: "CRISP", States: c0}}, Solved: false},
		{Index: 1, Target: "BLAME", Rows: []EvaluatedGuess{{Word: "BLACK", States: c1}}, Solved: false},
	}

	// Satisfies board 0 (C at 0, R at 1).
	if err := ValidateQuordleHardMode(conflicting, "CRANE"); err != nil {
		t.Fatalf("expected CRANE to satisfy board 0 in conflict fallback, got %v", err)
	}
	// Satisfies board 1 (B at 0, L at 1, A at 2).
	if err := ValidateQuordleHardMode(conflicting, "BLAME"); err != nil {
		t.Fatalf("expected BLAME to satisfy board 1 in conflict fallback, got %v", err)
	}
	// Satisfies neither board.
	err = ValidateQuordleHardMode(conflicting, "STOMP")
	if !errors.As(err, &viol) {
		t.Fatalf("expected *HardModeViolation when neither conflicting board satisfied, got %v", err)
	}
}
