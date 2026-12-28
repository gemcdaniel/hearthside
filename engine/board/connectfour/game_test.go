package connectfour

import (
	"encoding/json"
	"strings"
	"sync"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func testSeats() []cards.Seat {
	return []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Red"},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "Gold", CharacterID: cards.CharZorp, Difficulty: cards.DifficultyHard},
	}
}

func TestHorizontalVerticalAndDiagonalWins(t *testing.T) {
	// Horizontal win for seat 0.
	g, err := NewGame(0, testSeats(), Options{}) // seed%2 == 0 -> seat 0 starts
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	seq := []int{0, 0, 1, 1, 2, 2, 3}
	for _, col := range seq {
		var actErr error
		g, _, actErr = ApplyAction(g, g.Turn, Action{Type: ActionDrop, Col: col})
		if actErr != nil {
			t.Fatalf("drop col %d: %v", col, actErr)
		}
	}
	if g.Phase != PhaseFinished || g.WinnerSeat != 0 || len(g.WinningCells) != 4 {
		t.Fatalf("expected horizontal win for seat 0, got phase=%s winner=%d line=%v", g.Phase, g.WinnerSeat, g.WinningCells)
	}

	// Vertical win for seat 0.
	g, _ = NewGame(0, testSeats(), Options{})
	for _, col := range []int{2, 3, 2, 3, 2, 3, 2} {
		g, _, err = ApplyAction(g, g.Turn, Action{Type: ActionDrop, Col: col})
		if err != nil {
			t.Fatalf("vertical drop col %d: %v", col, err)
		}
	}
	if g.Phase != PhaseFinished || g.WinnerSeat != 0 || len(g.WinningCells) != 4 {
		t.Fatalf("expected vertical win for seat 0, got %+v", g)
	}

	// Diagonal win (bottom-left to top-right).
	g, _ = NewGame(0, testSeats(), Options{})
	// Build staircase: (5,0)=P1, (4,1)=P1, (3,2)=P1, (2,3)=P1.
	diagSeq := []int{0, 1, 1, 2, 3, 2, 2, 3, 3, 6, 3}
	for _, col := range diagSeq {
		g, _, err = ApplyAction(g, g.Turn, Action{Type: ActionDrop, Col: col})
		if err != nil {
			t.Fatalf("diag drop col %d: %v", col, err)
		}
	}
	if g.Phase != PhaseFinished || g.WinnerSeat != 0 || len(g.WinningCells) != 4 {
		t.Fatalf("expected diagonal win for seat 0, got phase=%s winner=%d line=%v", g.Phase, g.WinnerSeat, g.WinningCells)
	}
}

