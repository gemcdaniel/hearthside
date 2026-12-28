package chess

import (
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"strings"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	// PhasePlaying indicates an active Chess match.
	PhasePlaying = "playing"
	// PhaseFinished indicates checkmate, resignation, or draw.
	PhaseFinished = "finished"

	// ActionMove moves a piece from `from` to `to` (with optional `promotion`).
	ActionMove = "move"
	// ActionResign resigns the game for the calling seat.
	ActionResign = "resign"
	// ActionOfferDraw proposes a draw to the opponent.
	ActionOfferDraw = "offer_draw"
	// ActionAcceptDraw accepts a pending draw offer.
	ActionAcceptDraw = "accept_draw"
	// ActionDeclineDraw declines a pending draw offer.
	ActionDeclineDraw = "decline_draw"

	// SideWhite identifies the White pieces.
	SideWhite = 0
	// SideBlack identifies the Black pieces.
	SideBlack = 1

	// Piece type magnitudes.
	pieceNone   int8 = 0
	piecePawn   int8 = 1
	pieceKnight int8 = 2
	pieceBishop int8 = 3
	pieceRook   int8 = 4
	pieceQueen  int8 = 5
	pieceKing   int8 = 6

	// Castling rights bitmask.
	castleWK uint8 = 1
	castleWQ uint8 = 2
	castleBK uint8 = 4
	castleBQ uint8 = 8

	// EventCheck fires when a move puts the opponent King in check.
	EventCheck cards.BanterEvent = "chess_check"
	// EventCaptureQueen fires when a Queen is captured.
	EventCaptureQueen cards.BanterEvent = "chess_capture_queen"
	// EventCastle fires on kingside or queenside castling.
	EventCastle cards.BanterEvent = "chess_castle"
	// EventPromotion fires when a pawn promotes.
	EventPromotion cards.BanterEvent = "chess_promotion"
	// EventCheckmate fires on checkmate.
	EventCheckmate cards.BanterEvent = "chess_checkmate"
	// EventStalemate fires on stalemate draw.
	EventStalemate cards.BanterEvent = "chess_stalemate"
)

// Options configures Chess match setup.
type Options struct {
	PlayAs    string `json:"playAs"` // "white" | "black" | "random"
	MoveHints bool   `json:"moveHints"`
	AllowUndo bool   `json:"allowUndo"`
}

// DefaultOptions returns default Chess options (White, hints on, undo on).
func DefaultOptions() Options {
	return Options{PlayAs: "white", MoveHints: true, AllowUndo: true}
}

// UnmarshalJSON defaults MoveHints and AllowUndo to true when omitted.
func (o *Options) UnmarshalJSON(data []byte) error {
	type rawOpts struct {
		PlayAs    *string `json:"playAs"`
		MoveHints *bool   `json:"moveHints"`
		AllowUndo *bool   `json:"allowUndo"`
	}
	var raw rawOpts
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	o.PlayAs = "white"
	o.MoveHints = true
	o.AllowUndo = true
	if raw.PlayAs != nil {
		o.PlayAs = *raw.PlayAs
	}
	if raw.MoveHints != nil {
		o.MoveHints = *raw.MoveHints
	}
	if raw.AllowUndo != nil {
		o.AllowUndo = *raw.AllowUndo
	}
	return nil
}

// Normalize clamps Options to allowed values.
func (o Options) Normalize() Options {
	switch strings.ToLower(strings.TrimSpace(o.PlayAs)) {
	case "white", "black", "random":
		o.PlayAs = strings.ToLower(strings.TrimSpace(o.PlayAs))
	default:
		o.PlayAs = "white"
	}
	return o
}

// Move describes a legal Chess move using square indices 0..63 (row 0 = rank 8, col 0 = file a).
type Move struct {
	From        int    `json:"from"`
	To          int    `json:"to"`
	Promotion   string `json:"promotion,omitempty"`
	IsCapture   bool   `json:"isCapture,omitempty"`
	IsCastle    bool   `json:"isCastle,omitempty"`
	IsEnPassant bool   `json:"isEnPassant,omitempty"`
}

// LastMoveInfo records the squares of the previous move.
type LastMoveInfo struct {
	From int `json:"from"`
	To   int `json:"to"`
}

// Action describes a Chess command.
type Action struct {
	Type      string `json:"type"`
	From      int    `json:"from"`
	To        int    `json:"to"`
	Promotion string `json:"promotion,omitempty"`
}

