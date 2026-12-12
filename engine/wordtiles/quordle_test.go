package wordtiles

import (
	"errors"
	"testing"
)

func TestEvaluateQuordleLifecycle(t *testing.T) {
	t.Parallel()

	targets := [4]string{"CRANE", "SLATE", "HEART", "CLOUD"}

	// Solve board 0 on guess 1, board 1 on guess 3, board 2 on guess 6, board 3 on guess 9.
	guesses := []string{
		"CRANE",
		"PLANT",
		"SLATE",
		"MUSIC",
		"STONE",
		"HEART",
		"LIGHT",
		"WATER",
		"CLOUD",
	}

	state, err := EvaluateQuordle(targets, guesses)
	if err != nil {
		t.Fatalf("EvaluateQuordle failed: %v", err)
	}
	if !state.Won || state.Status != StatusWon || state.GuessCount != 9 {
		t.Fatalf("unexpected Quordle won state: %+v", state)
	}

	expectedSolvedAt := []int{1, 3, 6, 9}
	for i, wantAt := range expectedSolvedAt {
		b := state.Boards[i]
		if !b.Solved || b.SolvedAtGuess != wantAt {
			t.Fatalf("board %d solved=%v at=%d, want solved=true at=%d", i, b.Solved, b.SolvedAtGuess, wantAt)
		}
		if len(b.Rows) != wantAt {
			t.Fatalf("board %d accumulated %d rows after solving at guess %d", i, len(b.Rows), wantAt)
		}
	}

	// Exhausting 9 guesses without solving all 4 boards results in StatusLost.
	lostGuesses := []string{"CRANE", "SLATE", "HEART", "PLANT", "MUSIC", "STONE", "LIGHT", "WATER", "FLAME"}
	lostState, err := EvaluateQuordle(targets, lostGuesses)
	if err != nil {
		t.Fatalf("EvaluateQuordle lost case failed: %v", err)
	}
	if lostState.Won || lostState.Status != StatusLost {
		t.Fatalf("expected StatusLost, got %+v", lostState)
	}
	if lostState.Boards[3].Solved {
		t.Fatal("expected board 3 to remain unsolved")
	}

	// Extra guesses after all 4 boards are solved must fail cleanly.
	_, err = EvaluateQuordle(targets, []string{"CRANE", "SLATE", "HEART", "CLOUD", "PLANT"})
	if !errors.Is(err, ErrExtraGuessesAfterWin) {
		t.Fatalf("expected ErrExtraGuessesAfterWin, got %v", err)
	}

	// >9 guesses must fail cleanly.
	tooMany := append([]string{}, guesses...)
	tooMany = append(tooMany, "APPLE")
	if _, err := EvaluateQuordle(targets, tooMany); !errors.Is(err, ErrTooManyGuesses) {
		t.Fatalf("expected ErrTooManyGuesses, got %v", err)
	}
}
