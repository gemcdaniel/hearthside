package wordsearch

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/wordsearch/packs"
)

func TestGenerateInvariantsAcrossDifficultiesAndThemes(t *testing.T) {
	difficulties := []Difficulty{DifficultyEasy, DifficultyMedium, DifficultyHard}
	themes := packs.ListThemes()

	for _, diff := range difficulties {
		cfg, err := ConfigForDifficulty(diff)
		if err != nil {
			t.Fatalf("ConfigForDifficulty(%s): %v", diff, err)
		}
		allowedDirs := make(map[Direction]bool, len(cfg.Directions))
		for _, d := range cfg.Directions {
			allowedDirs[d] = true
		}

		for idx, theme := range themes {
			seed := uint64(1000 + idx*37)
			p, genErr := Generate(seed, diff, theme.ID)
			if genErr != nil {
				t.Fatalf("Generate(seed=%d, diff=%s, theme=%s): %v", seed, diff, theme.ID, genErr)
			}
			if p.Rows != cfg.Rows || p.Cols != cfg.Cols {
				t.Fatalf("expected %dx%d grid, got %dx%d", cfg.Rows, cfg.Cols, p.Rows, p.Cols)
			}
			if len(p.Grid) != cfg.Rows {
				t.Fatalf("grid row count %d != %d", len(p.Grid), cfg.Rows)
			}
			for r, row := range p.Grid {
				if len(row) != cfg.Cols {
					t.Fatalf("row %d length %d != %d", r, len(row), cfg.Cols)
				}
				for c := range len(row) {
					if row[c] < 'A' || row[c] > 'Z' {
						t.Fatalf("cell (%d,%d) invalid byte %q", r, c, row[c])
					}
				}
			}

			if len(p.Words) < cfg.MinWords || len(p.Words) > cfg.MaxWords {
				t.Fatalf("word count %d outside [%d, %d]", len(p.Words), cfg.MinWords, cfg.MaxWords)
			}
			if len(p.Placements) != len(p.Words) {
				t.Fatalf("placements %d != words %d", len(p.Placements), len(p.Words))
			}

			// Verify no target word is a substring of another target word.
			for i := range p.Words {
				for j := range p.Words {
					if i != j && strings.Contains(p.Words[i], p.Words[j]) {
						t.Fatalf("word %q contains %q", p.Words[i], p.Words[j])
					}
				}
			}

			// Verify every placement matches the grid and obeys difficulty directions.
			for _, pl := range p.Placements {
				dRow := signInt(pl.End.Row - pl.Start.Row)
				dCol := signInt(pl.End.Col - pl.Start.Col)
				dir := Direction{DRow: dRow, DCol: dCol}
				if !allowedDirs[dir] {
					t.Fatalf("difficulty %s disallowed direction %+v for word %q", diff, dir, pl.Word)
				}
				extracted := extractWord(p, pl.Start, pl.End)
				if extracted != pl.Word {
					t.Fatalf("placement for %q extracted %q", pl.Word, extracted)
				}
			}

			// Verify each target word occurs exactly once in the entire grid (in any of the 8 directions).
			for _, w := range p.Words {
				count := countOccurrencesInGrid(p, w)
				if count != 1 {
					t.Fatalf("word %q appeared %d times in %s/%s grid (expected 1)", w, count, diff, theme.ID)
				}
			}
		}
	}
}

func TestDailyAndPracticeDeterminismAndPublicCopy(t *testing.T) {
	if _, err := DailyPuzzle("2026-13-45", DifficultyEasy); !errors.Is(err, ErrInvalidDate) {
		t.Fatalf("expected ErrInvalidDate, got %v", err)
	}
	if _, err := DailyPuzzle("2026-12-13", Difficulty("extreme")); !errors.Is(err, ErrInvalidDifficulty) {
		t.Fatalf("expected ErrInvalidDifficulty, got %v", err)
	}
	if _, err := Generate(42, DifficultyMedium, "nonexistent"); !errors.Is(err, ErrInvalidTheme) {
		t.Fatalf("expected ErrInvalidTheme, got %v", err)
	}

	d1, err := DailyPuzzle("2026-12-13", DifficultyMedium)
	if err != nil {
		t.Fatalf("DailyPuzzle: %v", err)
	}
	d2, err := DailyPuzzle("2026-12-13", DifficultyMedium)
	if err != nil {
		t.Fatalf("DailyPuzzle repeat: %v", err)
	}
	if d1.ID != d2.ID || d1.Theme != d2.Theme || strings.Join(d1.Grid, "|") != strings.Join(d2.Grid, "|") {
		t.Fatal("DailyPuzzle was not deterministic across repeated calls")
	}

	pub := d1.PublicCopy()
	if len(pub.Placements) != 0 {
		t.Fatalf("expected PublicCopy to strip Placements, got %d", len(pub.Placements))
	}
	if len(d1.Placements) == 0 {
		t.Fatal("expected original DailyPuzzle to retain Placements")
	}

	pr1, err := PracticePuzzle(777, DifficultyEasy, "")
	if err != nil {
		t.Fatalf("PracticePuzzle: %v", err)
	}
	pr2, err := PracticePuzzle(777, DifficultyEasy, "random")
	if err != nil {
		t.Fatalf("PracticePuzzle random: %v", err)
	}
	if pr1.ID != pr2.ID || pr1.Theme != pr2.Theme {
		t.Fatalf("PracticePuzzle empty vs random mismatch: %s vs %s", pr1.ID, pr2.ID)
	}
}