// GameState stores the complete deterministic Chess match state.
type GameState struct {
	Seed              uint64        `json:"seed"`
	Options           Options       `json:"options"`
	Seats             []cards.Seat  `json:"seats"`
	Board             [64]int8      `json:"board"`
	WhiteSeat         int           `json:"whiteSeat"`
	SideToMove        int           `json:"sideToMove"` // 0=White, 1=Black
	Turn              int           `json:"turn"`       // seat index
	CastlingRights    uint8         `json:"castlingRights"`
	EnPassantSq       int           `json:"enPassantSq"` // -1 or 0..63
	HalfMoveClock     int           `json:"halfMoveClock"`
	FullMoveNumber    int           `json:"fullMoveNumber"`
	Phase             string        `json:"phase"`
	Result            string        `json:"result,omitempty"` // checkmate|stalemate|insufficient_material|threefold_repetition|fifty_move|resign|draw_agreement
	WinnerSeat        int           `json:"winnerSeat"`
	WinnerSeats       []int         `json:"winnerSeats,omitempty"`
	IsTie             bool          `json:"isTie"`
	InCheck           bool          `json:"inCheck"`
	CheckedKingSquare int           `json:"checkedKingSquare"`
	LastMove          *LastMoveInfo `json:"lastMove,omitempty"`
	CapturedByWhite   []string      `json:"capturedByWhite"`
	CapturedByBlack   []string      `json:"capturedByBlack"`
	MaterialAdvantage int           `json:"materialAdvantage"` // + favors White
	MoveLog           []string      `json:"moveLog"`
	PositionKeys      []string      `json:"positionKeys"`
	DrawOfferedBy     int           `json:"drawOfferedBy"` // -1 none, 0/1 seat
	Checkmates        [2]int        `json:"checkmates"`
	Promotions        [2]int        `json:"promotions"`
	Castles           [2]int        `json:"castles"`
	QueenCaptures     [2]int        `json:"queenCaptures"`
	MoveCount         int           `json:"moveCount"`
	LastBanner        string        `json:"lastBanner"`
}

// SeatSnapshot is the public snapshot sent to viewerSeat.
type SeatSnapshot struct {
	Seed              uint64        `json:"seed"`
	Options           Options       `json:"options"`
	Seats             []cards.Seat  `json:"seats"`
	ViewerSeat        int           `json:"viewerSeat"`
	Board             [64]int8      `json:"board"`
	WhiteSeat         int           `json:"whiteSeat"`
	SideToMove        int           `json:"sideToMove"`
	Turn              int           `json:"turn"`
	CastlingRights    uint8         `json:"castlingRights"`
	EnPassantSq       int           `json:"enPassantSq"`
	HalfMoveClock     int           `json:"halfMoveClock"`
	FullMoveNumber    int           `json:"fullMoveNumber"`
	Phase             string        `json:"phase"`
	Result            string        `json:"result,omitempty"`
	WinnerSeat        int           `json:"winnerSeat"`
	WinnerSeats       []int         `json:"winnerSeats,omitempty"`
	IsTie             bool          `json:"isTie"`
	InCheck           bool          `json:"inCheck"`
	CheckedKingSquare int           `json:"checkedKingSquare"`
	LastMove          *LastMoveInfo `json:"lastMove,omitempty"`
	LegalMoves        []Move        `json:"legalMoves"`
	CapturedByWhite   []string      `json:"capturedByWhite"`
	CapturedByBlack   []string      `json:"capturedByBlack"`
	MaterialAdvantage int           `json:"materialAdvantage"`
	MoveLog           []string      `json:"moveLog"`
	DrawOfferedBy     int           `json:"drawOfferedBy"`
	Checkmates        [2]int        `json:"checkmates"`
	Promotions        [2]int        `json:"promotions"`
	Castles           [2]int        `json:"castles"`
	QueenCaptures     [2]int        `json:"queenCaptures"`
	MoveCount         int           `json:"moveCount"`
	LastBanner        string        `json:"lastBanner"`
}

// MatchSummary is emitted to cardstats when a Chess match finishes.
type MatchSummary struct {
	WinnerSeat    int    `json:"winnerSeat"`
	WinnerSeats   []int  `json:"winnerSeats,omitempty"`
	IsTie         bool   `json:"isTie"`
	Result        string `json:"result"`
	Checkmates    [2]int `json:"checkmates"`
	Promotions    [2]int `json:"promotions"`
	Castles       [2]int `json:"castles"`
	QueenCaptures [2]int `json:"queenCaptures"`
	MoveCount     int    `json:"moveCount"`
}

func initialBoard() [64]int8 {
	var b [64]int8
	back := [8]int8{pieceRook, pieceKnight, pieceBishop, pieceQueen, pieceKing, pieceBishop, pieceKnight, pieceRook}
	for c := 0; c < 8; c++ {
		b[c] = -back[c]
		b[8+c] = -piecePawn
		b[48+c] = piecePawn
		b[56+c] = back[c]
	}
	return b
}

func sqIndex(r, c int) int { return r*8 + c }
func sqRow(sq int) int     { return sq / 8 }
func sqCol(sq int) int     { return sq % 8 }
func inBounds(r, c int) bool {
	return r >= 0 && r < 8 && c >= 0 && c < 8
}

func pieceSide(p int8) int {
	if p > 0 {
		return SideWhite
	}
	if p < 0 {
		return SideBlack
	}
	return -1
}

func absPiece(p int8) int8 {
	if p < 0 {
		return -p
	}
	return p
}

func pieceCode(p int8) string {
	switch absPiece(p) {
	case piecePawn:
		return "p"
	case pieceKnight:
		return "n"
	case pieceBishop:
		return "b"
	case pieceRook:
		return "r"
	case pieceQueen:
		return "q"
	case pieceKing:
		return "k"
	default:
		return ""
	}
}

func pieceSANLetter(p int8) string {
	switch absPiece(p) {
	case pieceKnight:
		return "N"
	case pieceBishop:
		return "B"
	case pieceRook:
		return "R"
	case pieceQueen:
		return "Q"
	case pieceKing:
		return "K"
	default:
		return ""
	}
}

