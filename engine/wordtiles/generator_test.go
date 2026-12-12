package wordtiles

import (
	"errors"
	"slices"
	"testing"
	"time"
)

func TestDailyAndPracticeDeterminism(t *testing.T) {
	t.Parallel()

	modes := []Mode{Mode4Letter, Mode5Letter, Mode6Letter, ModeQuordle}
	for _, mode := range modes {
		p1, err := DailyPuzzle("2026-12-13", mode)
		if err != nil {
			t.Fatalf("DailyPuzzle(%s) failed: %v", mode, err)
		}
		p2, err := DailyPuzzle("2026-12-13", mode)
		if err != nil {
			t.Fatalf("DailyPuzzle(%s) second call failed: %v", mode, err)
		}
		if p1.ID != p2.ID || p1.Seed != p2.Seed || !slices.Equal(p1.Targets, p2.Targets) {
			t.Fatalf("DailyPuzzle(%s) non-deterministic: %+v vs %+v", mode, p1, p2)
		}
		for _, target := range p1.Targets {
			if !IsValidAnswer(p1.WordLength, target) {
				t.Fatalf("daily target %q not valid answer for len %d", target, p1.WordLength)
			}
		}

		pr1, err := PracticePuzzle(42, mode)
		if err != nil {
			t.Fatalf("PracticePuzzle(%s) failed: %v", mode, err)
		}
		pr2, err := PracticePuzzle(42, mode)
		if err != nil {
			t.Fatalf("PracticePuzzle(%s) second call failed: %v", mode, err)
		}
		if pr1.ID != pr2.ID || !slices.Equal(pr1.Targets, pr2.Targets) {
			t.Fatalf("PracticePuzzle(%s) non-deterministic: %+v vs %+v", mode, pr1, pr2)
		}
	}

	// Invalid dates & invalid modes fail cleanly.
	if _, err := DailyPuzzle("2026-13-01", Mode5Letter); !errors.Is(err, ErrInvalidDate) {
		t.Fatalf("expected ErrInvalidDate, got %v", err)
	}
	if _, err := DailyPuzzle("2026-12-1", Mode5Letter); !errors.Is(err, ErrInvalidDate) {
		t.Fatalf("expected ErrInvalidDate for short date, got %v", err)
	}
	if _, err := DailyPuzzle("2026-12-13", Mode("7-letter")); !errors.Is(err, ErrInvalidMode) {
		t.Fatalf("expected ErrInvalidMode, got %v", err)
	}
}

func TestQuordleTargetsAlwaysDistinct(t *testing.T) {
	t.Parallel()

	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	for i := 0; i < 100; i++ {
		date := start.AddDate(0, 0, i).Format("2006-01-02")
		p, err := DailyPuzzle(date, ModeQuordle)
		if err != nil {
			t.Fatalf("DailyPuzzle(%s, quordle) failed: %v", date, err)
		}
		assertFourDistinct(t, p.Targets)

		pr, err := PracticePuzzle(uint64(i), ModeQuordle)
		if err != nil {
			t.Fatalf("PracticePuzzle(%d, quordle) failed: %v", i, err)
		}
		assertFourDistinct(t, pr.Targets)
	}
}

func assertFourDistinct(t *testing.T, targets []string) {
	t.Helper()
	if len(targets) != 4 {
		t.Fatalf("expected 4 targets, got %d", len(targets))
	}
	seen := make(map[string]struct{}, 4)
	for _, word := range targets {
		if _, dup := seen[word]; dup {
			t.Fatalf("duplicate target %q in %v", word, targets)
		}
		seen[word] = struct{}{}
	}
}
