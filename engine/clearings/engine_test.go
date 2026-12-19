package clearings

import (
	"encoding/json"
	"errors"
	"testing"
)

func TestConfigAndParseDifficulty(t *testing.T) {
	cases := []struct {
		raw       string
		wantDiff  Difficulty
		rows      int
		cols      int
		mineCount int
		totalSafe int
	}{
		{"easy", DifficultyEasy, 8, 8, 10, 54},
		{" MEDIUM ", DifficultyMedium, 12, 12, 24, 120},
		{"Hard", DifficultyHard, 16, 16, 48, 208},
	}

	for _, tc := range cases {
		got, err := ParseDifficulty(tc.raw)
		if err != nil {
			t.Fatalf("ParseDifficulty(%q) error: %v", tc.raw, err)
		}
		if got != tc.wantDiff {
			t.Fatalf("ParseDifficulty(%q) = %q, want %q", tc.raw, got, tc.wantDiff)
		}
		cfg, err := ConfigForDifficulty(got)
		if err != nil {
			t.Fatalf("ConfigForDifficulty(%q) error: %v", got, err)
		}
		if cfg.Rows != tc.rows || cfg.Cols != tc.cols || cfg.MineCount != tc.mineCount || cfg.TotalSafe != tc.totalSafe {
			t.Fatalf("unexpected config for %q: %+v", got, cfg)
		}
	}

	if _, err := ParseDifficulty("impossible"); !errors.Is(err, ErrInvalidDifficulty) {
		t.Fatalf("expected ErrInvalidDifficulty, got %v", err)
	}
}

func TestGenerateInvariantsAcrossDifficulties(t *testing.T) {
	diffs := []Difficulty{DifficultyEasy, DifficultyMedium, DifficultyHard}
	for _, diff := range diffs {
		cfg, err := ConfigForDifficulty(diff)
		if err != nil {
			t.Fatalf("ConfigForDifficulty(%q): %v", diff, err)
		}
		for seed := uint64(1); seed <= 12; seed++ {
			p, err := Generate(seed*137+9, diff)
			if err != nil {
				t.Fatalf("Generate(seed=%d, diff=%s) failed: %v", seed, diff, err)
			}
			if p.Rows != cfg.Rows || p.Cols != cfg.Cols || p.MineCount != cfg.MineCount || p.TotalSafe != cfg.TotalSafe {
				t.Fatalf("unexpected dimensions for %s seed %d: %+v", diff, seed, p)
			}
			if len(p.Mines) != cfg.Rows*cfg.Cols {
				t.Fatalf("expected %d mine flags, got %d", cfg.Rows*cfg.Cols, len(p.Mines))
			}

			actualMines := 0
			for _, m := range p.Mines {
				if m {
					actualMines++
				}
			}
			if actualMines != cfg.MineCount {
				t.Fatalf("expected %d mines, got %d", cfg.MineCount, actualMines)
			}

			// Verify 3x3 opening clearing is mine-free and start cell count is 0.
			for dr := -1; dr <= 1; dr++ {
				for dc := -1; dc <= 1; dc++ {
					nr := p.StartRow + dr
					nc := p.StartCol + dc
					if nr < 0 || nr >= p.Rows || nc < 0 || nc >= p.Cols {
						t.Fatalf("start cell (%d,%d) is not interior on %dx%d", p.StartRow, p.StartCol, p.Rows, p.Cols)
					}
					if p.Mines[nr*p.Cols+nc] {
						t.Fatalf("mine found inside 3x3 opening at (%d,%d) for start (%d,%d)", nr, nc, p.StartRow, p.StartCol)
					}
				}
			}

			counts := AdjacentCounts(p.Rows, p.Cols, p.Mines)
			if counts[p.StartRow*p.Cols+p.StartCol] != 0 {
				t.Fatalf("expected start cell count 0, got %d", counts[p.StartRow*p.Cols+p.StartCol])
			}

			if !IsSolvableNoGuess(p.Rows, p.Cols, p.Mines, p.StartRow, p.StartCol) {
				t.Fatalf("generated board %s seed=%d failed IsSolvableNoGuess", diff, seed)
			}

			pub := p.PublicCopy()
			if len(pub.Mines) != 0 {
				t.Fatalf("PublicCopy leaked Mines slice")
			}
		}
	}
}