func TestColumnFullRejectionAndDrawDetection(t *testing.T) {
	g, err := NewGame(0, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	for i := 0; i < 6; i++ {
		g, _, err = ApplyAction(g, g.Turn, Action{Type: ActionDrop, Col: 0})
		if err != nil {
			t.Fatalf("fill col 0 step %d: %v", i, err)
		}
	}
	if _, _, err := ApplyAction(g, g.Turn, Action{Type: ActionDrop, Col: 0}); err == nil {
		t.Fatal("expected full column drop to be rejected")
	}

	// Construct a guaranteed no-win full board minus 1 cell.
	g2, _ := NewGame(0, testSeats(), Options{})
	// Pattern with no 4-in-a-row on 7x6.
	pattern := [6][7]int{
		{1, 1, 2, 2, 1, 1, 0},
		{2, 2, 1, 1, 2, 2, 1},
		{1, 1, 2, 2, 1, 1, 2},
		{2, 2, 1, 1, 2, 2, 1},
		{1, 1, 2, 2, 1, 1, 2},
		{2, 2, 1, 1, 2, 2, 1},
	}
	count := 0
	for r := 0; r < 6; r++ {
		for c := 0; c < 7; c++ {
			g2.Board[r*7+c] = pattern[r][c]
			if pattern[r][c] != 0 {
				count++
			}
		}
	}
	g2.MoveCount = count
	g2.Turn = 1 // piece=2 in (0,6) completes full board without 4-in-a-row
	g2, _, err = ApplyAction(g2, 1, Action{Type: ActionDrop, Col: 6})
	if err != nil {
		t.Fatalf("final draw drop failed: %v", err)
	}
	if g2.Phase != PhaseFinished || !g2.IsTie || g2.WinnerSeat != -1 {
		t.Fatalf("expected draw, got phase=%s tie=%v winner=%d", g2.Phase, g2.IsTie, g2.WinnerSeat)
	}
}

func TestWideBoardAndAllBotDifficulties(t *testing.T) {
	diffs := []cards.Difficulty{cards.DifficultyEasy, cards.DifficultyMedium, cards.DifficultyHard}
	for _, d := range diffs {
		g, err := NewGame(12, testSeats(), Options{BoardSize: SizeWide, WinLength: 4})
		if err != nil {
			t.Fatalf("wide NewGame: %v", err)
		}
		if g.Cols != 8 || g.Rows != 7 {
			t.Fatalf("expected 8x7, got %dx%d", g.Cols, g.Rows)
		}
		steps := 0
		for g.Phase == PhasePlaying && steps < 60 {
			steps++
			act, err := ComputeBotAction(g, g.Turn, cards.BotConfig{Difficulty: d})
			if err != nil {
				t.Fatalf("diff=%s step=%d ComputeBotAction: %v", d, steps, err)
			}
			g, _, err = ApplyAction(g, g.Turn, act)
			if err != nil {
				t.Fatalf("diff=%s step=%d ApplyAction(%+v): %v", d, steps, act, err)
			}
		}
		if g.Phase != PhaseFinished {
			t.Fatalf("diff=%s did not finish in %d steps", d, steps)
		}
	}
}

func TestDiagonalDownRightCorner42ndWinAndRejections(t *testing.T) {
	// Diagonal down-right (\) win: (2,0), (3,1), (4,2), (5,3) for seat 0.
	g, _ := NewGame(0, testSeats(), Options{})
	b := make([]int, 42)
	b[5*7+3] = 1
	b[4*7+2] = 1
	b[3*7+1] = 1
	// Support pieces under (2,0) so it lands at row 2 col 0.
	b[5*7+0] = 2
	b[4*7+0] = 1
	b[3*7+0] = 2
	g.Board = b
	g.Turn = 0
	next, _, err := ApplyAction(g, 0, Action{Type: ActionDrop, Col: 0})
	if err != nil || next.Phase != PhaseFinished || next.WinnerSeat != 0 {
		t.Fatalf("expected down-right diagonal win, got phase=%s winner=%d err=%v", next.Phase, next.WinnerSeat, err)
	}

	// 42nd piece completing 4-in-a-row MUST be a win, NOT a draw.
	g2, _ := NewGame(0, testSeats(), Options{})
	pat := [6][7]int{
		{1, 1, 1, 0, 2, 2, 1},
		{2, 2, 1, 2, 1, 1, 2},
		{1, 1, 2, 1, 2, 2, 1},
		{2, 2, 1, 2, 1, 1, 2},
		{1, 1, 2, 1, 2, 2, 1},
		{2, 2, 1, 2, 1, 1, 2},
	}
	cnt := 0
	for r := 0; r < 6; r++ {
		for c := 0; c < 7; c++ {
			g2.Board[r*7+c] = pat[r][c]
			if pat[r][c] != 0 {
				cnt++
			}
		}
	}
	g2.MoveCount = cnt // 41
	g2.Turn = 0
	win42, _, err := ApplyAction(g2, 0, Action{Type: ActionDrop, Col: 3})
	if err != nil || win42.Phase != PhaseFinished || win42.IsTie || win42.WinnerSeat != 0 {
		t.Fatalf("42nd-piece win must not be draw: phase=%s tie=%v winner=%d err=%v", win42.Phase, win42.IsTie, win42.WinnerSeat, err)
	}

	// Rejections: negative/OOB col, empty action type, move after finished, wrong turn.
	g3, _ := NewGame(0, testSeats(), Options{})
	for _, bad := range []Action{{Type: ActionDrop, Col: -1}, {Type: ActionDrop, Col: 7}, {Type: "", Col: 0}} {
		if _, _, err := ApplyAction(g3, 0, bad); err == nil {
			t.Fatalf("expected error for %+v", bad)
		}
	}
	if _, _, err := ApplyAction(g3, 1, Action{Type: ActionDrop, Col: 0}); err == nil {
		t.Fatal("expected out-of-turn rejection")
	}
	if _, _, err := ApplyAction(win42, 0, Action{Type: ActionDrop, Col: 0}); err == nil {
		t.Fatal("expected move after game over rejection")
	}
}

func TestHardBotBlocksAndRaceSafetyAndMalformedWASM(t *testing.T) {
	// Hard bot must block opponent's immediate horizontal win.
	g, _ := NewGame(0, testSeats(), Options{})
	g.Board[5*7+0] = 1
	g.Board[5*7+1] = 1
	g.Board[5*7+2] = 1
	g.Turn = 1
	act, err := ComputeBotAction(g, 1, cards.BotConfig{Difficulty: cards.DifficultyHard})
	if err != nil {
		t.Fatal(err)
	}
	if act.Col != 3 {
		t.Fatalf("Hard bot should block col 3, got col %d", act.Col)
	}

	// Concurrent ComputeBotAction + SnapshotForSeat must be race-free (no mutation of g.Board).
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		for i := 0; i < 5; i++ {
			_, _ = ComputeBotAction(g, 1, cards.BotConfig{Difficulty: cards.DifficultyMedium})
		}
	}()
	go func() {
		defer wg.Done()
		for i := 0; i < 20; i++ {
			_ = SnapshotForSeat(g, 0)
		}
	}()
	wg.Wait()

	// Malformed JSON / missing col must never panic.
	_ = Summary(nil)
	rawState, _ := json.Marshal(g)
	missingCol := `{"state":` + string(rawState) + `,"seatIndex":1,"action":{"type":"drop"}}`
	if !strings.Contains(ApplyActionJSON(missingCol), `"ok":false`) {
		t.Fatal("expected ok:false when action.col is missing")
	}
	badState := `{"state":{"phase":"playing","cols":7,"rows":6,"board":[],"turn":0,"seats":[]},"seatIndex":0,"action":{"type":"drop","col":0}}`
	if !strings.Contains(ApplyActionJSON(badState), `"ok":false`) ||
		!strings.Contains(ComputeBotActionJSON(badState), `"ok":false`) ||
		!strings.Contains(SnapshotForSeatJSON(badState), `"ok":false`) {
		t.Fatal("expected ok:false for malformed board state")
	}
}