func pieceValue(p int8) int {
	switch absPiece(p) {
	case piecePawn:
		return 1
	case pieceKnight, pieceBishop:
		return 3
	case pieceRook:
		return 5
	case pieceQueen:
		return 9
	default:
		return 0
	}
}

func squareName(sq int) string {
	if sq < 0 || sq >= 64 {
		return ""
	}
	return string([]byte{byte('a' + sqCol(sq)), byte('8' - sqRow(sq))})
}

func promoPiece(code string) (int8, bool) {
	switch strings.ToLower(strings.TrimSpace(code)) {
	case "q":
		return pieceQueen, true
	case "r":
		return pieceRook, true
	case "b":
		return pieceBishop, true
	case "n":
		return pieceKnight, true
	default:
		return 0, false
	}
}

func positionKey(board [64]int8, side int, castling uint8, ep int) string {
	var b strings.Builder
	b.Grow(72)
	for _, p := range board {
		b.WriteByte(byte('g' + p))
	}
	b.WriteByte('|')
	b.WriteByte(byte('0' + side))
	b.WriteByte('|')
	b.WriteByte(byte('A' + castling))
	b.WriteByte('|')
	if ep >= 0 && ep < 64 {
		b.WriteString(squareName(ep))
	} else {
		b.WriteByte('-')
	}
	return b.String()
}

func computeMaterialAdvantage(board [64]int8) int {
	adv := 0
	for _, p := range board {
		if p > 0 {
			adv += pieceValue(p)
		} else if p < 0 {
			adv -= pieceValue(p)
		}
	}
	return adv
}

// NewGame initializes a new 2-player standard Chess match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) != 2 {
		return nil, errors.New("chess requires exactly 2 seats")
	}
	norm := opts.Normalize()
	if seed == 0 {
		seed = 1
	}
	whiteSeat := 0
	switch norm.PlayAs {
	case "black":
		whiteSeat = 1
	case "random":
		rng := rand.New(rand.NewPCG(seed^0x517cc1b727220a95, 0x9e3779b97f4a7c15))
		whiteSeat = rng.IntN(2)
	}
	b := initialBoard()
	key := positionKey(b, SideWhite, castleWK|castleWQ|castleBK|castleBQ, -1)
	return &GameState{
		Seed:              seed,
		Options:           norm,
		Seats:             append([]cards.Seat(nil), seats...),
		Board:             b,
		WhiteSeat:         whiteSeat,
		SideToMove:        SideWhite,
		Turn:              whiteSeat,
		CastlingRights:    castleWK | castleWQ | castleBK | castleBQ,
		EnPassantSq:       -1,
		FullMoveNumber:    1,
		Phase:             PhasePlaying,
		WinnerSeat:        -1,
		CheckedKingSquare: -1,
		CapturedByWhite:   make([]string, 0),
		CapturedByBlack:   make([]string, 0),
		MoveLog:           make([]string, 0),
		PositionKeys:      []string{key},
		DrawOfferedBy:     -1,
		LastBanner:        fmt.Sprintf("%s (White) to move", seats[whiteSeat].DisplayName),
	}, nil
}

// ActiveSeat returns the seat index whose turn it is.
func (s *GameState) ActiveSeat() int {
	return s.Turn
}

// CanSeatAct reports whether seatIndex may submit a Chess action right now.
// Off-turn players may still resign or respond to a pending draw offer; move and
// offer_draw remain strictly gated to the active turn inside ApplyAction.
func (s *GameState) CanSeatAct(seatIndex int) bool {
	return s != nil && s.Phase == PhasePlaying && (seatIndex == 0 || seatIndex == 1)
}

// CanBotAct reports whether a CPU occupying seatIndex should actively take a turn
// or respond to a pending draw offer.
func (s *GameState) CanBotAct(seatIndex int) bool {
	if s == nil || s.Phase != PhasePlaying || (seatIndex != 0 && seatIndex != 1) {
		return false
	}
	return seatIndex == s.Turn || (s.DrawOfferedBy >= 0 && s.DrawOfferedBy != seatIndex)
}

// SyncSeat updates seat metadata inside the authoritative game state.
func (s *GameState) SyncSeat(seatIndex int, seat cards.Seat) {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return
	}
	s.Seats[seatIndex] = seat
}

func cloneState(s *GameState) *GameState {
	cp := *s
	cp.Seats = append([]cards.Seat(nil), s.Seats...)
	if s.WinnerSeats != nil {
		cp.WinnerSeats = append([]int(nil), s.WinnerSeats...)
	}
	if s.LastMove != nil {
		lm := *s.LastMove
		cp.LastMove = &lm
	}
	cp.CapturedByWhite = append([]string(nil), s.CapturedByWhite...)
	cp.CapturedByBlack = append([]string(nil), s.CapturedByBlack...)
	cp.MoveLog = append([]string(nil), s.MoveLog...)
	cp.PositionKeys = append([]string(nil), s.PositionKeys...)
	return &cp
}

