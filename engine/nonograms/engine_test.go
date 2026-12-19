package nonograms

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/nonograms/packs"
)

func TestCuratedPacksAreAllUniquelyLineSolvable(t *testing.T) {
	sizes := []int{5, 10, 15}
	for _, size := range sizes {
		entries := packs.EntriesForSize(size)
		if len(entries) < 15 {
			t.Fatalf("size %d curated pack has %d entries, want >= 15", size, len(entries))
		}
		seenIDs := make(map[string]struct{}, len(entries))
		for _, pic := range entries {
			if _, dup := seenIDs[pic.ID]; dup {
				t.Errorf("duplicate curated picture ID %q", pic.ID)
			}
			seenIDs[pic.ID] = struct{}{}

			grid, err := packs.ParseGrid(pic)
			if err != nil {
				t.Errorf("ParseGrid(%s) failed: %v", pic.ID, err)
				continue
			}
			if countFilled(grid) == 0 {
				t.Errorf("curated picture %s is completely empty", pic.ID)
				continue
			}

			rowClues, colClues := ComputeClues(grid, size)
			if !VerifySolution(rowClues, colClues, grid) {
				t.Errorf("VerifySolution(%s) returned false on canonical grid", pic.ID)
				continue
			}

			sol, unique := SolveLineLogic(rowClues, colClues)
			if !unique {
				t.Errorf("curated picture %s (%s, %dx%d) is NOT uniquely line-solvable", pic.ID, pic.Title, size, size)
				continue
			}
			for i := range grid {
				if sol[i] != grid[i] {
					t.Errorf("SolveLineLogic(%s) solution diverged from canonical grid at index %d", pic.ID, i)
					break
				}
			}
		}
	}
}

func TestComputeCluesAndVerifySolutionEdgeCases(t *testing.T) {
	// Empty 3x3 grid -> all clues [0].
	empty := make([]bool, 9)
	rc, cc := ComputeClues(empty, 3)
	for i := range 3 {
		if len(rc[i]) != 1 || rc[i][0] != 0 || len(cc[i]) != 1 || cc[i][0] != 0 {
			t.Fatalf("expected [0] for empty row/col %d, got row=%v col=%v", i, rc[i], cc[i])
		}
	}
	if !VerifySolution(rc, cc, empty) {
		t.Fatalf("expected empty grid to satisfy [0] clues")
	}

	// Full 3x3 grid -> all clues [3].
	full := []bool{true, true, true, true, true, true, true, true, true}
	rcFull, ccFull := ComputeClues(full, 3)
	for i := range 3 {
		if len(rcFull[i]) != 1 || rcFull[i][0] != 3 || len(ccFull[i]) != 1 || ccFull[i][0] != 3 {
			t.Fatalf("expected [3] for full row/col %d, got row=%v col=%v", i, rcFull[i], ccFull[i])
		}
	}
	if !VerifySolution(rcFull, ccFull, full) {
		t.Fatalf("expected full grid to satisfy [3] clues")
	}

	// Tampered single cell must be rejected.
	tampered := append([]bool(nil), full...)
	tampered[4] = false
	if VerifySolution(rcFull, ccFull, tampered) {
		t.Fatalf("expected tampered grid to fail VerifySolution")
	}

	// Wrong dimensions must be rejected.
	if VerifySolution(rcFull, ccFull, full[:8]) {
		t.Fatalf("expected short grid to fail VerifySolution")
	}
}

func TestEvaluateLineClues(t *testing.T) {
	tests := []struct {
		name  string
		line  []CellState
		clues []int
		want  []bool
	}{
		{
			name:  "empty clue unsatisfied when unknowns remain",
			line:  []CellState{CellEmpty, CellUnknown, CellEmpty},
			clues: []int{0},
			want:  []bool{false},
		},
		{
			name:  "empty clue satisfied when all marked empty",
			line:  []CellState{CellEmpty, CellEmpty, CellEmpty},
			clues: []int{0},
			want:  []bool{true},
		},
		{
			name:  "whole line matches clues without explicit X",
			line:  []CellState{CellFilled, CellUnknown, CellFilled, CellFilled, CellUnknown},
			clues: []int{1, 2},
			want:  []bool{true, true},
		},
		{
			name:  "left anchored first clue satisfied while unknown remains",
			line:  []CellState{CellEmpty, CellFilled, CellFilled, CellEmpty, CellUnknown, CellUnknown},
			clues: []int{2, 1},
			want:  []bool{true, false},
		},
		{
			name:  "right anchored last clue satisfied while unknown remains",
			line:  []CellState{CellUnknown, CellUnknown, CellEmpty, CellFilled, CellEmpty},
			clues: []int{2, 1},
			want:  []bool{false, true},
		},
		{
			name:  "duplicate clues only dim confirmed side",
			line:  []CellState{CellFilled, CellEmpty, CellUnknown, CellUnknown, CellEmpty},
			clues: []int{1, 1},
			want:  []bool{true, false},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := EvaluateLineClues(tc.line, tc.clues)
			if len(got) != len(tc.want) {
				t.Fatalf("len(got)=%d want=%d", len(got), len(tc.want))
			}
			for i := range tc.want {
				if got[i] != tc.want[i] {
					t.Fatalf("EvaluateLineClues(%v, %v) = %v, want %v", tc.line, tc.clues, got, tc.want)
				}
			}
		})
	}
}

