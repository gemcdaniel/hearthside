package checkers

import (
	"encoding/json"
	"strings"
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

func TestManAdvanceResetsDrawCounterAndCrossPieceForcedJump(t *testing.T) {
	// Man advance must reset HalfMovesNoCap to 0.
	g, _ := NewGame(4, testSeats(), Options{})
	b := emptyBoard()
	b[5*8+2] = RedMan
	b[0*8+7] = BlackKing
	g.Board = b
	g.HalfMovesNoCap = MaxHalfMovesNoCap - 1
	g.Turn = 0
	next, _, err := ApplyAction(g, 0, Action{Type: "move", Path: []Cell{{5, 2}, {4, 3}}})
	if err != nil {
		t.Fatalf("man advance: %v", err)
	}
	if next.Phase != PhasePlaying || next.HalfMovesNoCap != 0 {
		t.Fatalf("man advance must reset 40-move draw counter, got phase=%s halfMoves=%d", next.Phase, next.HalfMovesNoCap)
	}

	// Cross-piece Forced Jump: piece A has quiet move, piece B has jump.
	g2, _ := NewGame(5, testSeats(), Options{ForcedJump: true, forcedSet: true})
	b2 := emptyBoard()
	b2[5*8+0] = RedMan   // quiet move (4,1)
	b2[5*8+4] = RedMan   // must jump (4,5)->(3,6)
	b2[4*8+5] = BlackMan // enemy
	b2[7*8+6] = BlackMan // keep game alive
	g2.Board = b2
	g2.Turn = 0
	if _, _, err := ApplyAction(g2, 0, Action{Type: "move", Path: []Cell{{5, 0}, {4, 1}}}); err == nil {
		t.Fatal("quiet move on piece A must fail when piece B has forced jump")
	}
	if _, _, err := ApplyAction(g2, 0, Action{Type: "move", Path: []Cell{{5, 4}, {3, 6}}}); err != nil {
		t.Fatalf("forced jump on piece B should succeed: %v", err)
	}
}

func TestForgedPathsPromotionStopsTurnBlockedLossFlyingKingsAndWASM(t *testing.T) {
	// Single-jump promotion ends turn immediately even with backward enemy present.
	g, _ := NewGame(6, testSeats(), Options{ForcedJump: true, forcedSet: true})
	b := emptyBoard()
	b[2*8+1] = RedMan
	b[1*8+2] = BlackMan
	b[1*8+4] = BlackMan // would be jumpable backward if newly crowned king continued!
	g.Board = b
	g.Turn = 0
	next, _, err := ApplyAction(g, 0, Action{Type: "move", Path: []Cell{{2, 1}, {0, 3}}})
	if err != nil {
		t.Fatalf("promoting jump failed: %v", err)
	}
	if next.Board[0*8+3] != RedKing || next.Board[1*8+4] != BlackMan {
		t.Fatalf("promotion must end turn immediately before backward jump: %+v", next.Board)
	}

	// Forged paths & invalid action type rejected.
	forged := []Action{
		{Type: "invalid", Path: []Cell{{2, 1}, {0, 3}}},
		{Type: "move", Path: []Cell{{2, 1}, {0, 3}, {2, 5}}},
		{Type: "move", Path: []Cell{{2, 1}, {-1, -1}}},
		{Type: "move", Path: []Cell{}},
	}
	for _, bad := range forged {
		if _, _, err := ApplyAction(g, 0, bad); err == nil {
			t.Fatalf("expected forged action to fail: %+v", bad)
		}
	}

	// Blocked pieces loss (opponent has piece remaining, zero legal moves).
	gBlk, _ := NewGame(7, testSeats(), Options{})
	bBlk := emptyBoard()
	bBlk[1*8+0] = RedMan
	bBlk[0*8+1] = BlackMan // trapped in corner after Red moves to (2,1)? Better: BlackMan at (7,0) pinned.
	// Red at (6,1) blocks (7,0)? Wait Black moves down (+1). Put BlackMan at (0,1), RedMan at (1,0), RedMan at (1,2) -> wait let's put Red at (2,1) moving to (1,0).
	bBlk = emptyBoard()
	bBlk[2*8+1] = BlackMan // moves to row 3
	bBlk[3*8+0] = RedMan
	bBlk[4*8+1] = RedMan
	bBlk[3*8+2] = RedMan
	bBlk[4*8+3] = RedMan
	// Place BlackMan at (0,7) blocked? Actually easier: BlackMan at (0,7), RedMan at (1,6), RedMan at (2,5) — no moves!
	bBlk = emptyBoard()
	bBlk[0*8+7] = BlackMan
	bBlk[1*8+6] = RedMan
	bBlk[2*8+5] = RedMan
	bBlk[6*8+1] = RedMan // Red moves to (5,0) leaving Black trapped with 1 piece.
	gBlk.Board = bBlk
	gBlk.Turn = 0
	won, _, err := ApplyAction(gBlk, 0, Action{Type: "move", Path: []Cell{{6, 1}, {5, 0}}})
	if err != nil {
		t.Fatalf("blocking setup move: %v", err)
	}
	if won.Phase != PhaseFinished || won.WinnerSeat != 0 {
		t.Fatalf("expected blocked-pieces win for seat 0, got phase=%s winner=%d", won.Phase, won.WinnerSeat)
	}

	// Flying King mandatory continuation: cannot stop on (2,3)/(1,4)/(0,5) when (3,2)->(1,0) continues.
	bFK := emptyBoard()
	bFK[5*8+0] = RedKing
	bFK[4*8+1] = BlackMan
	bFK[2*8+1] = BlackMan
	fkMoves := LegalMoves(bFK, 0, Options{ForcedJump: true, FlyingKings: true, forcedSet: true})
	if len(fkMoves) != 1 || len(fkMoves[0].Captured) != 2 {
		t.Fatalf("flying king must continue multi-jump, got %+v", fkMoves)
	}

	// Malformed JSON / Summary(nil) never panic.
	_ = Summary(nil)
	badState := `{"state":{"phase":"playing","board":[],"turn":0,"seats":[{},{}]},"seatIndex":0,"action":{"type":"move","path":[{"row":0,"col":0}]}}`
	if !strings.Contains(ApplyActionJSON(badState), `"ok":false`) ||
		!strings.Contains(ComputeBotActionJSON(badState), `"ok":false`) ||
		!strings.Contains(SnapshotForSeatJSON(badState), `"ok":false`) {
		t.Fatal("expected ok:false for malformed checkers state")
	}
}