func validateState(s *GameState) error {
	if s == nil {
		return errors.New("nil chess state")
	}
	if len(s.Seats) != 2 {
		return errors.New("chess requires 2 seats")
	}
	if s.WhiteSeat != 0 && s.WhiteSeat != 1 {
		return errors.New("invalid whiteSeat")
	}
	if s.SideToMove != SideWhite && s.SideToMove != SideBlack {
		return errors.New("invalid sideToMove")
	}
	if s.Turn != 0 && s.Turn != 1 {
		return errors.New("invalid turn seat")
	}
	expectedTurn := s.WhiteSeat
	if s.SideToMove == SideBlack {
		expectedTurn = 1 - s.WhiteSeat
	}
	if s.Turn != expectedTurn {
		return errors.New("turn does not match sideToMove and whiteSeat")
	}
	if s.EnPassantSq < -1 || s.EnPassantSq >= 64 {
		return errors.New("invalid enPassantSq")
	}
	if s.DrawOfferedBy < -1 || s.DrawOfferedBy > 1 {
		return errors.New("invalid drawOfferedBy")
	}
	if s.Phase != PhasePlaying && s.Phase != PhaseFinished {
		return errors.New("invalid phase")
	}
	for i, p := range s.Board {
		if p < -pieceKing || p > pieceKing {
			return fmt.Errorf("invalid piece %d at square %d", p, i)
		}
	}
	return nil
}

func findKing(board [64]int8, side int) int {
	target := pieceKing
	if side == SideBlack {
		target = -pieceKing
	}
	for i, p := range board {
		if p == target {
			return i
		}
	}
	return -1
}

// isSquareAttacked reports whether sq is attacked by any piece of bySide.
func isSquareAttacked(board [64]int8, sq, bySide int) bool {
	r, c := sqRow(sq), sqCol(sq)
	// Pawns
	if bySide == SideWhite {
		if inBounds(r+1, c-1) && board[sqIndex(r+1, c-1)] == piecePawn {
			return true
		}
		if inBounds(r+1, c+1) && board[sqIndex(r+1, c+1)] == piecePawn {
			return true
		}
	} else {
		if inBounds(r-1, c-1) && board[sqIndex(r-1, c-1)] == -piecePawn {
			return true
		}
		if inBounds(r-1, c+1) && board[sqIndex(r-1, c+1)] == -piecePawn {
			return true
		}
	}
	// Knights
	knTarget := pieceKnight
	if bySide == SideBlack {
		knTarget = -pieceKnight
	}
	knOffsets := [8][2]int{{-2, -1}, {-2, 1}, {-1, -2}, {-1, 2}, {1, -2}, {1, 2}, {2, -1}, {2, 1}}
	for _, off := range knOffsets {
		nr, nc := r+off[0], c+off[1]
		if inBounds(nr, nc) && board[sqIndex(nr, nc)] == knTarget {
			return true
		}
	}
	// King
	kgTarget := pieceKing
	if bySide == SideBlack {
		kgTarget = -pieceKing
	}
	for dr := -1; dr <= 1; dr++ {
		for dc := -1; dc <= 1; dc++ {
			if dr == 0 && dc == 0 {
				continue
			}
			nr, nc := r+dr, c+dc
			if inBounds(nr, nc) && board[sqIndex(nr, nc)] == kgTarget {
				return true
			}
		}
	}
	// Diagonals (Bishop/Queen)
	bTarget, qTarget := pieceBishop, pieceQueen
	if bySide == SideBlack {
		bTarget, qTarget = -pieceBishop, -pieceQueen
	}
	diagDirs := [4][2]int{{-1, -1}, {-1, 1}, {1, -1}, {1, 1}}
	for _, d := range diagDirs {
		nr, nc := r+d[0], c+d[1]
		for inBounds(nr, nc) {
			p := board[sqIndex(nr, nc)]
			if p != pieceNone {
				if p == bTarget || p == qTarget {
					return true
				}
				break
			}
			nr += d[0]
			nc += d[1]
		}
	}
	// Orthogonals (Rook/Queen)
	rTarget := pieceRook
	if bySide == SideBlack {
		rTarget = -pieceRook
	}
	orthoDirs := [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}
	for _, d := range orthoDirs {
		nr, nc := r+d[0], c+d[1]
		for inBounds(nr, nc) {
			p := board[sqIndex(nr, nc)]
			if p != pieceNone {
				if p == rTarget || p == qTarget {
					return true
				}
				break
			}
			nr += d[0]
			nc += d[1]
		}
	}
	return false
}

func inCheck(board [64]int8, side int) bool {
	kSq := findKing(board, side)
	if kSq < 0 {
		return false
	}
	return isSquareAttacked(board, kSq, 1-side)
}

