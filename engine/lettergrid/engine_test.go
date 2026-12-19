package lettergrid

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/lettergrid/dict"
)

func TestGenerateInvariantsAndDensity(t *testing.T) {
	difficulties := []struct {
		diff         Difficulty
		wantSize     int
		wantMinLen   int
		wantDuration int
		wantMinWords int
		sampleSeeds  int
	}{
		{DifficultyEasy, 4, 3, 120, 25, 12},
		{DifficultyHard, 5, 4, 180, 35, 12},
	}

	for _, tc := range difficulties {
		sawQU := false
		for i := range tc.sampleSeeds {
			seed := uint64(2000 + i*131)
			p, err := Generate(seed, tc.diff)
			if err != nil {
				t.Fatalf("Generate(seed=%d, diff=%s): %v", seed, tc.diff, err)
			}
			if p.Size != tc.wantSize {
				t.Fatalf("Size=%d, want %d", p.Size, tc.wantSize)
			}
			if len(p.Cells) != tc.wantSize*tc.wantSize {
				t.Fatalf("len(Cells)=%d, want %d", len(p.Cells), tc.wantSize*tc.wantSize)
			}
			if p.MinWordLen != tc.wantMinLen {
				t.Fatalf("MinWordLen=%d, want %d", p.MinWordLen, tc.wantMinLen)
			}
			if p.DurationSec != tc.wantDuration {
				t.Fatalf("DurationSec=%d, want %d", p.DurationSec, tc.wantDuration)
			}
			if p.TotalWords < tc.wantMinWords {
				t.Fatalf("TotalWords=%d < min %d for %s seed=%d", p.TotalWords, tc.wantMinWords, tc.diff, seed)
			}
			if p.MaxScore <= 0 {
				t.Fatalf("expected positive MaxScore for %s seed=%d", tc.diff, seed)
			}
			for _, cell := range p.Cells {
				if cell == "QU" {
					sawQU = true
				} else if len(cell) != 1 || cell[0] < 'A' || cell[0] > 'Z' {
					t.Fatalf("invalid cell %q in %s seed=%d", cell, tc.diff, seed)
				}
			}
		}
		if tc.diff == DifficultyEasy && !sawQU {
			// Verify QU appears across classic 16-die distribution with reasonable sample count.
			found := false
			for i := range 40 {
				p, err := Generate(uint64(9000+i*17), DifficultyEasy)
				if err != nil {
					t.Fatalf("Generate easy QU check: %v", err)
				}
				for _, c := range p.Cells {
					if c == "QU" {
						found = true
						break
					}
				}
				if found {
					break
				}
			}
			if !found {
				t.Fatal("expected at least one QU tile across 40 Easy boards")
			}
		}
	}
}

func TestScoreLengthAndScoreWord(t *testing.T) {
	cases := []struct {
		word      string
		minLen    int
		wantScore int
	}{
		{"", 3, 0},
		{"TO", 3, 0},
		{"CAT", 3, 1},
		{"CAT", 4, 0},
		{"QUIT", 3, 1},
		{"QUIT", 4, 1},
		{"QUEEN", 4, 2},
		{"SQUARE", 4, 3},
		{"QUARTER", 4, 5},
		{"QUESTION", 4, 11},
		{"ADVENTURES", 4, 11},
		{"1234", 3, 0},
	}
	for _, tc := range cases {
		got := ScoreWord(tc.word, tc.minLen)
		if got != tc.wantScore {
			t.Errorf("ScoreWord(%q, %d) = %d, want %d", tc.word, tc.minLen, got, tc.wantScore)
		}
	}
}

