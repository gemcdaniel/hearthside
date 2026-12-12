package sudoku

import (
	"bytes"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func TestGenerateProperties(t *testing.T) {
	tiers := []Difficulty{DifficultyEasy, DifficultyMedium, DifficultyHard}
	seeds := []uint64{1, 42, 2026}

	for _, tier := range tiers {
		for _, seed := range seeds {
			rec1, err := Generate(seed, tier)
			if err != nil {
				t.Fatalf("Generate(seed=%d, tier=%s) failed: %v", seed, tier, err)
			}
			rec2, err := Generate(seed, tier)
			if err != nil {
				t.Fatalf("second Generate(seed=%d, tier=%s) failed: %v", seed, tier, err)
			}

			raw1, err := json.Marshal(rec1)
			if err != nil {
				t.Fatalf("json.Marshal(rec1) failed: %v", err)
			}
			raw2, err := json.Marshal(rec2)
			if err != nil {
				t.Fatalf("json.Marshal(rec2) failed: %v", err)
			}
			if !bytes.Equal(raw1, raw2) {
				t.Fatalf("Generate(seed=%d, tier=%s) is not deterministic:\n%s\nvs\n%s", seed, tier, raw1, raw2)
			}

			if rec1.ID == "" || rec1.EngineVersion != EngineVersion || rec1.Difficulty != tier {
				t.Fatalf("unexpected record metadata: %+v", rec1)
			}

			board, err := ParseBoardString(rec1.Clues)
			if err != nil {
				t.Fatalf("ParseBoardString(Clues) failed: %v", err)
			}
			cnt, err := board.CountSolutions(2)
			if err != nil || cnt != 1 {
				t.Fatalf("generated puzzle uniqueness count = %d, err = %v", cnt, err)
			}

			solved, ok, err := board.SolveBacktrack()
			if err != nil || !ok {
				t.Fatalf("SolveBacktrack failed: ok=%v err=%v", ok, err)
			}
			if solved.String() != rec1.Solution {
				t.Fatalf("SolveBacktrack() = %s, want Solution = %s", solved.String(), rec1.Solution)
			}

			gradeRes, err := Grade(&board)
			if err != nil {
				t.Fatalf("Grade failed on generated puzzle: %v", err)
			}
			if gradeRes.Difficulty != tier {
				t.Fatalf("Grade difficulty = %s, want %s", gradeRes.Difficulty, tier)
			}
		}
	}
}

func TestSymmetryGenerationModes(t *testing.T) {
	tiers := []Difficulty{DifficultyEasy, DifficultyMedium, DifficultyHard}
	seeds := []uint64{1, 2, 7}

	// SymmetryRotational must match legacy Generate byte-for-byte.
	for _, tier := range tiers {
		for _, seed := range seeds {
			legacy, err := Generate(seed, tier)
			if err != nil {
				t.Fatalf("Generate(seed=%d, tier=%s) failed: %v", seed, tier, err)
			}
			explicit, err := GenerateWithOptions(seed, tier, GenerateOptions{Symmetry: SymmetryRotational})
			if err != nil {
				t.Fatalf("GenerateWithOptions(rotational, seed=%d, tier=%s) failed: %v", seed, tier, err)
			}
			if legacy.ID != explicit.ID || legacy.Clues != explicit.Clues || legacy.Solution != explicit.Solution {
				t.Fatalf("rotational symmetry mismatch for seed=%d tier=%s", seed, tier)
			}
		}
	}

	// SymmetryAsymmetric produces valid, uniquely solvable, graded, non-symmetric puzzles.
	for _, tier := range tiers {
		for _, seed := range seeds {
			rec, err := GenerateWithOptions(seed, tier, GenerateOptions{Symmetry: SymmetryAsymmetric})
			if err != nil {
				t.Fatalf("GenerateWithOptions(asymmetric, seed=%d, tier=%s) failed: %v", seed, tier, err)
			}
			repeat, err := GenerateWithOptions(seed, tier, GenerateOptions{Symmetry: SymmetryAsymmetric})
			if err != nil {
				t.Fatalf("repeat GenerateWithOptions(asymmetric, seed=%d, tier=%s) failed: %v", seed, tier, err)
			}
			if rec.ID != repeat.ID || rec.Clues != repeat.Clues || rec.Solution != repeat.Solution {
				t.Fatalf("asymmetric generation not deterministic for seed=%d tier=%s", seed, tier)
			}
			if IsSymmetric(rec.Clues) {
				t.Fatalf("expected asymmetric clue mask for seed=%d tier=%s, got symmetric %s", seed, tier, rec.Clues)
			}
			if !strings.Contains(rec.ID, "-a-") {
				t.Fatalf("expected asymmetric ID marker '-a-' in %q", rec.ID)
			}

			board, err := ParseBoardString(rec.Clues)
			if err != nil {
				t.Fatalf("ParseBoardString failed: %v", err)
			}
			cnt, err := board.CountSolutions(2)
			if err != nil || cnt != 1 {
				t.Fatalf("asymmetric uniqueness count = %d, err = %v", cnt, err)
			}
			solved, ok, err := board.SolveBacktrack()
			if err != nil || !ok || solved.String() != rec.Solution {
				t.Fatalf("SolveBacktrack mismatch: ok=%v err=%v", ok, err)
			}
			gradeRes, err := Grade(&board)
			if err != nil || gradeRes.Difficulty != tier {
				t.Fatalf("Grade = (%v, %v), want %s", gradeRes.Difficulty, err, tier)
			}
		}
	}

	// SymmetryMixed yields both rotational and asymmetric puzzles across a seed range.
	var symCount, asymCount int
	for seed := uint64(1); seed <= 20; seed++ {
		rec, err := GenerateWithOptions(seed, DifficultyEasy, GenerateOptions{Symmetry: SymmetryMixed})
		if err != nil {
			t.Fatalf("GenerateWithOptions(mixed, seed=%d) failed: %v", seed, err)
		}
		if IsSymmetric(rec.Clues) {
			symCount++
		} else {
			asymCount++
		}
	}
	if symCount == 0 || asymCount == 0 {
		t.Fatalf("expected SymmetryMixed to produce both symmetric and asymmetric Easy puzzles, got sym=%d asym=%d", symCount, asymCount)
	}

	// Invalid symmetry mode returns ErrInvalidInput.
	if _, err := GenerateWithOptions(1, DifficultyEasy, GenerateOptions{Symmetry: SymmetryMode("diagonal")}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for invalid symmetry mode, got %v", err)
	}

	// Gentler Easy options enforce EasyMinClues floor and opening NakedSingle across rotational and asymmetric modes.
	for _, sym := range []SymmetryMode{SymmetryRotational, SymmetryAsymmetric} {
		for _, seed := range []uint64{1, 2, 11} {
			gentle, err := GenerateWithOptions(seed, DifficultyEasy, GenerateOptions{
				Symmetry:     sym,
				EasyMinClues: DefaultEasyMinClues,
			})
			if err != nil {
				t.Fatalf("gentle Easy GenerateWithOptions(sym=%s, seed=%d) failed: %v", sym, seed, err)
			}
			cluesCount := 0
			for i := range len(gentle.Clues) {
				if gentle.Clues[i] >= '1' && gentle.Clues[i] <= '9' {
					cluesCount++
				}
			}
			if cluesCount < DefaultEasyMinClues {
				t.Fatalf("gentle Easy clues = %d, want >= %d", cluesCount, DefaultEasyMinClues)
			}
			board, parseErr := ParseBoardString(gentle.Clues)
			if parseErr != nil {
				t.Fatalf("ParseBoardString failed: %v", parseErr)
			}
			gradeRes, gradeErr := Grade(&board)
			if gradeErr != nil || gradeRes.Difficulty != DifficultyEasy {
				t.Fatalf("gentle Easy Grade = (%v, %v), want Easy", gradeRes.Difficulty, gradeErr)
			}
			if len(gradeRes.Steps) == 0 || gradeRes.Steps[0].Technique != TechniqueNakedSingle {
				t.Fatalf("expected opening NakedSingle for gentle Easy, got steps=%v", gradeRes.Steps)
			}
		}
	}

	for _, badMin := range []int{-1, 10, 27, 46} {
		if _, err := GenerateWithOptions(1, DifficultyEasy, GenerateOptions{EasyMinClues: badMin}); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("expected ErrInvalidInput for EasyMinClues=%d, got %v", badMin, err)
		}
	}
}