func applyMoveRaw(board [64]int8, castling uint8, _ int, side int, m Move) (nextBoard [64]int8, nextCastle uint8, nextEP int, captured int8) {
	nextBoard = board
	nextCastle = castling
	nextEP = -1

	moving := nextBoard[m.From]
	captured = nextBoard[m.To]
	nextBoard[m.From] = pieceNone

	if m.IsEnPassant {
		capRow := sqRow(m.From)
		capCol := sqCol(m.To)
		capSq := sqIndex(capRow, capCol)
		captured = nextBoard[capSq]
		nextBoard[capSq] = pieceNone
	}

	if m.Promotion != "" {
		mag, ok := promoPiece(m.Promotion)
		if !ok {
			mag = pieceQueen
		}
		if side == SideBlack {
			nextBoard[m.To] = -mag
		} else {
			nextBoard[m.To] = mag
		}
	} else {
		nextBoard[m.To] = moving
	}

	// Castling rook move.
	if absPiece(moving) == pieceKing && sqCol(m.To)-sqCol(m.From) == 2 {
		row := sqRow(m.From)
		nextBoard[sqIndex(row, 5)] = nextBoard[sqIndex(row, 7)]
		nextBoard[sqIndex(row, 7)] = pieceNone
	} else if absPiece(moving) == pieceKing && sqCol(m.From)-sqCol(m.To) == 2 {
		row := sqRow(m.From)
		nextBoard[sqIndex(row, 3)] = nextBoard[sqIndex(row, 0)]
		nextBoard[sqIndex(row, 0)] = pieceNone
	}

	// Double pawn push sets en passant target.
	if absPiece(moving) == piecePawn && (sqRow(m.To)-sqRow(m.From) == 2 || sqRow(m.From)-sqRow(m.To) == 2) {
		nextEP = sqIndex((sqRow(m.From)+sqRow(m.To))/2, sqCol(m.From))
	}

	// Update castling rights on King/Rook move or capture.
	switch moving {
	case pieceKing:
		nextCastle &^= castleWK | castleWQ
	case -pieceKing:
		nextCastle &^= castleBK | castleBQ
	}
	if m.From == 63 || m.To == 63 {
		nextCastle &^= castleWK
	}
	if m.From == 56 || m.To == 56 {
		nextCastle &^= castleWQ
	}
	if m.From == 7 || m.To == 7 {
		nextCastle &^= castleBK
	}
	if m.From == 0 || m.To == 0 {
		nextCastle &^= castleBQ
	}
	return nextBoard, nextCastle, nextEP, captured
}

// GenerateLegalMoves generates all strictly legal moves for side.
func GenerateLegalMoves(board [64]int8, castling uint8, ep int, side int) []Move {
	moves := make([]Move, 0, 32)
	addIfLegal := func(m Move) {
		nb, _, _, _ := applyMoveRaw(board, castling, ep, side, m)
		if !inCheck(nb, side) {
			moves = append(moves, m)
		}
	}

	promoPieces := [4]string{"q", "r", "b", "n"}

	for sq := 0; sq < 64; sq++ {
		p := board[sq]
		if pieceSide(p) != side {
			continue
		}
		r, c := sqRow(sq), sqCol(sq)
		switch absPiece(p) {
		case piecePawn:
			dir := -1
			startRow := 6
			promoRow := 0
			if side == SideBlack {
				dir = 1
				startRow = 1
				promoRow = 7
			}
			// Forward push
			nr := r + dir
			if inBounds(nr, c) && board[sqIndex(nr, c)] == pieceNone {
				to := sqIndex(nr, c)
				if nr == promoRow {
					for _, pr := range promoPieces {
						addIfLegal(Move{From: sq, To: to, Promotion: pr})
					}
				} else {
					addIfLegal(Move{From: sq, To: to})
					nr2 := r + dir*2
					if r == startRow && inBounds(nr2, c) && board[sqIndex(nr2, c)] == pieceNone {
						addIfLegal(Move{From: sq, To: sqIndex(nr2, c)})
					}
				}
			}
			// Captures & en passant
			for _, dc := range [2]int{-1, 1} {
				nc := c + dc
				if !inBounds(nr, nc) {
					continue
				}
				to := sqIndex(nr, nc)
				target := board[to]
				if target != pieceNone && pieceSide(target) == 1-side {
					if nr == promoRow {
						for _, pr := range promoPieces {
							addIfLegal(Move{From: sq, To: to, Promotion: pr, IsCapture: true})
						}
					} else {
						addIfLegal(Move{From: sq, To: to, IsCapture: true})
					}
				} else if ep >= 0 && to == ep {
					addIfLegal(Move{From: sq, To: to, IsCapture: true, IsEnPassant: true})
				}
			}

		case pieceKnight:
			offs := [8][2]int{{-2, -1}, {-2, 1}, {-1, -2}, {-1, 2}, {1, -2}, {1, 2}, {2, -1}, {2, 1}}
			for _, off := range offs {
				nr, nc := r+off[0], c+off[1]
				if !inBounds(nr, nc) {
					continue
				}
				to := sqIndex(nr, nc)
				t := board[to]
				if t == pieceNone || pieceSide(t) == 1-side {
					addIfLegal(Move{From: sq, To: to, IsCapture: t != pieceNone})
				}
			}

		case pieceBishop, pieceRook, pieceQueen:
			var dirs [][2]int
			if absPiece(p) == pieceBishop || absPiece(p) == pieceQueen {
				dirs = append(dirs, [2]int{-1, -1}, [2]int{-1, 1}, [2]int{1, -1}, [2]int{1, 1})
			}
			if absPiece(p) == pieceRook || absPiece(p) == pieceQueen {
				dirs = append(dirs, [2]int{-1, 0}, [2]int{1, 0}, [2]int{0, -1}, [2]int{0, 1})
			}
			for _, d := range dirs {
				nr, nc := r+d[0], c+d[1]
				for inBounds(nr, nc) {
					to := sqIndex(nr, nc)
					t := board[to]
					if t == pieceNone {
						addIfLegal(Move{From: sq, To: to})
					} else {
						if pieceSide(t) == 1-side {
							addIfLegal(Move{From: sq, To: to, IsCapture: true})
						}
						break
					}
					nr += d[0]
					nc += d[1]
				}
			}

		case pieceKing:
			for dr := -1; dr <= 1; dr++ {
				for dc := -1; dc <= 1; dc++ {
					if dr == 0 && dc == 0 {
						continue
					}
					nr, nc := r+dr, c+dc
					if !inBounds(nr, nc) {
						continue
					}
					to := sqIndex(nr, nc)
					t := board[to]
					if t == pieceNone || pieceSide(t) == 1-side {
						addIfLegal(Move{From: sq, To: to, IsCapture: t != pieceNone})
					}
				}
			}
			// Castling
			opp := 1 - side
			if side == SideWhite && sq == 60 && !isSquareAttacked(board, 60, opp) {
				if castling&castleWK != 0 && board[61] == pieceNone && board[62] == pieceNone &&
					board[63] == pieceRook && !isSquareAttacked(board, 61, opp) && !isSquareAttacked(board, 62, opp) {
					moves = append(moves, Move{From: 60, To: 62, IsCastle: true})
				}
				if castling&castleWQ != 0 && board[59] == pieceNone && board[58] == pieceNone && board[57] == pieceNone &&
					board[56] == pieceRook && !isSquareAttacked(board, 59, opp) && !isSquareAttacked(board, 58, opp) {
					moves = append(moves, Move{From: 60, To: 58, IsCastle: true})
				}
			} else if side == SideBlack && sq == 4 && !isSquareAttacked(board, 4, opp) {
				if castling&castleBK != 0 && board[5] == pieceNone && board[6] == pieceNone &&
					board[7] == -pieceRook && !isSquareAttacked(board, 5, opp) && !isSquareAttacked(board, 6, opp) {
					moves = append(moves, Move{From: 4, To: 6, IsCastle: true})
				}
				if castling&castleBQ != 0 && board[3] == pieceNone && board[2] == pieceNone && board[1] == pieceNone &&
					board[0] == -pieceRook && !isSquareAttacked(board, 3, opp) && !isSquareAttacked(board, 2, opp) {
					moves = append(moves, Move{From: 4, To: 2, IsCastle: true})
				}
			}
		}
	}
	return moves
}