func TestValidatePathEdgeCasesAndQUExpansion(t *testing.T) {
	easyBoard := Puzzle{
		ID:          "test-easy-qu",
		Difficulty:  DifficultyEasy,
		Size:        4,
		MinWordLen:  3,
		DurationSec: 120,
		Cells: []string{
			"QU", "E", "S", "T",
			"I", "E", "T", "I",
			"T", "N", "O", "O",
			"C", "A", "T", "N",
		},
	}

	// QU + I + T -> "QUIT" (4 letters = 1 pt) via diagonal/vertical steps.
	word, score, err := ValidatePath(easyBoard, []CellCoord{{0, 0}, {1, 0}, {2, 0}})
	if err != nil || word != "QUIT" || score != 1 {
		t.Fatalf("QUIT path got (%q, %d, %v), want (QUIT, 1, nil)", word, score, err)
	}

	// QU + E + E + N -> "QUEEN" (5 letters = 2 pts) using diagonal step (0,1)->(1,1)->(2,1).
	word, score, err = ValidatePath(easyBoard, []CellCoord{{0, 0}, {0, 1}, {1, 1}, {2, 1}})
	if err != nil || word != "QUEEN" || score != 2 {
		t.Fatalf("QUEEN path got (%q, %d, %v), want (QUEEN, 2, nil)", word, score, err)
	}

	// QU + E + S + T + I + O + N -> "QUESTION" (8 letters = 11 pts).
	word, score, err = ValidatePath(easyBoard, []CellCoord{{0, 0}, {0, 1}, {0, 2}, {0, 3}, {1, 3}, {2, 3}, {3, 3}})
	if err != nil || word != "QUESTION" || score != 11 {
		t.Fatalf("QUESTION path got (%q, %d, %v), want (QUESTION, 11, nil)", word, score, err)
	}

	// 3-letter word allowed on Easy (min 3), rejected on Hard (min 4).
	word, score, err = ValidatePath(easyBoard, []CellCoord{{3, 0}, {3, 1}, {3, 2}})
	if err != nil || word != "CAT" || score != 1 {
		t.Fatalf("CAT path on Easy got (%q, %d, %v), want (CAT, 1, nil)", word, score, err)
	}
	hardBoard := Puzzle{
		ID:          "test-hard-minlen",
		Difficulty:  DifficultyHard,
		Size:        5,
		MinWordLen:  4,
		DurationSec: 180,
		Cells: []string{
			"C", "A", "T", "S", "X",
			"E", "R", "S", "X", "X",
			"X", "X", "X", "X", "X",
			"X", "X", "X", "X", "X",
			"X", "X", "X", "X", "X",
		},
	}
	if _, _, err := ValidatePath(hardBoard, []CellCoord{{0, 0}, {0, 1}, {0, 2}}); !errors.Is(err, ErrWordTooShort) {
		t.Fatalf("expected ErrWordTooShort for CAT on Hard, got %v", err)
	}

	// Cell reuse rejection.
	if _, _, err := ValidatePath(easyBoard, []CellCoord{{3, 0}, {3, 1}, {3, 0}}); !errors.Is(err, ErrInvalidPath) {
		t.Fatalf("expected ErrInvalidPath for cell reuse, got %v", err)
	}
	// Non-adjacent jump rejection.
	if _, _, err := ValidatePath(easyBoard, []CellCoord{{0, 0}, {3, 3}, {2, 2}}); !errors.Is(err, ErrInvalidPath) {
		t.Fatalf("expected ErrInvalidPath for jump, got %v", err)
	}
	// Out-of-bounds rejection.
	if _, _, err := ValidatePath(easyBoard, []CellCoord{{-1, 0}, {0, 0}, {1, 0}}); !errors.Is(err, ErrInvalidPath) {
		t.Fatalf("expected ErrInvalidPath for out-of-bounds, got %v", err)
	}
	// Empty path rejection.
	if _, _, err := ValidatePath(easyBoard, nil); !errors.Is(err, ErrInvalidPath) {
		t.Fatalf("expected ErrInvalidPath for empty path, got %v", err)
	}
	// Non-dictionary word rejection.
	if _, _, err := ValidatePath(easyBoard, []CellCoord{{0, 0}, {1, 0}, {2, 0}, {2, 1}, {2, 2}}); !errors.Is(err, ErrNotInDictionary) {
		t.Fatalf("expected ErrNotInDictionary for QUITNO, got %v", err)
	}
}

