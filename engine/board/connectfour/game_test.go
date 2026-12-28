package connectfour

import (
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