// IsInsufficientMaterial checks K vs K, K+B vs K, K+N vs K, and K+B vs K+B same-color bishops.
func IsInsufficientMaterial(board [64]int8) bool {
	var whiteMinors, blackMinors []int
	whiteBColor, blackBColor := -1, -1
	for sq, p := range board {
		if p == pieceNone {
			continue
		}
		mag := absPiece(p)
		if mag == pieceKing {
			continue
		}
		if mag == piecePawn || mag == pieceRook || mag == pieceQueen {
			return false
		}
		color := (sqRow(sq) + sqCol(sq)) % 2
		if p > 0 {
			whiteMinors = append(whiteMinors, int(mag))
			if mag == pieceBishop {
				whiteBColor = color
			}
		} else {
			blackMinors = append(blackMinors, int(mag))
			if mag == pieceBishop {
				blackBColor = color
			}
		}
	}
	if len(whiteMinors) == 0 && len(blackMinors) == 0 {
		return true
	}
	if len(whiteMinors) == 1 && len(blackMinors) == 0 {
		return true
	}
	if len(blackMinors) == 1 && len(whiteMinors) == 0 {
		return true
	}
	if len(whiteMinors) == 1 && len(blackMinors) == 1 &&
		whiteMinors[0] == int(pieceBishop) && blackMinors[0] == int(pieceBishop) &&
		whiteBColor == blackBColor {
		return true
	}
	return false
}

func formatSAN(board [64]int8, moving int8, m Move, legalBefore []Move, nextCheck, nextMate bool) string {
	if m.IsCastle {
		base := "O-O"
		if sqCol(m.To) < sqCol(m.From) {
			base = "O-O-O"
		}
		if nextMate {
			return base + "#"
		}
		if nextCheck {
			return base + "+"
		}
		return base
	}

	var b strings.Builder
	mag := absPiece(moving)
	if mag == piecePawn {
		if m.IsCapture {
			b.WriteByte(byte('a' + sqCol(m.From)))
			b.WriteByte('x')
		}
	} else {
		b.WriteString(pieceSANLetter(moving))
		// Minimal disambiguation if another piece of same type can move to m.To.
		sameFile, sameRank, ambig := false, false, false
		for _, other := range legalBefore {
			if other.From != m.From && other.To == m.To && board[other.From] == moving {
				ambig = true
				if sqCol(other.From) == sqCol(m.From) {
					sameFile = true
				}
				if sqRow(other.From) == sqRow(m.From) {
					sameRank = true
				}
			}
		}
		if ambig {
			if !sameFile {
				b.WriteByte(byte('a' + sqCol(m.From)))
			} else if !sameRank {
				b.WriteByte(byte('8' - sqRow(m.From)))
			} else {
				b.WriteString(squareName(m.From))
			}
		}
		if m.IsCapture {
			b.WriteByte('x')
		}
	}
	b.WriteString(squareName(m.To))
	if m.Promotion != "" {
		b.WriteByte('=')
		b.WriteString(strings.ToUpper(m.Promotion))
	}
	if nextMate {
		b.WriteByte('#')
	} else if nextCheck {
		b.WriteByte('+')
	}
	return b.String()
}