func TestSolveBoardAccuracyAndOrdering(t *testing.T) {
	p, err := Generate(4242, DifficultyHard)
	if err != nil {
		t.Fatalf("Generate: %v", err)
	}
	solved := SolveBoard(p)
	if len(solved) != p.TotalWords {
		t.Fatalf("len(solved)=%d != p.TotalWords=%d", len(solved), p.TotalWords)
	}

	seen := make(map[string]bool, len(solved))
	totalScore := 0
	for i, sw := range solved {
		if seen[sw.Word] {
			t.Fatalf("duplicate solved word %q", sw.Word)
		}
		seen[sw.Word] = true
		if !dict.IsWord(sw.Word) {
			t.Fatalf("solved word %q not in dictionary", sw.Word)
		}
		pathWord, pathScore, valErr := ValidatePath(p, sw.Path)
		if valErr != nil || pathWord != sw.Word || pathScore != sw.Score {
			t.Fatalf("ValidatePath failed for solved word %+v: got (%q, %d, %v)", sw, pathWord, pathScore, valErr)
		}
		if i > 0 {
			prev := solved[i-1]
			if prev.Score < sw.Score ||
				(prev.Score == sw.Score && len(prev.Word) < len(sw.Word)) ||
				(prev.Score == sw.Score && len(prev.Word) == len(sw.Word) && prev.Word > sw.Word) {
				t.Fatalf("unsorted SolveBoard output: %+v before %+v", prev, sw)
			}
		}
		totalScore += sw.Score
	}
	if totalScore != p.MaxScore {
		t.Fatalf("sum(score)=%d != p.MaxScore=%d", totalScore, p.MaxScore)
	}
}

func TestVerifySession(t *testing.T) {
	p, err := Generate(777, DifficultyEasy)
	if err != nil {
		t.Fatalf("Generate: %v", err)
	}
	solved := SolveBoard(p)
	if len(solved) < 4 {
		t.Fatalf("expected >= 4 solved words, got %d", len(solved))
	}

	// Mix path-based and word-only submissions.
	subs := []WordSubmission{
		{Word: solved[0].Word, Path: solved[0].Path},
		{Path: solved[1].Path},
		{Word: solved[2].Word},
		{Word: "  " + solved[3].Word + "  "},
	}
	wantScore := solved[0].Score + solved[1].Score + solved[2].Score + solved[3].Score

	res, err := VerifySession(p, subs)
	if err != nil || !res.Valid || res.WordsFound != 4 || res.Score != wantScore {
		t.Fatalf("VerifySession valid got (res=%+v, err=%v), want 4 words score %d", res, err, wantScore)
	}

	// Duplicate word rejection.
	dupSubs := append(append([]WordSubmission{}, subs...), WordSubmission{Word: solved[0].Word})
	if _, err := VerifySession(p, dupSubs); !errors.Is(err, ErrDuplicateWord) {
		t.Fatalf("expected ErrDuplicateWord, got %v", err)
	}

	// Mismatched Word and Path rejection.
	if _, err := VerifySession(p, []WordSubmission{{Word: solved[1].Word, Path: solved[0].Path}}); !errors.Is(err, ErrInvalidSubmission) {
		t.Fatalf("expected ErrInvalidSubmission for word/path mismatch, got %v", err)
	}

	// Off-board dictionary word rejection.
	if _, err := VerifySession(p, []WordSubmission{{Word: "ZZZZZZ"}}); !errors.Is(err, ErrNotInDictionary) {
		t.Fatalf("expected ErrNotInDictionary, got %v", err)
	}
	// Find a valid word not on this board.
	offBoardWord := ""
	for _, cand := range []string{"ZEPPELIN", "XYLOPHONE", "QUICKSAND", "JUGGERNAUT", "BACKPACK"} {
		if dict.IsWord(cand) {
			if _, ok := FindWordPath(p, cand); !ok {
				offBoardWord = cand
				break
			}
		}
	}
	if offBoardWord == "" {
		t.Fatal("failed to pick an off-board dictionary word")
	}
	if _, err := VerifySession(p, []WordSubmission{{Word: offBoardWord}}); !errors.Is(err, ErrWordNotOnBoard) {
		t.Fatalf("expected ErrWordNotOnBoard for %q, got %v", offBoardWord, err)
	}
}

