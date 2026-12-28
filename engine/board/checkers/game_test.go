package checkers

import (
	"encoding/json"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func testSeats() []cards.Seat {
	return []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Red"},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "Charcoal", CharacterID: cards.CharBarnaby, Difficulty: cards.DifficultyMedium},
	}
}

func emptyBoard() []int {
	return make([]int, BoardSize*BoardSize)
}

func TestForcedJumpEnforcementAndCasualMode(t *testing.T) {
	var optsForced Options
	if err := json.Unmarshal([]byte(`{}`), &optsForced); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if !optsForced.ForcedJump {
		t.Fatal("expected omitted forcedJump to default true")
	}
	var optsCasual Options
	if err := json.Unmarshal([]byte(`{"forcedJump":false}`), &optsCasual); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if optsCasual.ForcedJump {
		t.Fatal("expected explicit forcedJump:false preserved")
	}

	b := emptyBoard()
	b[5*8+2] = RedMan
	b[4*8+3] = BlackMan
	b[6*8+7] = BlackMan

	forcedMoves := LegalMoves(b, 0, optsForced)
	if len(forcedMoves) != 1 || len(forcedMoves[0].Captured) != 1 {
		t.Fatalf("expected only forced jump, got %+v", forcedMoves)
	}

	casualMoves := LegalMoves(b, 0, optsCasual)
	if len(casualMoves) < 2 {
		t.Fatalf("expected both jump and quiet step in casual mode, got %+v", casualMoves)
	}
}

func TestMultiJumpAndMidChainPromotionEndsTurn(t *testing.T) {
	b := emptyBoard()
	b[4*8+1] = RedMan
	b[3*8+2] = BlackMan
	b[1*8+4] = BlackMan
	// Landing on (0,5) promotes RedMan mid-chain (even if another enemy sat behind).
	b[1*8+6] = BlackMan

	moves := LegalMoves(b, 0, Options{ForcedJump: true, forcedSet: true})
	if len(moves) != 1 {
		t.Fatalf("expected 1 multi-jump chain, got %+v", moves)
	}
	mv := moves[0]
	if len(mv.Path) != 3 || len(mv.Captured) != 2 || !mv.Promotes {
		t.Fatalf("expected 3-node double jump promoting on back rank, got %+v", mv)
	}

	g, _ := NewGame(1, testSeats(), Options{ForcedJump: true, forcedSet: true})
	g.Board = b
	g.Board[7*8+0] = BlackMan // keep opponent alive so game continues
	g.Turn = 0
	next, events, err := ApplyAction(g, 0, Action{Type: "move", Path: mv.Path})
	if err != nil {
		t.Fatalf("ApplyAction double jump: %v", err)
	}
	if next.Board[0*8+5] != RedKing {
		t.Fatalf("expected RedKing at (0,5), got %d", next.Board[0*8+5])
	}
	hasMulti, hasKing := false, false
	for _, ev := range events {
		if ev == cards.EventMultiJump {
			hasMulti = true
		}
		if ev == cards.EventCheckersKing {
			hasKing = true
		}
	}
	if !hasMulti || !hasKing {
		t.Fatalf("expected multi_jump and checkers_king events, got %v", events)
	}
}

func TestKingBackwardMovementFlyingKingsAndNoMovesLoss(t *testing.T) {
	b := emptyBoard()
	b[3*8+4] = RedKing
	b[1*8+6] = BlackMan // distant piece for flying king check
	flying := LegalMoves(b, 0, Options{ForcedJump: true, FlyingKings: true, forcedSet: true})
	if len(flying) == 0 || len(flying[0].Captured) != 1 {
		t.Fatalf("expected flying king distant capture, got %+v", flying)
	}

	// Standard king moves backwards too.
	b2 := emptyBoard()
	b2[2*8+3] = RedKing
	std := LegalMoves(b2, 0, Options{ForcedJump: true, forcedSet: true})
	if len(std) != 4 {
		t.Fatalf("expected 4 diagonal moves for king in open space, got %d", len(std))
	}

	// No legal moves -> opponent wins.
	g, _ := NewGame(2, testSeats(), Options{})
	b3 := emptyBoard()
	b3[5*8+2] = RedMan
	b3[4*8+3] = BlackMan
	g.Board = b3
	g.Turn = 0
	next, _, err := ApplyAction(g, 0, Action{Type: "move", Path: []Cell{{5, 2}, {3, 4}}})
	if err != nil {
		t.Fatalf("final jump failed: %v", err)
	}
	if next.Phase != PhaseFinished || next.WinnerSeat != 0 {
		t.Fatalf("expected seat 0 victory, got phase=%s winner=%d", next.Phase, next.WinnerSeat)
	}
}

func TestFortyMoveDrawAndAllBotDifficulties(t *testing.T) {
	g, _ := NewGame(3, testSeats(), Options{})
	b := emptyBoard()
	b[4*8+3] = RedKing
	b[0*8+7] = BlackKing
	g.Board = b
	g.HalfMovesNoCap = MaxHalfMovesNoCap - 1
	g.Turn = 0
	next, _, err := ApplyAction(g, 0, Action{Type: "move", Path: []Cell{{4, 3}, {3, 2}}})
	if err != nil {
		t.Fatalf("draw move: %v", err)
	}
	if next.Phase != PhaseFinished || !next.IsTie {
		t.Fatalf("expected 40-move draw, got phase=%s tie=%v", next.Phase, next.IsTie)
	}

	for _, d := range []cards.Difficulty{cards.DifficultyEasy, cards.DifficultyMedium, cards.DifficultyHard} {
		gm, _ := NewGame(9, testSeats(), Options{})
		for step := 0; step < 30 && gm.Phase == PhasePlaying; step++ {
			act, err := ComputeBotAction(gm, gm.Turn, cards.BotConfig{Difficulty: d})
			if err != nil {
				t.Fatalf("diff=%s step=%d bot error: %v", d, step, err)
			}
			gm, _, err = ApplyAction(gm, gm.Turn, act)
			if err != nil {
				t.Fatalf("diff=%s step=%d apply error: %v", d, step, err)
			}
		}
	}
}
