package crowns

import (
	"encoding/json"
	"testing"
)

func crownsFromSolution(size int, sol []int) []bool {
	crowns := make([]bool, size*size)
	for r, c := range sol {
		crowns[r*size+c] = true
	}
	return crowns
}

func TestGenerateInvariantsAllDifficulties(t *testing.T) {
	cases := []struct {
		diff Difficulty
		size int
	}{
		{DifficultyEasy, 6},
		{DifficultyMedium, 8},
		{DifficultyHard, 10},
	}

	for _, tc := range cases {
		t.Run(string(tc.diff), func(t *testing.T) {
			for seed := uint64(1); seed <= 5; seed++ {
				p, err := Generate(seed*97+13, tc.diff)
				if err != nil {
					t.Fatalf("Generate(seed=%d, %s) failed: %v", seed, tc.diff, err)
				}
				if p.Size != tc.size {
					t.Fatalf("expected size %d, got %d", tc.size, p.Size)
				}
				if len(p.Regions) != tc.size*tc.size {
					t.Fatalf("expected %d region cells, got %d", tc.size*tc.size, len(p.Regions))
				}
				if len(p.Solution) != tc.size {
					t.Fatalf("expected %d solution rows, got %d", tc.size, len(p.Solution))
				}
				for rid := 0; rid < tc.size; rid++ {
					if !IsRegionContiguous(tc.size, p.Regions, rid) {
						t.Fatalf("region %d is not 4-connected on seed=%d diff=%s", rid, seed, tc.diff)
					}
				}
				if got := CountSolutions(tc.size, p.Regions, 2); got != 1 {
					t.Fatalf("expected unique solution (1), got %d on seed=%d diff=%s", got, seed, tc.diff)
				}
				solCrowns := crownsFromSolution(tc.size, p.Solution)
				if !VerifySolution(tc.size, p.Regions, solCrowns) {
					t.Fatalf("recorded solution failed VerifySolution on seed=%d diff=%s", seed, tc.diff)
				}
				if conflicts := FindConflicts(tc.size, p.Regions, solCrowns); len(conflicts) != 0 {
					t.Fatalf("expected 0 conflicts on solution, got %v", conflicts)
				}
				pub := p.PublicCopy()
				if pub.Solution != nil {
					t.Fatalf("PublicCopy leaked Solution")
				}
			}
		})
	}
}

func TestDailyPuzzleDeterministicParity(t *testing.T) {
	for _, diff := range []Difficulty{DifficultyEasy, DifficultyMedium, DifficultyHard} {
		a, err := DailyPuzzle("2026-12-19", diff)
		if err != nil {
			t.Fatalf("DailyPuzzle(%s) failed: %v", diff, err)
		}
		b, err := DailyPuzzle("2026-12-19", diff)
		if err != nil {
			t.Fatalf("DailyPuzzle(%s) repeat failed: %v", diff, err)
		}
		if a.ID != b.ID || a.Seed != b.Seed {
			t.Fatalf("daily puzzle not deterministic: %+v vs %+v", a, b)
		}
		for i := range a.Regions {
			if a.Regions[i] != b.Regions[i] {
				t.Fatalf("daily regions diverged at %d", i)
			}
		}
	}
	if _, err := DailyPuzzle("2026-13-99", DifficultyEasy); err == nil {
		t.Fatalf("expected error on invalid date")
	}
}

