package wordtiles

import (
	"errors"
	"slices"
	"testing"
)

func TestEvaluateGuessTwoPassDuplicates(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		target string
		guess  string
		want   []TileState
	}{
		{
			name:   "APPLE vs PAPAL classic two-pass duplicate",
			target: "APPLE",
			guess:  "PAPAL",
			want:   []TileState{TilePresent, TilePresent, TileCorrect, TileAbsent, TilePresent},
		},
		{
			name:   "SPEED vs ERASE double letter both present",
			target: "SPEED",
			guess:  "ERASE",
			want:   []TileState{TilePresent, TileAbsent, TileAbsent, TilePresent, TilePresent},
		},
		{
			name:   "ABBEY vs KEBAB green plus misplaced second B",
			target: "ABBEY",
			guess:  "KEBAB",
			want:   []TileState{TileAbsent, TilePresent, TileCorrect, TilePresent, TilePresent},
		},
		{
			name:   "CRANE vs NANNY exact N at pos 3 consumes count before pos 0 N",
			target: "CRANE",
			guess:  "NANNY",
			want:   []TileState{TileAbsent, TilePresent, TileAbsent, TileCorrect, TileAbsent},
		},
		{
			name:   "ROBOT vs FLOOR exact O consumes count before earlier O",
			target: "ROBOT",
			guess:  "FLOOR",
			want:   []TileState{TileAbsent, TileAbsent, TilePresent, TileCorrect, TilePresent},
		},
		{
			name:   "lowercase 4-letter exact match",
			target: "moon",
			guess:  "MOON",
			want:   []TileState{TileCorrect, TileCorrect, TileCorrect, TileCorrect},
		},
		{
			name:   "6-letter all absent",
			target: "CASTLE",
			guess:  "PORING",
			want:   []TileState{TileAbsent, TileAbsent, TileAbsent, TileAbsent, TileAbsent, TileAbsent},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			got, err := EvaluateGuess(tc.target, tc.guess)
			if err != nil {
				t.Fatalf("EvaluateGuess(%q, %q) unexpected error: %v", tc.target, tc.guess, err)
			}
			if !slices.Equal(got, tc.want) {
				t.Fatalf("EvaluateGuess(%q, %q) = %v, want %v", tc.target, tc.guess, got, tc.want)
			}
		})
	}
}

func TestEvaluateGuessErrors(t *testing.T) {
	t.Parallel()

	if _, err := EvaluateGuess("CRANE", "BOOK"); !errors.Is(err, ErrLengthMismatch) {
		t.Fatalf("expected ErrLengthMismatch, got %v", err)
	}
	if _, err := EvaluateGuess("12345", "CRANE"); !errors.Is(err, ErrInvalidWord) {
		t.Fatalf("expected ErrInvalidWord for digits, got %v", err)
	}
	if _, err := EvaluateGuess("CRANE", ""); !errors.Is(err, ErrInvalidWord) {
		t.Fatalf("expected ErrInvalidWord for empty guess, got %v", err)
	}
}

func FuzzEvaluateGuess(f *testing.F) {
	f.Add("APPLE", "PAPAL")
	f.Add("SPEED", "ERASE")
	f.Add("ABBEY", "KEBAB")
	f.Add("BOOK", "LOOK")
	f.Add("GARDEN", "DANGER")
	f.Add("invalid!", "CRANE")

	f.Fuzz(func(t *testing.T, target, guess string) {
		states, err := EvaluateGuess(target, guess)
		nt, okT := NormalizeWord(target)
		ng, okG := NormalizeWord(guess)

		if !okT || !okG || len(nt) != len(ng) {
			if err == nil {
				t.Fatalf("expected error for target=%q guess=%q", target, guess)
			}
			return
		}
		if err != nil {
			t.Fatalf("unexpected error for valid target=%q guess=%q: %v", target, guess, err)
		}
		if len(states) != len(nt) {
			t.Fatalf("len(states)=%d != len(target)=%d", len(states), len(nt))
		}

		var targetCounts [26]int
		var matchedCounts [26]int
		for i := 0; i < len(nt); i++ {
			targetCounts[nt[i]-'A']++
			if ng[i] == nt[i] && states[i] != TileCorrect {
				t.Fatalf("exact match at %d not marked correct: %v", i, states)
			}
			if states[i] == TileCorrect && ng[i] != nt[i] {
				t.Fatalf("non-match at %d marked correct: %v", i, states)
			}
			if states[i] == TileCorrect || states[i] == TilePresent {
				matchedCounts[ng[i]-'A']++
			}
		}

		for ch := 0; ch < 26; ch++ {
			if matchedCounts[ch] > targetCounts[ch] {
				t.Fatalf("letter %c matched %d times > target count %d (target=%q guess=%q states=%v)",
					byte('A'+ch), matchedCounts[ch], targetCounts[ch], nt, ng, states)
			}
		}
	})
}