func TestDailyAndPracticeDeterminism(t *testing.T) {
	if _, err := DailyPuzzle("2026-13-45", DifficultyEasy); !errors.Is(err, ErrInvalidDate) {
		t.Fatalf("expected ErrInvalidDate, got %v", err)
	}
	if _, err := DailyPuzzle("2026-12-19", Difficulty("medium")); !errors.Is(err, ErrInvalidDifficulty) {
		t.Fatalf("expected ErrInvalidDifficulty, got %v", err)
	}

	d1, err := DailyPuzzle("2026-12-19", DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle easy: %v", err)
	}
	d2, err := DailyPuzzle("2026-12-19", DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle easy repeat: %v", err)
	}
	if d1.ID != d2.ID || d1.TotalWords != d2.TotalWords || d1.MaxScore != d2.MaxScore {
		t.Fatalf("DailyPuzzle mismatch: %+v vs %+v", d1, d2)
	}
	for i := range d1.Cells {
		if d1.Cells[i] != d2.Cells[i] {
			t.Fatalf("DailyPuzzle cell %d mismatch: %q vs %q", i, d1.Cells[i], d2.Cells[i])
		}
	}

	pr1, err := PracticePuzzle(999, DifficultyHard)
	if err != nil {
		t.Fatalf("PracticePuzzle hard: %v", err)
	}
	pr2, err := PracticePuzzle(999, DifficultyHard)
	if err != nil {
		t.Fatalf("PracticePuzzle hard repeat: %v", err)
	}
	if pr1.ID != pr2.ID || pr1.TotalWords != pr2.TotalWords {
		t.Fatalf("PracticePuzzle mismatch: %+v vs %+v", pr1, pr2)
	}
}

func TestJSONBridgeRoundTrips(t *testing.T) {
	dailyRaw := DailyPuzzleJSON(`{"date":"2026-12-19","difficulty":"easy"}`)
	var pResp puzzleResponse
	if err := json.Unmarshal([]byte(dailyRaw), &pResp); err != nil || !pResp.OK {
		t.Fatalf("DailyPuzzleJSON failed: %s (err=%v)", dailyRaw, err)
	}

	solveReq, _ := json.Marshal(solveBoardRequest{Puzzle: pResp.Puzzle})
	solveRaw := SolveBoardJSON(string(solveReq))
	var sResp solveBoardResponse
	if err := json.Unmarshal([]byte(solveRaw), &sResp); err != nil || !sResp.OK || sResp.TotalWords != pResp.Puzzle.TotalWords {
		t.Fatalf("SolveBoardJSON failed: %s (err=%v)", solveRaw, err)
	}

	first := sResp.Words[0]
	valReq, _ := json.Marshal(validatePathRequest{Puzzle: pResp.Puzzle, Path: first.Path})
	valRaw := ValidatePathJSON(string(valReq))
	var vResp validatePathResponse
	if err := json.Unmarshal([]byte(valRaw), &vResp); err != nil || !vResp.OK || !vResp.Valid || vResp.Word != first.Word {
		t.Fatalf("ValidatePathJSON failed: %s (err=%v)", valRaw, err)
	}

	scoreRaw := ScoreWordJSON(`{"word":"QUESTION","minWordLen":3}`)
	var scResp scoreWordResponse
	if err := json.Unmarshal([]byte(scoreRaw), &scResp); err != nil || !scResp.OK || scResp.Score != 11 {
		t.Fatalf("ScoreWordJSON failed: %s (err=%v)", scoreRaw, err)
	}

	verReq, _ := json.Marshal(verifySessionRequest{
		Puzzle:      pResp.Puzzle,
		Submissions: []WordSubmission{{Word: first.Word, Path: first.Path}},
	})
	verRaw := VerifySessionJSON(string(verReq))
	var verResp verifySessionResponse
	if err := json.Unmarshal([]byte(verRaw), &verResp); err != nil || !verResp.OK || verResp.Result.Score != first.Score {
		t.Fatalf("VerifySessionJSON failed: %s (err=%v)", verRaw, err)
	}
}

func BenchmarkSolveBoardEasy(b *testing.B) {
	p, err := Generate(12345, DifficultyEasy)
	if err != nil {
		b.Fatalf("Generate: %v", err)
	}
	b.ResetTimer()
	for range b.N {
		_ = SolveBoard(p)
	}
}

func BenchmarkSolveBoardHard(b *testing.B) {
	p, err := Generate(12345, DifficultyHard)
	if err != nil {
		b.Fatalf("Generate: %v", err)
	}
	b.ResetTimer()
	for range b.N {
		_ = SolveBoard(p)
	}
}