// ApplyAction validates and applies a Chess action for seatIndex.
func ApplyAction(state *GameState, seatIndex int, act Action) (*GameState, []cards.BanterEvent, error) {
	if err := validateState(state); err != nil {
		return nil, nil, err
	}
	if state.Phase != PhasePlaying {
		return nil, nil, errors.New("game already finished")
	}
	if seatIndex != 0 && seatIndex != 1 {
		return nil, nil, errors.New("invalid seat")
	}

	next := cloneState(state)
	events := make([]cards.BanterEvent, 0, 3)

	switch act.Type {
	case ActionResign:
		winner := 1 - seatIndex
		next.Phase = PhaseFinished
		next.Result = "resign"
		next.WinnerSeat = winner
		next.WinnerSeats = []int{winner}
		next.IsTie = false
		next.DrawOfferedBy = -1
		next.LastBanner = fmt.Sprintf("%s resigned — %s wins!", next.Seats[seatIndex].DisplayName, next.Seats[winner].DisplayName)
		events = append(events, cards.EventWinRound)
		return next, events, nil

	case ActionOfferDraw:
		if seatIndex != state.Turn {
			return nil, nil, errors.New("can only offer draw on your turn")
		}
		next.DrawOfferedBy = seatIndex
		next.LastBanner = fmt.Sprintf("%s offered a draw.", next.Seats[seatIndex].DisplayName)
		return next, events, nil

	case ActionAcceptDraw:
		if state.DrawOfferedBy < 0 || state.DrawOfferedBy == seatIndex {
			return nil, nil, errors.New("no draw offer to accept")
		}
		next.Phase = PhaseFinished
		next.Result = "draw_agreement"
		next.WinnerSeat = -1
		next.WinnerSeats = []int{0, 1}
		next.IsTie = true
		next.DrawOfferedBy = -1
		next.LastBanner = "Draw agreed!"
		return next, events, nil

	case ActionDeclineDraw:
		if state.DrawOfferedBy < 0 || state.DrawOfferedBy == seatIndex {
			return nil, nil, errors.New("no draw offer to decline")
		}
		next.DrawOfferedBy = -1
		next.LastBanner = fmt.Sprintf("%s declined the draw.", next.Seats[seatIndex].DisplayName)
		return next, events, nil

	case ActionMove:
		if seatIndex != state.Turn {
			return nil, nil, errors.New("not your turn")
		}
		legal := GenerateLegalMoves(state.Board, state.CastlingRights, state.EnPassantSq, state.SideToMove)
		promo := strings.ToLower(strings.TrimSpace(act.Promotion))
		if promo != "" {
			if _, ok := promoPiece(promo); !ok {
				return nil, nil, fmt.Errorf("invalid promotion piece %q (must be q, r, b, or n)", act.Promotion)
			}
		}
		var matched *Move
		for i := range legal {
			cand := &legal[i]
			if cand.From == act.From && cand.To == act.To {
				if cand.Promotion != "" {
					if promo == "" {
						return nil, nil, errors.New("promotion piece required (q, r, b, or n)")
					}
					if cand.Promotion == promo {
						matched = cand
						break
					}
				} else {
					if promo != "" {
						return nil, nil, errors.New("promotion is only allowed on pawn promotion moves")
					}
					matched = cand
					break
				}
			}
		}
		if matched == nil {
			return nil, nil, errors.New("illegal chess move")
		}

		moving := state.Board[matched.From]
		nb, nc, nep, captured := applyMoveRaw(state.Board, state.CastlingRights, state.EnPassantSq, state.SideToMove, *matched)
		next.Board = nb
		next.CastlingRights = nc
		next.EnPassantSq = nep
		next.DrawOfferedBy = -1
		next.MoveCount++

		if absPiece(moving) == piecePawn || matched.IsCapture {
			next.HalfMoveClock = 0
		} else {
			next.HalfMoveClock++
		}
		if state.SideToMove == SideBlack {
			next.FullMoveNumber++
		}

		if captured != pieceNone {
			if state.SideToMove == SideWhite {
				next.CapturedByWhite = append(next.CapturedByWhite, pieceCode(captured))
			} else {
				next.CapturedByBlack = append(next.CapturedByBlack, pieceCode(captured))
			}
			if absPiece(captured) == pieceQueen {
				next.QueenCaptures[seatIndex]++
				events = append(events, EventCaptureQueen)
			}
		}
		if matched.IsCastle {
			next.Castles[seatIndex]++
			events = append(events, EventCastle)
		}
		if matched.Promotion != "" {
			next.Promotions[seatIndex]++
			events = append(events, EventPromotion)
		}

		nextSide := 1 - state.SideToMove
		next.SideToMove = nextSide
		next.Turn = 1 - seatIndex
		next.LastMove = &LastMoveInfo{From: matched.From, To: matched.To}
		next.MaterialAdvantage = computeMaterialAdvantage(nb)

		nextInCheck := inCheck(nb, nextSide)
		nextLegal := GenerateLegalMoves(nb, nc, nep, nextSide)
		next.InCheck = nextInCheck
		if nextInCheck {
			next.CheckedKingSquare = findKing(nb, nextSide)
		} else {
			next.CheckedKingSquare = -1
		}

		isMate := nextInCheck && len(nextLegal) == 0
		san := formatSAN(state.Board, moving, *matched, legal, nextInCheck, isMate)
		next.MoveLog = append(next.MoveLog, san)

		key := positionKey(nb, nextSide, nc, nep)
		next.PositionKeys = append(next.PositionKeys, key)
		reps := 0
		for _, k := range next.PositionKeys {
			if k == key {
				reps++
			}
		}

		switch {
		case isMate:
			next.Phase = PhaseFinished
			next.Result = "checkmate"
			next.WinnerSeat = seatIndex
			next.WinnerSeats = []int{seatIndex}
			next.IsTie = false
			next.Checkmates[seatIndex]++
			next.LastBanner = fmt.Sprintf("Checkmate! %s wins with %s.", next.Seats[seatIndex].DisplayName, san)
			events = append(events, EventCheckmate)
		case !nextInCheck && len(nextLegal) == 0:
			next.Phase = PhaseFinished
			next.Result = "stalemate"
			next.WinnerSeat = -1
			next.WinnerSeats = []int{0, 1}
			next.IsTie = true
			next.LastBanner = "Stalemate! The game is a draw."
			events = append(events, EventStalemate)
		case IsInsufficientMaterial(nb):
			next.Phase = PhaseFinished
			next.Result = "insufficient_material"
			next.WinnerSeat = -1
			next.WinnerSeats = []int{0, 1}
			next.IsTie = true
			next.LastBanner = "Draw by insufficient material."
		case reps >= 3:
			next.Phase = PhaseFinished
			next.Result = "threefold_repetition"
			next.WinnerSeat = -1
			next.WinnerSeats = []int{0, 1}
			next.IsTie = true
			next.LastBanner = "Draw by threefold repetition."
		case next.HalfMoveClock >= 100:
			next.Phase = PhaseFinished
			next.Result = "fifty_move"
			next.WinnerSeat = -1
			next.WinnerSeats = []int{0, 1}
			next.IsTie = true
			next.LastBanner = "Draw by 50-move rule."
		default:
			if nextInCheck {
				events = append(events, EventCheck)
				next.LastBanner = fmt.Sprintf("Check! %s (%s) to move.", next.Seats[next.Turn].DisplayName, sideName(nextSide))
			} else {
				next.LastBanner = fmt.Sprintf("%s — %s to move", san, next.Seats[next.Turn].DisplayName)
			}
		}
		return next, events, nil

	default:
		return nil, nil, fmt.Errorf("unknown chess action %q", act.Type)
	}
}

