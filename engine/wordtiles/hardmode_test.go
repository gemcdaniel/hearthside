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
