package cards

import "fmt"

// SeatKind identifies whether a seat is controlled by a human or CPU player.
type SeatKind string

// Supported seat kinds.
const (
	SeatHuman SeatKind = "human"
	SeatCPU   SeatKind = "cpu"
)

// Expression represents the visual portrait expression of a CPU character.
type Expression string

// Supported CPU character expressions (D65).
const (
	ExprIdle        Expression = "idle"
	ExprThinking    Expression = "thinking"
	ExprHappy       Expression = "happy"
	ExprShocked     Expression = "shocked"
	ExprCelebrating Expression = "celebrating"
)

// Direction indicates turn progression around the table.
type Direction int

// Turn-order directions.
const (
	DirClockwise        Direction = 1
	DirCounterClockwise Direction = -1
)

// Seat holds authoritative state for one player seat at a card table.
// Hand is tagged json:"-" so hidden cards cannot leak via default JSON serialization.
type Seat struct {
	Index       int         `json:"index"`
	Kind        SeatKind    `json:"kind"`
	UserID      string      `json:"userId,omitempty"`
	CharacterID CharacterID `json:"characterId,omitempty"`
	DisplayName string      `json:"displayName"`
	Difficulty  Difficulty  `json:"difficulty,omitempty"`
	Connected   bool        `json:"connected"`
	Expression  Expression  `json:"expression"`
	Hand        []Card      `json:"-"`
}

// PublicSeatView exposes only non-secret information about a seat (card count, never cards).
type PublicSeatView struct {
	Index       int         `json:"index"`
	Kind        SeatKind    `json:"kind"`
	UserID      string      `json:"userId,omitempty"`
	CharacterID CharacterID `json:"characterId,omitempty"`
	DisplayName string      `json:"displayName"`
	Difficulty  Difficulty  `json:"difficulty,omitempty"`
	Connected   bool        `json:"connected"`
	Expression  Expression  `json:"expression"`
	CardCount   int         `json:"cardCount"`
}

// PrivateSeatView exposes a seat's public metadata plus its own hidden hand.
type PrivateSeatView struct {
	PublicSeatView
	Hand []Card `json:"hand"`
}

// PublicView returns the redacted public representation of s without hidden cards.
func (s Seat) PublicView() PublicSeatView {
	expr := s.Expression
	if expr == "" {
		expr = ExprIdle
	}
	return PublicSeatView{
		Index:       s.Index,
		Kind:        s.Kind,
		UserID:      s.UserID,
		CharacterID: s.CharacterID,
		DisplayName: s.DisplayName,
		Difficulty:  s.Difficulty,
		Connected:   s.Connected,
		Expression:  expr,
		CardCount:   len(s.Hand),
	}
}

// PrivateView returns s with a cloned copy of its Hand for the owning player only.
func (s Seat) PrivateView() PrivateSeatView {
	handCopy := make([]Card, len(s.Hand))
	copy(handCopy, s.Hand)
	return PrivateSeatView{
		PublicSeatView: s.PublicView(),
		Hand:           handCopy,
	}
}

// RedactSeats returns public views for every seat with all hidden hands stripped.
func RedactSeats(seats []Seat) []PublicSeatView {
	views := make([]PublicSeatView, len(seats))
	for i, s := range seats {
		views[i] = s.PublicView()
	}
	return views
}

// SeatSnapshot is a per-viewer table snapshot containing redacted opponent seats
// and only the viewer's own hidden hand.
type SeatSnapshot struct {
	ViewerSeat int              `json:"viewerSeat"`
	MyHand     []Card           `json:"myHand"`
	Seats      []PublicSeatView `json:"seats"`
}

// ViewForSeat constructs a hidden-hand-safe snapshot tailored for viewerSeat.
func ViewForSeat(seats []Seat, viewerSeat int) SeatSnapshot {
	public := RedactSeats(seats)
	var myHand []Card
	if viewerSeat >= 0 && viewerSeat < len(seats) {
		myHand = make([]Card, len(seats[viewerSeat].Hand))
		copy(myHand, seats[viewerSeat].Hand)
	} else {
		myHand = []Card{}
	}
	return SeatSnapshot{
		ViewerSeat: viewerSeat,
		MyHand:     myHand,
		Seats:      public,
	}
}

// TurnOrder tracks active seat rotation and direction for 2-to-4 player card tables.
type TurnOrder struct {
	NumSeats  int       `json:"numSeats"`
	Current   int       `json:"current"`
	Direction Direction `json:"direction"`
}

// NewTurnOrder initializes a TurnOrder for numSeats (must be in [2, 4]).
func NewTurnOrder(numSeats, startSeat int) (TurnOrder, error) {
	if numSeats < 2 || numSeats > 4 {
		return TurnOrder{}, fmt.Errorf("numSeats must be between 2 and 4 (got %d)", numSeats)
	}
	current := ((startSeat % numSeats) + numSeats) % numSeats
	return TurnOrder{
		NumSeats:  numSeats,
		Current:   current,
		Direction: DirClockwise,
	}, nil
}

// Next returns the seat index steps away in the current direction without mutating state.
func (t TurnOrder) Next(steps int) int {
	if t.NumSeats <= 0 {
		return 0
	}
	dir := int(t.Direction)
	if dir != 1 && dir != -1 {
		dir = 1
	}
	raw := (t.Current + steps*dir) % t.NumSeats
	if raw < 0 {
		raw += t.NumSeats
	}
	return raw
}

// Advance moves Current forward by 1 step in the active direction and returns it.
func (t *TurnOrder) Advance() int {
	t.Current = t.Next(1)
	return t.Current
}

// Skip advances Current by 2 steps (skipping the next player) and returns it.
func (t *TurnOrder) Skip() int {
	t.Current = t.Next(2)
	return t.Current
}

// Reverse flips turn direction between clockwise and counter-clockwise.
func (t *TurnOrder) Reverse() Direction {
	if t.Direction == DirCounterClockwise {
		t.Direction = DirClockwise
	} else {
		t.Direction = DirCounterClockwise
	}
	return t.Direction
}

// PartnerOf returns the 2v2 partner seat index for a 4-player table ((seat + 2) % 4).
// Returns (-1, false) for non-4-player tables or out-of-range seat indices.
func PartnerOf(numSeats, seatIndex int) (int, bool) {
	if numSeats != 4 || seatIndex < 0 || seatIndex >= 4 {
		return -1, false
	}
	return (seatIndex + 2) % 4, true
}