func TestGenerateProceduralUniqueLineSolvable(t *testing.T) {
	diffs := []Difficulty{DifficultyEasy, DifficultyMedium, DifficultyHard}
	for _, diff := range diffs {
		cfg, err := ConfigForDifficulty(diff)
		if err != nil {
			t.Fatalf("ConfigForDifficulty(%s): %v", diff, err)
		}
		for s := uint64(1); s <= 15; s++ {
			seed := 1000*uint64(cfg.Size) + s*7919
			p, err := GenerateProcedural(seed, diff)
			if err != nil {
				t.Fatalf("GenerateProcedural(%d, %s) failed: %v", seed, diff, err)
			}
			if p.Size != cfg.Size || len(p.Solution) != cfg.Size*cfg.Size {
				t.Fatalf("unexpected dimensions for %s: size=%d len=%d", diff, p.Size, len(p.Solution))
			}
			if hasBlankLine(p.RowClues, p.ColClues) {
				t.Fatalf("procedural puzzle %s seed=%d has blank line", diff, seed)
			}
			density := float64(p.TotalFilled) / float64(cfg.Size*cfg.Size)
			if density < cfg.MinDensity || density > cfg.MaxDensity {
				t.Fatalf("procedural puzzle %s seed=%d density=%.3f outside [%.2f, %.2f]", diff, seed, density, cfg.MinDensity, cfg.MaxDensity)
			}
			if _, unique := SolveLineLogic(p.RowClues, p.ColClues); !unique {
				t.Fatalf("procedural puzzle %s seed=%d is not uniquely line-solvable", diff, seed)
			}
			if !VerifySolution(p.RowClues, p.ColClues, p.Solution) {
				t.Fatalf("procedural puzzle %s seed=%d failed VerifySolution", diff, seed)
			}
		}

		// Determinism check.
		p1, err := GenerateProcedural(424242, diff)
		if err != nil {
			t.Fatalf("determinism p1(%s): %v", diff, err)
		}
		p2, err := GenerateProcedural(424242, diff)
		if err != nil {
			t.Fatalf("determinism p2(%s): %v", diff, err)
		}
		if p1.ID != p2.ID || p1.TotalFilled != p2.TotalFilled {
			t.Fatalf("GenerateProcedural not deterministic for %s", diff)
		}
	}
}

func TestDailyPuzzleAndJSONBridge(t *testing.T) {
	if _, err := DailyPuzzle("2026-13-45", DifficultyEasy); !errors.Is(err, ErrInvalidDate) {
		t.Fatalf("expected ErrInvalidDate, got %v", err)
	}

	d1, err := DailyPuzzle("2026-12-19", DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle d1: %v", err)
	}
	d2, err := DailyPuzzle("2026-12-19", DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle d2: %v", err)
	}
	if d1.ID != d2.ID || d1.TotalFilled != d2.TotalFilled {
		t.Fatalf("DailyPuzzle not deterministic")
	}

	pub := d1.PublicCopy()
	if pub.Solution != nil {
		t.Fatalf("PublicCopy must strip Solution")
	}

	// JSON bridge round-trip.
	raw := DailyPuzzleJSON(`{"date":"2026-12-19","difficulty":"easy"}`)
	var dailyResp struct {
		OK     bool   `json:"ok"`
		Puzzle Puzzle `json:"puzzle"`
	}
	if err := json.Unmarshal([]byte(raw), &dailyResp); err != nil || !dailyResp.OK {
		t.Fatalf("DailyPuzzleJSON failed: %s (err=%v)", raw, err)
	}

	pracRaw := PracticePuzzleJSON(`{"seed":77,"difficulty":"medium"}`)
	var pracResp struct {
		OK     bool   `json:"ok"`
		Puzzle Puzzle `json:"puzzle"`
	}
	if err := json.Unmarshal([]byte(pracRaw), &pracResp); err != nil || !pracResp.OK {
		t.Fatalf("PracticePuzzleJSON failed: %s (err=%v)", pracRaw, err)
	}

	verifyReq, _ := json.Marshal(map[string]any{
		"rowClues": dailyResp.Puzzle.RowClues,
		"colClues": dailyResp.Puzzle.ColClues,
		"grid":     dailyResp.Puzzle.Solution,
	})
	verifyRaw := VerifySolutionJSON(string(verifyReq))
	var verifyResp struct {
		OK    bool `json:"ok"`
		Valid bool `json:"valid"`
	}
	if err := json.Unmarshal([]byte(verifyRaw), &verifyResp); err != nil || !verifyResp.OK || !verifyResp.Valid {
		t.Fatalf("VerifySolutionJSON failed: %s (err=%v)", verifyRaw, err)
	}

	evalRaw := EvaluateLineCluesJSON(`{"line":[2,2,2],"clues":[0]}`)
	var evalResp struct {
		OK        bool   `json:"ok"`
		Satisfied []bool `json:"satisfied"`
	}
	if err := json.Unmarshal([]byte(evalRaw), &evalResp); err != nil || !evalResp.OK || len(evalResp.Satisfied) != 1 || !evalResp.Satisfied[0] {
		t.Fatalf("EvaluateLineCluesJSON failed: %s (err=%v)", evalRaw, err)
	}
}
