package chess

import (
	"slices"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func testSeats() []cards.Seat {
	return []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "Nana Ruth", CharacterID: cards.CharNanaRuth, Difficulty: cards.DifficultyMedium},
	}
}

func sq(name string) int {
	c := int(name[0] - 'a')
	r := int('8' - name[1])
	return sqIndex(r, c)
}

func mustMove(t *testing.T, st *GameState, from, to, promo string) *GameState {
	t.Helper()
	next, _, err := ApplyAction(st, st.Turn, Action{Type: ActionMove, From: sq(from), To: sq(to), Promotion: promo})
	if err != nil {
		t.Fatalf("move %s->%s (%s): %v", from, to, promo, err)
	}
	return next
}

func TestScholarsMateAndSAN(t *testing.T) {
	st, err := NewGame(1, testSeats(), DefaultOptions())
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st = mustMove(t, st, "e2", "e4", "")
	st = mustMove(t, st, "e7", "e5", "")
	st = mustMove(t, st, "d1", "h5", "")
	st = mustMove(t, st, "b8", "c6", "")
	st = mustMove(t, st, "f1", "c4", "")
	st = mustMove(t, st, "g8", "f6", "")
	next, events, err := ApplyAction(st, st.Turn, Action{Type: ActionMove, From: sq("h5"), To: sq("f7")})
	if err != nil {
		t.Fatalf("mate move: %v", err)
	}
	if next.Phase != PhaseFinished || next.Result != "checkmate" || next.WinnerSeat != 0 {
		t.Fatalf("expected White checkmate, got phase=%s result=%s winner=%d", next.Phase, next.Result, next.WinnerSeat)
	}
	if !slices.Contains(events, EventCheckmate) {
		t.Fatalf("expected EventCheckmate, got %v", events)
	}
	wantLog := []string{"e4", "e5", "Qh5", "Nc6", "Bc4", "Nf6", "Qxf7#"}
	if !slices.Equal(next.MoveLog, wantLog) {
		t.Fatalf("moveLog=%v want %v", next.MoveLog, wantLog)
	}
}

func TestFoolsMate(t *testing.T) {
	st, _ := NewGame(2, testSeats(), DefaultOptions())
	st = mustMove(t, st, "f2", "f3", "")
	st = mustMove(t, st, "e7", "e5", "")
	st = mustMove(t, st, "g2", "g4", "")
	st = mustMove(t, st, "d8", "h4", "")
	if st.Phase != PhaseFinished || st.Result != "checkmate" || st.WinnerSeat != 1 {
		t.Fatalf("expected Black checkmate, got %s %s %d", st.Phase, st.Result, st.WinnerSeat)
	}
}

func TestCastlingValidAndBlockedByThroughCheck(t *testing.T) {
	st, _ := NewGame(3, testSeats(), DefaultOptions())
	st.Board = [64]int8{}
	st.Board[sq("e1")] = pieceKing
	st.Board[sq("h1")] = pieceRook
	st.Board[sq("e8")] = -pieceKing
	st.CastlingRights = castleWK

	// Valid kingside castling
	castled, events, err := ApplyAction(st, 0, Action{Type: ActionMove, From: sq("e1"), To: sq("g1")})
	if err != nil {
		t.Fatalf("valid castle failed: %v", err)
	}
	if castled.Board[sq("g1")] != pieceKing || castled.Board[sq("f1")] != pieceRook || !slices.Contains(events, EventCastle) {
		t.Fatalf("castle board incorrect")
	}

	// Blocked by through-check on f1
	st.Board[sq("f8")] = -pieceRook
	if _, _, err := ApplyAction(st, 0, Action{Type: ActionMove, From: sq("e1"), To: sq("g1")}); err == nil {
		t.Fatalf("expected error castling through check on f1")
	}
}

func TestEnPassantAndDiscoveredCheckRejection(t *testing.T) {
	st, _ := NewGame(4, testSeats(), DefaultOptions())
	st.Board = [64]int8{}
	st.Board[sq("e1")] = pieceKing
	st.Board[sq("e5")] = piecePawn
	st.Board[sq("d5")] = -piecePawn
	st.Board[sq("e8")] = -pieceKing
	st.EnPassantSq = sq("d6")
	st.CastlingRights = 0

	// Valid en passant capture
	ep, err := ApplyActionHelper(st, 0, Action{Type: ActionMove, From: sq("e5"), To: sq("d6")})
	if err != nil {
		t.Fatalf("valid ep failed: %v", err)
	}
	if ep.Board[sq("d5")] != pieceNone || ep.Board[sq("d6")] != piecePawn {
		t.Fatalf("en passant capture incorrect")
	}

	// Horizontal discovered check: White King on a5, enemy Rook on h5 -> capturing removes both pawns!
	st.Board[sq("e1")] = pieceNone
	st.Board[sq("a5")] = pieceKing
	st.Board[sq("h5")] = -pieceRook
	if _, _, err := ApplyAction(st, 0, Action{Type: ActionMove, From: sq("e5"), To: sq("d6")}); err == nil {
		t.Fatalf("expected illegal en passant exposing horizontal check")
	}
}