func TestIsSolvableNoGuess_CoupledSubset(t *testing.T) {
	// Construct a 4x5 board whose opening reveals a 1-2-1 horizontal wall pattern:
	//   row 0: . . . . .   (start at 0,2 -> opens rows 0..1 safely)
	//   row 1: . . . . .
	//   row 2: . M . M .   -> row 1 clues around middle are 1 2 1 (requires coupled overlap)
	//   row 3: . . . . .
	rows, cols := 4, 5
	mines := make([]bool, rows*cols)
	mines[2*cols+1] = true
	mines[2*cols+3] = true

	if !IsSolvableNoGuess(rows, cols, mines, 0, 2) {
		t.Fatalf("expected coupled 1-2-1 wall board to be solvable without guessing")
	}
}

func TestIsSolvableNoGuess_GlobalMineCountEndgame(t *testing.T) {
	// 2x4 board: mines at (0,3) and (1,3) would be solvable by single-cell,
	// so place mines cleanly where opening reveals row 0..1 cols 0..1, with 1 mine
	// isolated in corner (0,3) and clues forcing remMines == 0 or remMines == unmarked.
	rows, cols := 3, 4
	mines := make([]bool, rows*cols)
	// Safe opening at (0,0) -> (0,0),(0,1),(1,0),(1,1) safe.
	// Place mines at (0,3) and (2,2).
	// Wait: let's make a board that strictly uses the global remaining mine-count rule:
	// 1x5: start at (0,0), mine at (0,2) and (0,4).
	// Row 0: [0][1][M][2][M] -> single-cell solves (0,2), then (0,3) is behind mine (0,2).
	// So opening reveals (0,0) and (0,1)=1 -> flags (0,2). Cells (0,3) and (0,4) remain unknown,
	// remMines=1, unmarked=2 -> still 50/50 -> MUST return false!
	rows5, cols5 := 1, 5
	guess5 := []bool{false, false, true, false, true}
	if IsSolvableNoGuess(rows5, cols5, guess5, 0, 0) {
		t.Fatalf("expected disconnected 50/50 1x5 board to be rejected")
	}

	// Same 1x5, except NO mine at (0,4): remMines=0 after flagging (0,2) -> global endgame solves!
	global5 := []bool{false, false, true, false, false}
	if !IsSolvableNoGuess(rows5, cols5, global5, 0, 0) {
		t.Fatalf("expected global remMines==0 endgame 1x5 board to be solvable")
	}
	_ = mines
	_ = rows
	_ = cols
}

func TestIsSolvableNoGuess_Rejects5050Board(t *testing.T) {
	// Classic 2x4 50/50 corner:
	//   [0][0][1][M]
	//   [0][0][1][.]
	// No information distinguishes (0,3) from (1,3).
	rows, cols := 2, 4
	mines := []bool{
		false, false, false, true,
		false, false, false, false,
	}
	if IsSolvableNoGuess(rows, cols, mines, 0, 0) {
		t.Fatalf("expected 50/50 board to be rejected by IsSolvableNoGuess")
	}
}

func TestFloodRevealChordRevealAndVerifySession(t *testing.T) {
	// 4x4 board with single mine at (3,3)
	mines := make([]bool, 16)
	mines[15] = true
	p := Puzzle{
		ID:        "test-4x4",
		Rows:      4,
		Cols:      4,
		MineCount: 1,
		TotalSafe: 15,
		Mines:     mines,
	}
	revealed := make([]bool, 16)
	flagged := make([]bool, 16)

	// Opening flood at (0,0) reveals all 15 safe cells -> instant win!
	res, err := FloodReveal(p, revealed, flagged, 0, 0)
	if err != nil {
		t.Fatalf("FloodReveal error: %v", err)
	}
	if res.HitMine || !res.Won || len(res.NewlyRevealed) != 15 {
		t.Fatalf("unexpected flood result: %+v", res)
	}
	// Verify input slice was not mutated.
	if revealed[0] {
		t.Fatalf("FloodReveal mutated caller revealed slice")
	}

	// Reveal mine directly.
	mineRes, err := FloodReveal(p, revealed, flagged, 3, 3)
	if err != nil || !mineRes.HitMine || mineRes.MineIndex != 15 || mineRes.Won {
		t.Fatalf("expected mine hit at 15, got %+v err=%v", mineRes, err)
	}

	// ChordReveal: reveal (2,2) which has count=1 touching (3,3).
	revealed[10] = true
	// Before flagging: chord is a no-op.
	noChord, err := ChordReveal(p, revealed, flagged, 2, 2)
	if err != nil || len(noChord.NewlyRevealed) != 0 || noChord.HitMine {
		t.Fatalf("expected no-op chord before flagging, got %+v err=%v", noChord, err)
	}
	// Misplaced flag at (2,3) causes chord to hit mine at (3,3).
	flagged[11] = true
	badChord, err := ChordReveal(p, revealed, flagged, 2, 2)
	if err != nil || !badChord.HitMine || badChord.MineIndex != 15 {
		t.Fatalf("expected mine hit on wrong-flag chord, got %+v err=%v", badChord, err)
	}
	// Correct flag at (3,3) safely reveals remaining neighbors and wins via flood.
	flagged[11] = false
	flagged[15] = true
	goodChord, err := ChordReveal(p, revealed, flagged, 2, 2)
	if err != nil || goodChord.HitMine || !goodChord.Won {
		t.Fatalf("expected winning chord with correct flag, got %+v err=%v", goodChord, err)
	}

	// VerifySession checks exact safe mask.
	complete := make([]bool, 16)
	for i := range 15 {
		complete[i] = true
	}
	if !VerifySession(p, complete) {
		t.Fatalf("expected valid complete session")
	}
	complete[0] = false
	if VerifySession(p, complete) {
		t.Fatalf("expected incomplete session rejection")
	}
	complete[0] = true
	complete[15] = true
	if VerifySession(p, complete) {
		t.Fatalf("expected mined-cell reveal rejection")
	}
}