func TestIsSymmetric(t *testing.T) {
	if !IsSymmetric(easyPuzzleFixture) {
		// Construct guaranteed symmetric mask if easy fixture isn't 180-symmetric.
		var buf [BoardSize]byte
		for i := range BoardSize {
			buf[i] = '0'
		}
		buf[0] = '5'
		buf[80] = '9'
		if !IsSymmetric(string(buf[:])) {
			t.Fatal("expected pair (0,80) clue mask to report IsSymmetric=true")
		}
	}
	var asym [BoardSize]byte
	for i := range BoardSize {
		asym[i] = '0'
	}
	asym[0] = '5'
	if IsSymmetric(string(asym[:])) {
		t.Fatal("expected unpaired cell 0 clue mask to report IsSymmetric=false")
	}
	if IsSymmetric("short") || IsSymmetric(strings.Repeat("x", BoardSize)) {
		t.Fatal("expected invalid clue strings to report IsSymmetric=false")
	}
}

func FuzzBoardParseAndGrade(f *testing.F) {
	f.Add(easyPuzzleFixture)
	f.Add(hardPuzzleFixture)
	f.Add("800000000003600000070090200050007000000045700000100030001000068008500010090000400")
	f.Add("")
	f.Add("invalid")

	f.Fuzz(func(_ *testing.T, input string) {
		board, err := ParseBoardString(input)
		if err != nil {
			return
		}
		_, _ = board.CountSolutions(2)
		_, _, _ = board.SolveBacktrack()
		_, _, _ = NextStep(board)
		_, _ = Grade(&board)
	})
}

func BenchmarkGenerateEasy(b *testing.B) {
	for i := range b.N {
		if _, err := Generate(uint64(i+1), DifficultyEasy); err != nil {
			b.Fatalf("Generate Easy failed: %v", err)
		}
	}
}

func BenchmarkGenerateMedium(b *testing.B) {
	for i := range b.N {
		if _, err := Generate(uint64(i+1), DifficultyMedium); err != nil {
			b.Fatalf("Generate Medium failed: %v", err)
		}
	}
}

func BenchmarkGenerateHard(b *testing.B) {
	for i := range b.N {
		if _, err := Generate(uint64(i+1), DifficultyHard); err != nil {
			b.Fatalf("Generate Hard failed: %v", err)
		}
	}
}

func BenchmarkGradeHard(b *testing.B) {
	rec, err := Generate(1, DifficultyHard)
	if err != nil {
		b.Fatalf("setup Generate Hard failed: %v", err)
	}
	board, err := ParseBoardString(rec.Clues)
	if err != nil {
		b.Fatalf("ParseBoardString failed: %v", err)
	}

	b.ResetTimer()
	for range b.N {
		res, gradeErr := Grade(&board)
		if gradeErr != nil || res.Difficulty != DifficultyHard {
			b.Fatalf("Grade failed: res=%+v err=%v", res, gradeErr)
		}
	}
}
