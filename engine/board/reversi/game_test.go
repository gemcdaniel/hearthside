package reversi

import (
	"encoding/json"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func testSeats() []cards.Seat {
	return []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Dark"},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "Light", CharacterID: cards.CharMaya, Difficulty: cards.DifficultyMedium},
	}
}

func TestOpeningStylesShowHintsAndAllDirectionFlips(t *testing.T) {
	var opts Options
	if err := json.Unmarshal([]byte(`{"showHints":false,"openingStyle":"parallel"}`), &opts); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if opts.ShowHints || opts.OpeningStyle != OpeningParallel {
		t.Fatalf("expected showHints=false parallel, got %+v", opts)
	}

	g, err := NewGame(1, testSeats(), OpeningCrossOpts())
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	moves := LegalMoves(g.Board, 0)
	if len(moves) != 4 {
		t.Fatalf("expected 4 opening moves, got %d", len(moves))
	}

	// Verify 8-direction bracketing flip count.
	b := make([]int, 64)
	r, c := 3, 3
	b[r*8+c] = Empty
	for _, d := range allDirs {
		b[(r+d[0])*8+(c+d[1])] = LightDisc
		b[(r+d[0]*2)*8+(c+d[1]*2)] = DarkDisc
	}
	flips := FlipsForMove(b, 0, r, c)
	if len(flips) != 8 {
		t.Fatalf("expected 8 directional flips, got %d", len(flips))
	}
}

func OpeningCrossOpts() Options {
	return Options{OpeningStyle: OpeningCross, ShowHints: true, hintsSet: true}
}

func TestForcedPassDoublePassGameOverAndTie(t *testing.T) {
	g, _ := NewGame(2, testSeats(), OpeningCrossOpts())
	b := make([]int, 64)
	// Dark plays (0,2), flipping (0,1). Light has no replies, Dark still has (0,5)?
	b[0*8+0] = DarkDisc
	b[0*8+1] = LightDisc
	b[0*8+3] = Empty
	b[7*8+7] = DarkDisc
	g.Board = b
	g.Turn = 0
	next, _, err := ApplyAction(g, 0, Action{Type: "place", Row: 0, Col: 2})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	if next.Phase != PhaseFinished || next.WinnerSeat != 0 {
		t.Fatalf("expected immediate game over win for Dark when neither has moves, got phase=%s winner=%d", next.Phase, next.WinnerSeat)
	}

	// Test forced pass returning turn to Dark.
	g2, _ := NewGame(3, testSeats(), OpeningCrossOpts())
	b2 := make([]int, 64)
	b2[0*8+0] = DarkDisc
	b2[0*8+1] = LightDisc
	b2[0*8+3] = LightDisc
	b2[0*8+4] = Empty // after Dark plays (0,2), Dark can still flip (0,3) by playing (0,4), Light has zero legal moves!
	g2.Board = b2
	g2.Turn = 0
	next2, events, err := ApplyAction(g2, 0, Action{Type: "place", Row: 0, Col: 2})
	if err != nil {
		t.Fatalf("forced pass move: %v", err)
	}
	if next2.Phase != PhasePlaying || next2.Turn != 0 || !next2.LastTurnPassed {
		t.Fatalf("expected forced pass back to seat 0, got phase=%s turn=%d passed=%v", next2.Phase, next2.Turn, next2.LastTurnPassed)
	}
	foundPass := false
	for _, ev := range events {
		if ev == cards.EventForcedPass {
			foundPass = true
		}
	}
	if !foundPass {
		t.Fatalf("expected forced_pass event, got %v", events)
	}

	// Tie game check (2 Dark, 2 Light, no moves).
	g3, _ := NewGame(4, testSeats(), OpeningCrossOpts())
	b3 := make([]int, 64)
	b3[0*8+0] = DarkDisc
	b3[0*8+1] = LightDisc
	b3[7*8+6] = LightDisc
	b3[7*8+7] = LightDisc
	// Dark plays (0,2): becomes 3 Dark (0,0 0,1 0,2) vs 2 Light -> wait, make 1 Light at 7,7 + 1 Light at 7,6 + 1 Light at 6,7
	b3[6*8+7] = LightDisc
	g3.Board = b3
	g3.Turn = 0
	tieState, _, err := ApplyAction(g3, 0, Action{Type: "place", Row: 0, Col: 2})
	if err != nil {
		t.Fatalf("tie move: %v", err)
	}
	if tieState.Phase != PhaseFinished || !tieState.IsTie || tieState.WinnerSeat != -1 {
		t.Fatalf("expected 3-3 tie, got phase=%s tie=%v counts=%v", tieState.Phase, tieState.IsTie, tieState.DiscCounts)
	}
}

func TestAllBotDifficulties(t *testing.T) {
	for _, d := range []cards.Difficulty{cards.DifficultyEasy, cards.DifficultyMedium, cards.DifficultyHard} {
		g, _ := NewGame(11, testSeats(), OpeningCrossOpts())
		for step := 0; step < 24 && g.Phase == PhasePlaying; step++ {
			act, err := ComputeBotAction(g, g.Turn, cards.BotConfig{Difficulty: d})
			if err != nil {
				t.Fatalf("diff=%s step=%d bot error: %v", d, step, err)
			}
			g, _, err = ApplyAction(g, g.Turn, act)
			if err != nil {
				t.Fatalf("diff=%s step=%d apply error: %v", d, step, err)
			}
		}
	}
}