func TestValidateSelectionAndVerifySession(t *testing.T) {
	p, err := Generate(99, DifficultyHard, "space")
	if err != nil {
		t.Fatalf("Generate: %v", err)
	}

	// Complete valid session using a mix of forward and reversed drag selections.
	selections := make([]Selection, len(p.Placements))
	for i, pl := range p.Placements {
		if i%2 == 0 {
			selections[i] = Selection{Start: pl.Start, End: pl.End}
		} else {
			selections[i] = Selection{Start: pl.End, End: pl.Start}
		}
		matched, ok := ValidateSelection(p, selections[i])
		if !ok || matched != pl.Word {
			t.Fatalf("ValidateSelection(%+v) = (%q, %v), want (%q, true)", selections[i], matched, ok, pl.Word)
		}
	}

	res, err := VerifySession(p, selections)
	if err != nil || !res.Valid || len(res.FoundWords) != len(p.Words) {
		t.Fatalf("VerifySession complete failed: res=%+v err=%v", res, err)
	}

	// Incomplete session.
	incRes, incErr := VerifySession(p, selections[:len(selections)-1])
	if !errors.Is(incErr, ErrIncompleteSession) || incRes.Valid || len(incRes.MissingWords) != 1 {
		t.Fatalf("expected ErrIncompleteSession with 1 missing word, got res=%+v err=%v", incRes, incErr)
	}

	// Duplicate word submission.
	dupSelections := append(append([]Selection{}, selections...), selections[0])
	if _, dupErr := VerifySession(p, dupSelections); !errors.Is(dupErr, ErrDuplicateWord) {
		t.Fatalf("expected ErrDuplicateWord, got %v", dupErr)
	}

	// Crooked selection (not straight horizontal/vertical/45-deg).
	if _, ok := ValidateSelection(p, Selection{Start: Coord{Row: 0, Col: 0}, End: Coord{Row: 2, Col: 1}}); ok {
		t.Fatal("expected crooked line selection to fail")
	}
	// Out-of-bounds selection.
	if _, ok := ValidateSelection(p, Selection{Start: Coord{Row: -1, Col: 0}, End: Coord{Row: 0, Col: 3}}); ok {
		t.Fatal("expected out-of-bounds selection to fail")
	}
	// Single-cell selection.
	if _, ok := ValidateSelection(p, Selection{Start: Coord{Row: 0, Col: 0}, End: Coord{Row: 0, Col: 0}}); ok {
		t.Fatal("expected zero-length selection to fail")
	}

	// Tampered session rejection.
	badSelections := append([]Selection{}, selections...)
	badSelections[0] = Selection{Start: Coord{Row: 0, Col: 0}, End: Coord{Row: 1, Col: 2}}
	if _, badErr := VerifySession(p, badSelections); !errors.Is(badErr, ErrInvalidSelection) {
		t.Fatalf("expected ErrInvalidSelection, got %v", badErr)
	}
}

func TestJSONBridgeRoundTrips(t *testing.T) {
	themesRaw := ListThemesJSON("")
	var themesResp struct {
		OK     bool              `json:"ok"`
		Themes []packs.ThemeInfo `json:"themes"`
	}
	if err := json.Unmarshal([]byte(themesRaw), &themesResp); err != nil || !themesResp.OK || len(themesResp.Themes) < 10 {
		t.Fatalf("ListThemesJSON failed: %s (err=%v)", themesRaw, err)
	}

	dailyRaw := DailyPuzzleJSON(`{"date":"2026-12-13","difficulty":"easy"}`)
	var puzzleResp struct {
		OK     bool   `json:"ok"`
		Puzzle Puzzle `json:"puzzle"`
	}
	if err := json.Unmarshal([]byte(dailyRaw), &puzzleResp); err != nil || !puzzleResp.OK {
		t.Fatalf("DailyPuzzleJSON failed: %s (err=%v)", dailyRaw, err)
	}

	pl := puzzleResp.Puzzle.Placements[0]
	selReq, _ := json.Marshal(validateSelectionRequest{
		Puzzle:    puzzleResp.Puzzle,
		Selection: Selection{Start: pl.Start, End: pl.End},
	})
	selRaw := ValidateSelectionJSON(string(selReq))
	var selResp validateSelectionResponse
	if err := json.Unmarshal([]byte(selRaw), &selResp); err != nil || !selResp.OK || !selResp.Valid || selResp.Word != pl.Word {
		t.Fatalf("ValidateSelectionJSON failed: %s (err=%v)", selRaw, err)
	}

	allSel := make([]Selection, len(puzzleResp.Puzzle.Placements))
	for i, item := range puzzleResp.Puzzle.Placements {
		allSel[i] = Selection{Start: item.Start, End: item.End}
	}
	verReq, _ := json.Marshal(verifySessionRequest{
		Puzzle:     puzzleResp.Puzzle,
		Selections: allSel,
	})
	verRaw := VerifySessionJSON(string(verReq))
	var verResp verifySessionResponse
	if err := json.Unmarshal([]byte(verRaw), &verResp); err != nil || !verResp.OK || !verResp.Result.Valid {
		t.Fatalf("VerifySessionJSON failed: %s (err=%v)", verRaw, err)
	}
}