func TestPawnPromotionValidation(t *testing.T) {
	st, _ := NewGame(5, testSeats(), DefaultOptions())
	st.Board = [64]int8{}
	st.Board[sq("e1")] = pieceKing
	st.Board[sq("h8")] = -pieceKing
	st.Board[sq("a7")] = piecePawn
	st.CastlingRights = 0

	if _, _, err := ApplyAction(st, 0, Action{Type: ActionMove, From: sq("a7"), To: sq("a8"), Promotion: "k"}); err == nil {
		t.Fatalf("expected error on invalid promotion piece")
	}
	next, events, err := ApplyAction(st, 0, Action{Type: ActionMove, From: sq("a7"), To: sq("a8"), Promotion: "n"})
	if err != nil {
		t.Fatalf("knight promo failed: %v", err)
	}
	if next.Board[sq("a8")] != pieceKnight || !slices.Contains(events, EventPromotion) {
		t.Fatalf("expected promoted knight and EventPromotion")
	}
}

func TestStalemateAndInsufficientMaterial(t *testing.T) {
	st, _ := NewGame(6, testSeats(), DefaultOptions())
	st.Board = [64]int8{}
	st.Board[sq("h8")] = -pieceKing
	st.Board[sq("f7")] = pieceQueen
	st.Board[sq("f6")] = pieceKing
	st.CastlingRights = 0
	// Qg6 leaves Black King on h8 with no legal moves and not in check -> stalemate.
	next, events, err := ApplyAction(st, 0, Action{Type: ActionMove, From: sq("f7"), To: sq("g6")})
	if err != nil {
		t.Fatalf("stalemate move: %v", err)
	}
	if next.Phase != PhaseFinished || next.Result != "stalemate" || !next.IsTie || !slices.Contains(events, EventStalemate) {
		t.Fatalf("expected stalemate, got %s %s %v", next.Phase, next.Result, events)
	}

	// K+B vs K+B same square color -> insufficient material.
	var b [64]int8
	b[sq("e1")] = pieceKing
	b[sq("c1")] = pieceBishop // dark square (7+2=9 odd)
	b[sq("e8")] = -pieceKing
	b[sq("f8")] = -pieceBishop // dark square (0+5=5 odd)
	if !IsInsufficientMaterial(b) {
		t.Fatalf("expected K+B vs K+B same color to be insufficient material")
	}
}

func TestThreefoldAndFiftyMoveAndDrawOffer(t *testing.T) {
	st, _ := NewGame(7, testSeats(), DefaultOptions())
	// Repeat knights out and back to hit threefold repetition.
	for i := 0; i < 2; i++ {
		st = mustMove(t, st, "g1", "f3", "")
		st = mustMove(t, st, "g8", "f6", "")
		st = mustMove(t, st, "f3", "g1", "")
		st = mustMove(t, st, "f6", "g8", "")
	}
	if st.Phase != PhaseFinished || st.Result != "threefold_repetition" || !st.IsTie {
		t.Fatalf("expected threefold_repetition draw, got %s %s", st.Phase, st.Result)
	}

	// 50-move rule at halfMoveClock == 100.
	f50, _ := NewGame(8, testSeats(), DefaultOptions())
	f50.HalfMoveClock = 99
	f50 = mustMove(t, f50, "g1", "f3", "")
	if f50.Phase != PhaseFinished || f50.Result != "fifty_move" {
		t.Fatalf("expected fifty_move draw, got %s %s", f50.Phase, f50.Result)
	}

	// Draw offer + accept
	d, _ := NewGame(9, testSeats(), DefaultOptions())
	d, _, err := ApplyAction(d, 0, Action{Type: ActionOfferDraw})
	if err != nil {
		t.Fatalf("offer draw: %v", err)
	}
	d, _, err = ApplyAction(d, 1, Action{Type: ActionAcceptDraw})
	if err != nil {
		t.Fatalf("accept draw: %v", err)
	}
	if d.Phase != PhaseFinished || d.Result != "draw_agreement" || !d.IsTie {
		t.Fatalf("expected draw_agreement, got %s %s", d.Phase, d.Result)
	}
}

func TestBotsAllDifficultiesProduceLegalMoves(t *testing.T) {
	for _, diff := range []cards.Difficulty{cards.DifficultyEasy, cards.DifficultyMedium, cards.DifficultyHard} {
		st, _ := NewGame(55, testSeats(), DefaultOptions())
		cfg, _ := cards.NewBotConfig(cards.CharNanaRuth, diff)
		for ply := 0; ply < 8 && st.Phase == PhasePlaying; ply++ {
			act, err := ComputeBotAction(st, st.Turn, cfg)
			if err != nil {
				t.Fatalf("diff=%s ply=%d bot error: %v", diff, ply, err)
			}
			st, _, err = ApplyAction(st, st.Turn, act)
			if err != nil {
				t.Fatalf("diff=%s ply=%d illegal bot move %+v: %v", diff, ply, act, err)
			}
		}
	}
}

func ApplyActionHelper(s *GameState, seat int, act Action) (*GameState, error) {
	next, _, err := ApplyAction(s, seat, act)
	return next, err
}