func TestFindConflictsAndVerifySolutionEdgeCases(t *testing.T) {
	size := 4
	regions := []int{
		0, 0, 1, 1,
		0, 0, 1, 1,
		2, 2, 3, 3,
		2, 2, 3, 3,
	}

	// Row duplicate: (0,0) and (0,2)
	rowDup := make([]bool, 16)
	rowDup[0], rowDup[2] = true, true
	if c := FindConflicts(size, regions, rowDup); len(c) != 2 || c[0] != 0 || c[1] != 2 {
		t.Fatalf("expected row duplicate conflict [0 2], got %v", c)
	}

	// Column duplicate: (0,0) and (3,0)
	colDup := make([]bool, 16)
	colDup[0], colDup[12] = true, true
	if c := FindConflicts(size, regions, colDup); len(c) != 2 || c[0] != 0 || c[1] != 12 {
		t.Fatalf("expected col duplicate conflict [0 12], got %v", c)
	}

	// Region duplicate: (0,0) and (1,1) (also diagonal)
	regDup := make([]bool, 16)
	regDup[0], regDup[5] = true, true
	if c := FindConflicts(size, regions, regDup); len(c) != 2 || c[0] != 0 || c[1] != 5 {
		t.Fatalf("expected region/diag conflict [0 5], got %v", c)
	}

	// Diagonal touching across different regions: (1,1) and (2,2)
	diagTouch := make([]bool, 16)
	diagTouch[5], diagTouch[10] = true, true
	if c := FindConflicts(size, regions, diagTouch); len(c) != 2 || c[0] != 5 || c[1] != 10 {
		t.Fatalf("expected diagonal touching conflict [5 10], got %v", c)
	}

	// Wrong crown count fails VerifySolution.
	if VerifySolution(size, regions, diagTouch) {
		t.Fatalf("expected VerifySolution to reject wrong crown count")
	}

	// Malformed inputs fail cleanly.
	if VerifySolution(0, nil, nil) {
		t.Fatalf("expected VerifySolution to reject empty board")
	}
	if VerifySolution(size, regions[:10], make([]bool, 16)) {
		t.Fatalf("expected VerifySolution to reject mismatched regions length")
	}
}

func TestJSONBridgeRoundTrip(t *testing.T) {
	dailyRaw := DailyPuzzleJSON(`{"date":"2026-12-19","difficulty":"easy"}`)
	var dailyResp struct {
		OK     bool   `json:"ok"`
		Puzzle Puzzle `json:"puzzle"`
	}
	if err := json.Unmarshal([]byte(dailyRaw), &dailyResp); err != nil || !dailyResp.OK {
		t.Fatalf("DailyPuzzleJSON failed: raw=%s err=%v", dailyRaw, err)
	}
	crowns := crownsFromSolution(dailyResp.Puzzle.Size, dailyResp.Puzzle.Solution)
	reqBytes, _ := json.Marshal(map[string]any{
		"size":    dailyResp.Puzzle.Size,
		"regions": dailyResp.Puzzle.Regions,
		"crowns":  crowns,
	})
	verifyRaw := VerifySolutionJSON(string(reqBytes))
	var verifyResp struct {
		OK    bool `json:"ok"`
		Valid bool `json:"valid"`
	}
	if err := json.Unmarshal([]byte(verifyRaw), &verifyResp); err != nil || !verifyResp.OK || !verifyResp.Valid {
		t.Fatalf("VerifySolutionJSON failed: raw=%s err=%v", verifyRaw, err)
	}
	conflictsRaw := FindConflictsJSON(string(reqBytes))
	var conflictsResp struct {
		OK        bool  `json:"ok"`
		Conflicts []int `json:"conflicts"`
	}
	if err := json.Unmarshal([]byte(conflictsRaw), &conflictsResp); err != nil || !conflictsResp.OK || len(conflictsResp.Conflicts) != 0 {
		t.Fatalf("FindConflictsJSON failed: raw=%s err=%v", conflictsRaw, err)
	}
}

func BenchmarkGenerateEasy(b *testing.B) {
	for i := 0; i < b.N; i++ {
		if _, err := Generate(uint64(i+1), DifficultyEasy); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkGenerateMedium(b *testing.B) {
	for i := 0; i < b.N; i++ {
		if _, err := Generate(uint64(i+1), DifficultyMedium); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkGenerateHard(b *testing.B) {
	for i := 0; i < b.N; i++ {
		if _, err := Generate(uint64(i+1), DifficultyHard); err != nil {
			b.Fatal(err)
		}
	}
}
