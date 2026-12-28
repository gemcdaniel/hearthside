package chess

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func chAuditSeats() []cards.Seat {
	return []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "Bob"},
	}
}

func TestChessAuditSpecialMovesDrawRulesAndCanSeatAct(t *testing.T) {
	// En passant horizontal discovered-check rejection (White King a5, White Pawn d5, Black Pawn e5, Black Rook h5).
	var epBoard [64]int8
	epBoard[sqIndex(3, 0)] = pieceKing
	epBoard[sqIndex(3, 3)] = piecePawn
	epBoard[sqIndex(3, 4)] = -piecePawn
	epBoard[sqIndex(3, 7)] = -pieceRook
	epBoard[sqIndex(0, 4)] = -pieceKing
	epTarget := sqIndex(2, 4) // e6
	moves := GenerateLegalMoves(epBoard, 0, epTarget, SideWhite)
	for _, m := range moves {
		if m.IsEnPassant {
			t.Fatalf("en passant must be rejected when it exposes horizontal rook check: %+v", m)
		}
	}

	// Castling blocked when transit square is attacked.
	var cBoard [64]int8
	cBoard[60] = pieceKing
	cBoard[63] = pieceRook
	cBoard[4] = -pieceKing
	cBoard[sqIndex(0, 5)] = -pieceRook // attacks f1 (61)
	cMoves := GenerateLegalMoves(cBoard, castleWK, -1, SideWhite)
	for _, m := range cMoves {
		if m.IsCastle {
			t.Fatalf("castling must be blocked when transit square f1 is attacked: %+v", m)
		}
	}

	// Same-color K+B vs K+B is insufficient material; opposite-color is not.
	var sameB [64]int8
	sameB[0] = -pieceKing
	sameB[63] = pieceKing
	sameB[sqIndex(0, 2)] = -pieceBishop // (0+2)%2 = 0
	sameB[sqIndex(2, 0)] = pieceBishop  // (2+0)%2 = 0
	if !IsInsufficientMaterial(sameB) {
		t.Fatal("expected same-color bishops to be insufficient material")
	}
	sameB[sqIndex(2, 0)] = pieceNone
	sameB[sqIndex(2, 1)] = pieceBishop // (2+1)%2 = 1
	if IsInsufficientMaterial(sameB) {
		t.Fatal("expected opposite-color bishops NOT to be insufficient material")
	}

	// Promotion validation: reject invalid promo piece and promo on non-promotion move.
	st, _ := NewGame(5, chAuditSeats(), DefaultOptions())
	if _, _, err := ApplyAction(st, 0, Action{Type: ActionMove, From: 52, To: 36, Promotion: "z"}); err == nil {
		t.Fatal("expected rejection for invalid promotion piece 'z'")
	}
	if _, _, err := ApplyAction(st, 0, Action{Type: ActionMove, From: 52, To: 36, Promotion: "q"}); err == nil {
		t.Fatal("expected rejection for promotion on non-promotion move")
	}

	// CanSeatAct allows both seats to act during play (for off-turn resign/draw response).
	if !st.CanSeatAct(0) || !st.CanSeatAct(1) {
		t.Fatal("expected both seats able to act while Chess match is playing")
	}
	// Off-turn seat cannot move or offer draw, CAN resign.
	if _, _, err := ApplyAction(st, 1, Action{Type: ActionMove, From: 12, To: 28}); err == nil {
		t.Fatal("off-turn seat must not move")
	}
	if _, _, err := ApplyAction(st, 1, Action{Type: ActionOfferDraw}); err == nil {
		t.Fatal("off-turn seat must not offer draw")
	}
	resigned, _, err := ApplyAction(st, 1, Action{Type: ActionResign})
	if err != nil || resigned.Phase != PhaseFinished || resigned.WinnerSeat != 0 {
		t.Fatalf("off-turn resign failed: err=%v phase=%s winner=%d", err, resigned.Phase, resigned.WinnerSeat)
	}
	if resigned.CanSeatAct(0) || resigned.CanSeatAct(1) {
		t.Fatal("finished game must not allow CanSeatAct")
	}
}

func TestChessAuditBoundsAndMalformedJSON(t *testing.T) {
	st, _ := NewGame(1, chAuditSeats(), DefaultOptions())
	badMoves := [][2]int{{-1, 10}, {52, 64}, {99, 100}, {52, 52}}
	for _, pair := range badMoves {
		if _, _, err := ApplyAction(st, 0, Action{Type: ActionMove, From: pair[0], To: pair[1]}); err == nil {
			t.Fatalf("expected error for OOB move %v", pair)
		}
	}
	// Crafted mismatched turn/sideToMove rejected.
	bad := cloneState(st)
	bad.SideToMove = SideBlack
	if _, _, err := ApplyAction(bad, 0, Action{Type: ActionResign}); err == nil {
		t.Fatal("expected validateState rejection for mismatched sideToMove/turn")
	}
	for _, p := range []string{"", "null", "{}", `{"state":{"enPassantSq":99},"seatIndex":0,"action":{"type":"resign"}}`} {
		_ = ApplyActionJSON(p)
		_ = SnapshotForSeatJSON(p)
	}

	// Crafted out-of-range board piece values must fail validation cleanly without panicking.
	for _, badPiece := range []int8{42, -128, 7, -7} {
		crafted := cloneState(st)
		crafted.Board[20] = badPiece
		rawBot, _ := json.Marshal(map[string]any{
			"state": crafted, "seatIndex": 0, "characterId": "nana_ruth", "difficulty": "medium",
		})
		if out := ComputeBotActionJSON(string(rawBot)); !strings.Contains(out, `"ok":false`) {
			t.Fatalf("expected ok:false for crafted piece %d in ComputeBotActionJSON, got %s", badPiece, out)
		}
		rawAct, _ := json.Marshal(map[string]any{
			"state": crafted, "seatIndex": 0, "action": Action{Type: ActionResign},
		})
		if out := ApplyActionJSON(string(rawAct)); !strings.Contains(out, `"ok":false`) {
			t.Fatalf("expected ok:false for crafted piece %d in ApplyActionJSON, got %s", badPiece, out)
		}
	}

	// SyncSeat updates seat metadata and ignores out-of-range indices safely.
	st.SyncSeat(1, cards.Seat{Index: 1, Kind: cards.SeatCPU, DisplayName: "Maya"})
	st.SyncSeat(-1, cards.Seat{DisplayName: "Bad"})
	st.SyncSeat(9, cards.Seat{DisplayName: "Bad"})
	if st.Seats[1].DisplayName != "Maya" || st.Seats[1].Kind != cards.SeatCPU {
		t.Fatalf("SyncSeat did not update Chess seat 1: %+v", st.Seats[1])
	}
}