func sideName(side int) string {
	if side == SideWhite {
		return "White"
	}
	return "Black"
}

// SnapshotForSeat builds the public board snapshot for viewerSeat with non-nil slices.
func SnapshotForSeat(s *GameState, viewerSeat int) SeatSnapshot {
	legal := make([]Move, 0)
	if s.Phase == PhasePlaying {
		legal = GenerateLegalMoves(s.Board, s.CastlingRights, s.EnPassantSq, s.SideToMove)
		if legal == nil {
			legal = make([]Move, 0)
		}
	}
	capW := make([]string, len(s.CapturedByWhite))
	copy(capW, s.CapturedByWhite)
	capB := make([]string, len(s.CapturedByBlack))
	copy(capB, s.CapturedByBlack)
	log := make([]string, len(s.MoveLog))
	copy(log, s.MoveLog)
	return SeatSnapshot{
		Seed:              s.Seed,
		Options:           s.Options,
		Seats:             append([]cards.Seat(nil), s.Seats...),
		ViewerSeat:        viewerSeat,
		Board:             s.Board,
		WhiteSeat:         s.WhiteSeat,
		SideToMove:        s.SideToMove,
		Turn:              s.Turn,
		CastlingRights:    s.CastlingRights,
		EnPassantSq:       s.EnPassantSq,
		HalfMoveClock:     s.HalfMoveClock,
		FullMoveNumber:    s.FullMoveNumber,
		Phase:             s.Phase,
		Result:            s.Result,
		WinnerSeat:        s.WinnerSeat,
		WinnerSeats:       append([]int(nil), s.WinnerSeats...),
		IsTie:             s.IsTie,
		InCheck:           s.InCheck,
		CheckedKingSquare: s.CheckedKingSquare,
		LastMove:          s.LastMove,
		LegalMoves:        legal,
		CapturedByWhite:   capW,
		CapturedByBlack:   capB,
		MaterialAdvantage: s.MaterialAdvantage,
		MoveLog:           log,
		DrawOfferedBy:     s.DrawOfferedBy,
		Checkmates:        s.Checkmates,
		Promotions:        s.Promotions,
		Castles:           s.Castles,
		QueenCaptures:     s.QueenCaptures,
		MoveCount:         s.MoveCount,
		LastBanner:        s.LastBanner,
	}
}

// Summary returns the match result summary for stats recording.
func Summary(s *GameState) MatchSummary {
	return MatchSummary{
		WinnerSeat:    s.WinnerSeat,
		WinnerSeats:   append([]int(nil), s.WinnerSeats...),
		IsTie:         s.IsTie,
		Result:        s.Result,
		Checkmates:    s.Checkmates,
		Promotions:    s.Promotions,
		Castles:       s.Castles,
		QueenCaptures: s.QueenCaptures,
		MoveCount:     s.MoveCount,
	}
}
