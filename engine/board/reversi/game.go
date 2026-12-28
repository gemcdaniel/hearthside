package reversi

import (
	"encoding/json"
	"errors"
	"fmt"
	"sort"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// Phase identifies the current state of a Reversi match.
type Phase string

// Reversi phases.
const (
	PhasePlaying  Phase = "playing"
	PhaseFinished Phase = "finished"
)

// OpeningStyle chooses the initial 4-disc center arrangement.
type OpeningStyle string

// Supported opening styles.
const (
	OpeningCross    OpeningStyle = "cross"
	OpeningParallel OpeningStyle = "parallel"
)

// Board dimensions and disc encoding.
const (
	BoardSize = 8
	Empty     = 0
	DarkDisc  = 1 // seat 0
	LightDisc = 2 // seat 1
)

// Cell identifies a row/col coordinate on the 8x8 board.
type Cell struct {
	Row int `json:"row"`
	Col int `json:"col"`
}

// Options configures house rules for Reversi.
type Options struct {
	OpeningStyle OpeningStyle `json:"openingStyle,omitempty"`
	ShowHints    bool         `json:"showHints"`
	hintsSet     bool
}

// UnmarshalJSON preserves an explicit showHints: false while defaulting omitted to true.
func (o *Options) UnmarshalJSON(data []byte) error {
	var raw struct {
		OpeningStyle OpeningStyle `json:"openingStyle"`
		ShowHints    *bool        `json:"showHints"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	o.OpeningStyle = raw.OpeningStyle
	o.hintsSet = true
	if raw.ShowHints != nil {
		o.ShowHints = *raw.ShowHints
	} else {
		o.ShowHints = true
	}
	return nil
}

// Action describes a Reversi disc placement.
type Action struct {
	Type string `json:"type"`
	Row  int    `json:"row"`
	Col  int    `json:"col"`
}

// GameState is the complete authoritative state of a Reversi match.
type GameState struct {
	Seed           uint64       `json:"seed"`
	Options        Options      `json:"options"`
	Seats          []cards.Seat `json:"seats"`
	Board          []int        `json:"board"` // 64 ints
	Turn           int          `json:"turn"`
	MoveCount      int          `json:"moveCount"`
	DiscCounts     []int        `json:"discCounts"` // [dark, light]
	CornersTaken   []int        `json:"cornersTaken"`
	BigFlips       []int        `json:"bigFlips"` // moves flipping >= 5 discs
	LastMove       *Cell        `json:"lastMove,omitempty"`
	LastFlipped    []Cell       `json:"lastFlipped"`
	LastTurnPassed bool         `json:"lastTurnPassed,omitempty"`
	PassedSeat     int          `json:"passedSeat"` // -1 if none
	Phase          Phase        `json:"phase"`
	WinnerSeat     int          `json:"winnerSeat"` // -1 if active or tie
	WinnerSeats    []int        `json:"winnerSeats,omitempty"`
	IsTie          bool         `json:"isTie,omitempty"`
	LastBanner     string       `json:"lastBanner,omitempty"`
	ActionSeq      int          `json:"actionSeq"`
}

func validateState(g *GameState) error {
	if g == nil {
		return errors.New("nil game state")
	}
	if len(g.Seats) != 2 {
		return fmt.Errorf("invalid seat count %d", len(g.Seats))
	}
	if g.Turn != 0 && g.Turn != 1 {
		return fmt.Errorf("invalid turn %d", g.Turn)
	}
	if len(g.Board) != BoardSize*BoardSize {
		return fmt.Errorf("invalid board length %d", len(g.Board))
	}
	if len(g.DiscCounts) != 2 || len(g.CornersTaken) != 2 || len(g.BigFlips) != 2 {
		return errors.New("state stat slice length mismatch")
	}
	return nil
}

// ActiveSeat implements cardrooms.GameState.
func (g *GameState) ActiveSeat() int {
	return g.Turn
}

// SyncSeat implements cardrooms.SeatSyncGameState.
func (g *GameState) SyncSeat(seatIndex int, seat cards.Seat) {
	if seatIndex >= 0 && seatIndex < len(g.Seats) {
		g.Seats[seatIndex] = seat
	}
}

var allDirs = [][2]int{
	{-1, -1}, {-1, 0}, {-1, 1},
	{0, -1}, {0, 1},
	{1, -1}, {1, 0}, {1, 1},
}

func inBounds(r, c int) bool {
	return r >= 0 && r < BoardSize && c >= 0 && c < BoardSize
}

func isCorner(r, c int) bool {
	return (r == 0 || r == BoardSize-1) && (c == 0 || c == BoardSize-1)
}

func countDiscs(board []int) []int {
	counts := []int{0, 0}
	for _, v := range board {
		switch v {
		case DarkDisc:
			counts[0]++
		case LightDisc:
			counts[1]++
		}
	}
	return counts
}

// NewGame initializes a standard 8x8 Reversi match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) != 2 {
		return nil, fmt.Errorf("reversi requires exactly 2 players, got %d", len(seats))
	}
	if opts.OpeningStyle == "" {
		opts.OpeningStyle = OpeningCross
	}
	if opts.OpeningStyle != OpeningCross && opts.OpeningStyle != OpeningParallel {
		return nil, fmt.Errorf("unsupported openingStyle %q", opts.OpeningStyle)
	}
	if !opts.hintsSet && !opts.ShowHints {
		opts.ShowHints = true
	}

	board := make([]int, BoardSize*BoardSize)
	if opts.OpeningStyle == OpeningParallel {
		board[3*8+3] = DarkDisc
		board[3*8+4] = DarkDisc
		board[4*8+3] = LightDisc
		board[4*8+4] = LightDisc
	} else {
		// Classic diagonal cross opening.
		board[3*8+3] = LightDisc
		board[3*8+4] = DarkDisc
		board[4*8+3] = DarkDisc
		board[4*8+4] = LightDisc
	}

	seatsCopy := make([]cards.Seat, 2)
	copy(seatsCopy, seats)

	return &GameState{
		Seed:         seed,
		Options:      opts,
		Seats:        seatsCopy,
		Board:        board,
		Turn:         0, // Dark moves first
		DiscCounts:   []int{2, 2},
		CornersTaken: []int{0, 0},
		BigFlips:     []int{0, 0},
		LastFlipped:  []Cell{},
		PassedSeat:   -1,
		Phase:        PhasePlaying,
		WinnerSeat:   -1,
		LastBanner:   fmt.Sprintf("%s (Dark) moves first.", seatsCopy[0].DisplayName),
	}, nil
}

func (g *GameState) clone() *GameState {
	cp := *g
	cp.Seats = append([]cards.Seat(nil), g.Seats...)
	cp.Board = append([]int(nil), g.Board...)
	cp.DiscCounts = append([]int(nil), g.DiscCounts...)
	cp.CornersTaken = append([]int(nil), g.CornersTaken...)
	cp.BigFlips = append([]int(nil), g.BigFlips...)
	cp.LastFlipped = append([]Cell{}, g.LastFlipped...)
	cp.WinnerSeats = append([]int(nil), g.WinnerSeats...)
	if g.LastMove != nil {
		lm := *g.LastMove
		cp.LastMove = &lm
	}
	return &cp
}

// FlipsForMove returns all opponent disc coordinates flipped if seatIndex places at (row, col).
func FlipsForMove(board []int, seatIndex, row, col int) []Cell {
	if !inBounds(row, col) || board[row*BoardSize+col] != Empty {
		return nil
	}
	piece := seatIndex + 1
	opp := (1 - seatIndex) + 1
	flipped := make([]Cell, 0, 8)
	for _, d := range allDirs {
		dr, dc := d[0], d[1]
		r, c := row+dr, col+dc
		line := make([]Cell, 0, 6)
		for inBounds(r, c) && board[r*BoardSize+c] == opp {
			line = append(line, Cell{Row: r, Col: c})
			r += dr
			c += dc
		}
		if len(line) > 0 && inBounds(r, c) && board[r*BoardSize+c] == piece {
			flipped = append(flipped, line...)
		}
	}
	if len(flipped) == 0 {
		return nil
	}
	sort.Slice(flipped, func(i, j int) bool {
		di := maxAbs(flipped[i].Row-row, flipped[i].Col-col)
		dj := maxAbs(flipped[j].Row-row, flipped[j].Col-col)
		return di < dj
	})
	return flipped
}

func maxAbs(a, b int) int {
	if a < 0 {
		a = -a
	}
	if b < 0 {
		b = -b
	}
	if a > b {
		return a
	}
	return b
}

// LegalMoves returns all legal placement coordinates for seatIndex.
func LegalMoves(board []int, seatIndex int) []Cell {
	moves := make([]Cell, 0, 16)
	for r := 0; r < BoardSize; r++ {
		for c := 0; c < BoardSize; c++ {
			if len(FlipsForMove(board, seatIndex, r, c)) > 0 {
				moves = append(moves, Cell{Row: r, Col: c})
			}
		}
	}
	return moves
}

func applyMoveToBoard(board []int, seatIndex, row, col int, flips []Cell) []int {
	next := append([]int(nil), board...)
	piece := seatIndex + 1
	next[row*BoardSize+col] = piece
	for _, cell := range flips {
		next[cell.Row*BoardSize+cell.Col] = piece
	}
	return next
}

// ApplyAction validates and applies a Reversi disc placement for seatIndex.
func ApplyAction(state *GameState, seatIndex int, act Action) (*GameState, []cards.BanterEvent, error) {
	if err := validateState(state); err != nil {
		return nil, nil, err
	}
	if state.Phase != PhasePlaying {
		return nil, nil, errors.New("game is already finished")
	}
	if seatIndex != state.Turn {
		return nil, nil, errors.New("not your turn")
	}
	if act.Type != "place" {
		return nil, nil, fmt.Errorf("unsupported action type %q", act.Type)
	}
	flips := FlipsForMove(state.Board, seatIndex, act.Row, act.Col)
	if len(flips) == 0 {
		return nil, nil, fmt.Errorf("illegal reversi move at (%d,%d)", act.Row, act.Col)
	}

	g := state.clone()
	g.ActionSeq++
	g.Board = applyMoveToBoard(g.Board, seatIndex, act.Row, act.Col, flips)
	g.MoveCount++
	g.DiscCounts = countDiscs(g.Board)
	g.LastMove = &Cell{Row: act.Row, Col: act.Col}
	g.LastFlipped = flips
	g.LastTurnPassed = false
	g.PassedSeat = -1
	events := make([]cards.BanterEvent, 0, 2)

	if isCorner(act.Row, act.Col) {
		g.CornersTaken[seatIndex]++
		events = append(events, cards.EventReversiCorner)
	}
	if len(flips) >= 5 {
		g.BigFlips[seatIndex]++
		events = append(events, cards.EventReversiBigFlip)
	}

	opp := 1 - seatIndex
	oppMoves := LegalMoves(g.Board, opp)
	if len(oppMoves) > 0 {
		g.Turn = opp
		g.LastBanner = fmt.Sprintf("%s flipped %d. %s's turn.", g.Seats[seatIndex].DisplayName, len(flips), g.Seats[opp].DisplayName)
		return g, events, nil
	}

	// Opponent has no moves -> check if current player can go again or game ends.
	myMoves := LegalMoves(g.Board, seatIndex)
	if len(myMoves) > 0 {
		g.Turn = seatIndex
		g.LastTurnPassed = true
		g.PassedSeat = opp
		events = append(events, cards.EventForcedPass)
		g.LastBanner = fmt.Sprintf("%s has no moves — turn passed back to %s!", g.Seats[opp].DisplayName, g.Seats[seatIndex].DisplayName)
		return g, events, nil
	}

	// Neither player has moves (or board full) -> end game!
	g.Phase = PhaseFinished
	dark, light := g.DiscCounts[0], g.DiscCounts[1]
	if dark > light {
		g.WinnerSeat = 0
		g.WinnerSeats = []int{0}
		g.IsTie = false
		g.LastBanner = fmt.Sprintf("%s wins %d–%d!", g.Seats[0].DisplayName, dark, light)
		events = append(events, cards.EventWinRound)
	} else if light > dark {
		g.WinnerSeat = 1
		g.WinnerSeats = []int{1}
		g.IsTie = false
		g.LastBanner = fmt.Sprintf("%s wins %d–%d!", g.Seats[1].DisplayName, light, dark)
		events = append(events, cards.EventWinRound)
	} else {
		g.WinnerSeat = -1
		g.WinnerSeats = []int{0, 1}
		g.IsTie = true
		g.LastBanner = fmt.Sprintf("Tie game %d–%d!", dark, light)
	}
	return g, events, nil
}

// SeatSnapshot is the public Reversi view delivered to viewerSeat.
type SeatSnapshot struct {
	Phase          Phase        `json:"phase"`
	Options        Options      `json:"options"`
	Seats          []cards.Seat `json:"seats"`
	ViewerSeat     int          `json:"viewerSeat"`
	Board          []int        `json:"board"`
	Turn           int          `json:"turn"`
	MoveCount      int          `json:"moveCount"`
	DiscCounts     []int        `json:"discCounts"`
	CornersTaken   []int        `json:"cornersTaken"`
	BigFlips       []int        `json:"bigFlips"`
	LegalMoves     []Cell       `json:"legalMoves"`
	LastMove       *Cell        `json:"lastMove,omitempty"`
	LastFlipped    []Cell       `json:"lastFlipped"`
	LastTurnPassed bool         `json:"lastTurnPassed,omitempty"`
	PassedSeat     int          `json:"passedSeat"`
	WinnerSeat     int          `json:"winnerSeat"`
	WinnerSeats    []int        `json:"winnerSeats,omitempty"`
	IsTie          bool         `json:"isTie,omitempty"`
	LastBanner     string       `json:"lastBanner,omitempty"`
}

// SnapshotForSeat returns the Reversi board snapshot for viewerSeat.
func SnapshotForSeat(g *GameState, viewerSeat int) SeatSnapshot {
	if err := validateState(g); err != nil {
		return SeatSnapshot{ViewerSeat: viewerSeat, WinnerSeat: -1, PassedSeat: -1, Board: []int{}, LegalMoves: []Cell{}, LastFlipped: []Cell{}}
	}
	legal := []Cell{}
	if g.Phase == PhasePlaying && g.Turn == viewerSeat {
		legal = LegalMoves(g.Board, viewerSeat)
	}
	var lm *Cell
	if g.LastMove != nil {
		c := *g.LastMove
		lm = &c
	}
	flips := make([]Cell, len(g.LastFlipped))
	copy(flips, g.LastFlipped)
	return SeatSnapshot{
		Phase:          g.Phase,
		Options:        g.Options,
		Seats:          append([]cards.Seat(nil), g.Seats...),
		ViewerSeat:     viewerSeat,
		Board:          append([]int(nil), g.Board...),
		Turn:           g.Turn,
		MoveCount:      g.MoveCount,
		DiscCounts:     append([]int(nil), g.DiscCounts...),
		CornersTaken:   append([]int(nil), g.CornersTaken...),
		BigFlips:       append([]int(nil), g.BigFlips...),
		LegalMoves:     legal,
		LastMove:       lm,
		LastFlipped:    flips,
		LastTurnPassed: g.LastTurnPassed,
		PassedSeat:     g.PassedSeat,
		WinnerSeat:     g.WinnerSeat,
		WinnerSeats:    append([]int(nil), g.WinnerSeats...),
		IsTie:          g.IsTie,
		LastBanner:     g.LastBanner,
	}
}

// MatchSummary is emitted once a Reversi match ends.
type MatchSummary struct {
	WinnerSeat   int   `json:"winnerSeat"`
	WinnerSeats  []int `json:"winnerSeats"`
	IsTie        bool  `json:"isTie"`
	DiscCounts   []int `json:"discCounts"`
	CornersTaken []int `json:"cornersTaken"`
	BigFlips     []int `json:"bigFlips"`
}

// Summary returns the final public summary for g.
func Summary(g *GameState) MatchSummary {
	if g == nil {
		return MatchSummary{WinnerSeat: -1}
	}
	return MatchSummary{
		WinnerSeat:   g.WinnerSeat,
		WinnerSeats:  append([]int(nil), g.WinnerSeats...),
		IsTie:        g.IsTie,
		DiscCounts:   append([]int(nil), g.DiscCounts...),
		CornersTaken: append([]int(nil), g.CornersTaken...),
		BigFlips:     append([]int(nil), g.BigFlips...),
	}
}