func extractWord(p Puzzle, start, end Coord) string {
	dRow := signInt(end.Row - start.Row)
	dCol := signInt(end.Col - start.Col)
	steps := max(absInt(end.Row-start.Row), absInt(end.Col-start.Col))
	buf := make([]byte, steps+1)
	for i := range steps + 1 {
		buf[i] = p.Grid[start.Row+i*dRow][start.Col+i*dCol]
	}
	return string(buf)
}

func countOccurrencesInGrid(p Puzzle, word string) int {
	count := 0
	wLen := len(word)
	for r := range p.Rows {
		for c := range p.Cols {
			for _, dir := range hardDirections {
				endR := r + (wLen-1)*dir.DRow
				endC := c + (wLen-1)*dir.DCol
				if endR < 0 || endR >= p.Rows || endC < 0 || endC >= p.Cols {
					continue
				}
				match := true
				for i := range wLen {
					if p.Grid[r+i*dir.DRow][c+i*dir.DCol] != word[i] {
						match = false
						break
					}
				}
				if match {
					count++
				}
			}
		}
	}
	return count
}

func TestGenerateBalancedDirections(t *testing.T) {
	themes := []string{"animals", "space", "music", "ocean", "general"}

	for idx, theme := range themes {
		seed := uint64(5000 + idx*97)

		// Easy (2 dirs): both L->R and T->B present with balanced spread.
		easy, err := Generate(seed, DifficultyEasy, theme)
		if err != nil {
			t.Fatalf("Generate easy (%s): %v", theme, err)
		}
		easyCounts := countPlacementDirections(easy)
		if easyCounts[Direction{DRow: 0, DCol: 1}] == 0 || easyCounts[Direction{DRow: 1, DCol: 0}] == 0 {
			t.Fatalf("easy (%s) missing horizontal or vertical direction: %+v", theme, easyCounts)
		}
		diffSpread := easyCounts[Direction{DRow: 0, DCol: 1}] - easyCounts[Direction{DRow: 1, DCol: 0}]
		if diffSpread < -3 || diffSpread > 3 {
			t.Fatalf("easy (%s) unbalanced direction spread %d: %+v", theme, diffSpread, easyCounts)
		}

		// Medium (4 dirs): all 4 forward directions used, including >= 2 diagonals.
		med, err := Generate(seed, DifficultyMedium, theme)
		if err != nil {
			t.Fatalf("Generate medium (%s): %v", theme, err)
		}
		medCounts := countPlacementDirections(med)
		for _, dir := range mediumDirections {
			if medCounts[dir] == 0 {
				t.Fatalf("medium (%s) missing direction %+v: %+v", theme, dir, medCounts)
			}
		}
		diagCount := medCounts[Direction{DRow: 1, DCol: 1}] + medCounts[Direction{DRow: -1, DCol: 1}]
		if diagCount < 2 {
			t.Fatalf("medium (%s) expected >= 2 diagonal words, got %d: %+v", theme, diagCount, medCounts)
		}

		// Hard (8 dirs): all 8 directions used (including backwards, upwards, and reverse diagonals).
		hard, err := Generate(seed, DifficultyHard, theme)
		if err != nil {
			t.Fatalf("Generate hard (%s): %v", theme, err)
		}
		hardCounts := countPlacementDirections(hard)
		for _, dir := range hardDirections {
			if hardCounts[dir] == 0 {
				t.Fatalf("hard (%s) missing direction %+v: %+v", theme, dir, hardCounts)
			}
		}
	}
}

func countPlacementDirections(p Puzzle) map[Direction]int {
	counts := make(map[Direction]int)
	for _, pl := range p.Placements {
		dir := Direction{
			DRow: signInt(pl.End.Row - pl.Start.Row),
			DCol: signInt(pl.End.Col - pl.Start.Col),
		}
		counts[dir]++
	}
	return counts
}