func TestDailyPuzzleParityAndJSONBridge(t *testing.T) {
	p1, err := DailyPuzzle("2026-12-19", DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle failed: %v", err)
	}
	p2, err := DailyPuzzle("2026-12-19", DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle repeat failed: %v", err)
	}
	if p1.ID != p2.ID || p1.StartRow != p2.StartRow || p1.StartCol != p2.StartCol || len(p1.Mines) != len(p2.Mines) {
		t.Fatalf("DailyPuzzle parity mismatch")
	}
	for i := range p1.Mines {
		if p1.Mines[i] != p2.Mines[i] {
			t.Fatalf("DailyPuzzle mine mismatch at %d", i)
		}
	}

	if _, err := DailyPuzzle("2026-02-30", DifficultyEasy); !errors.Is(err, ErrInvalidDate) {
		t.Fatalf("expected ErrInvalidDate, got %v", err)
	}

	raw := DailyPuzzleJSON(`{"date":"2026-12-19","difficulty":"easy"}`)
	var parsed struct {
		OK     bool   `json:"ok"`
		Puzzle Puzzle `json:"puzzle"`
	}
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil || !parsed.OK {
		t.Fatalf("DailyPuzzleJSON failed: %s (err=%v)", raw, err)
	}

	// VerifySessionJSON round-trip with complete safe grid.
	rev := make([]bool, len(parsed.Puzzle.Mines))
	for i, m := range parsed.Puzzle.Mines {
		rev[i] = !m
	}
	verifyReq, _ := json.Marshal(map[string]any{
		"puzzle":   parsed.Puzzle,
		"revealed": rev,
	})
	verifyRaw := VerifySessionJSON(string(verifyReq))
	var verifyParsed struct {
		OK    bool `json:"ok"`
		Valid bool `json:"valid"`
	}
	if err := json.Unmarshal([]byte(verifyRaw), &verifyParsed); err != nil || !verifyParsed.OK || !verifyParsed.Valid {
		t.Fatalf("VerifySessionJSON failed: %s (err=%v)", verifyRaw, err)
	}

	// FloodRevealJSON smoke check.
	emptyRev := make([]bool, len(parsed.Puzzle.Mines))
	emptyFlag := make([]bool, len(parsed.Puzzle.Mines))
	floodReq, _ := json.Marshal(map[string]any{
		"puzzle":   parsed.Puzzle,
		"revealed": emptyRev,
		"flagged":  emptyFlag,
		"row":      parsed.Puzzle.StartRow,
		"col":      parsed.Puzzle.StartCol,
	})
	floodRaw := FloodRevealJSON(string(floodReq))
	var floodParsed struct {
		OK     bool         `json:"ok"`
		Result RevealResult `json:"result"`
	}
	if err := json.Unmarshal([]byte(floodRaw), &floodParsed); err != nil || !floodParsed.OK || floodParsed.Result.HitMine || len(floodParsed.Result.NewlyRevealed) < 9 {
		t.Fatalf("FloodRevealJSON failed: %s (err=%v)", floodRaw, err)
	}
}

func BenchmarkGenerateEasy(b *testing.B) {
	for i := range b.N {
		if _, err := Generate(uint64(i+1), DifficultyEasy); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkGenerateMedium(b *testing.B) {
	for i := range b.N {
		if _, err := Generate(uint64(i+1), DifficultyMedium); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkGenerateHard(b *testing.B) {
	for i := range b.N {
		if _, err := Generate(uint64(i+1), DifficultyHard); err != nil {
			b.Fatal(err)
		}
	}
}
