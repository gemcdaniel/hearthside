package connectfour

import (
	"errors"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// Phase identifies the current state of a Connect Four match.
type Phase string

// Connect Four phases.
const (
	PhasePlaying  Phase = "playing"
	PhaseFinished Phase = "finished"
)

// BoardSize selects grid dimensions.
type BoardSize string

// Supported board sizes.
const (
	SizeStandard BoardSize = "standard" // 7x6
	SizeWide     BoardSize = "wide"     // 8x7
)

// ActionType enumerates Connect Four moves.
type ActionType string

// Supported action types.
const (
	ActionDrop ActionType = "drop"
)

// Cell identifies a row/col coordinate on the board (0-indexed from top-left).
type Cell struct {
	Row int `json:"row"`
	Col int `json:"col"`
}

// Options configures house rules for Connect Four.
type Options struct {
	BoardSize BoardSize `json:"boardSize,omitempty"`
	WinLength int       `json:"winLength,omitempty"`
}

// Action describes a player drop move.
type Action struct {
	Type ActionType `json:"type"`
	Col  int        `json:"col"`
}

// GameState is the complete authoritative state of a Connect Four match.
type GameState struct {
	Seed         uint64       `json:"seed"`
	Options      Options      `json:"options"`
	Seats        []cards.Seat `json:"seats"`
	Cols         int          `json:"cols"`
	Rows         int          `json:"rows"`
	Board        []int        `json:"board"` // row-major: 0 empty, 1 seat0, 2 seat1
	Turn         int          `json:"turn"`
	MoveCount    int          `json:"moveCount"`
	LastMove     *Cell        `json:"lastMove,omitempty"`
	WinningCells []Cell       `json:"winningCells"`
	Phase        Phase        `json:"phase"`
	WinnerSeat   int          `json:"winnerSeat"` // -1 if active or draw
	WinnerSeats  []int        `json:"winnerSeats,omitempty"`
	IsTie        bool         `json:"isTie,omitempty"`
	LastBanner   string       `json:"lastBanner,omitempty"`
	ActionSeq    int          `json:"actionSeq"`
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
	if g.Cols < 4 || g.Cols > 12 || g.Rows < 4 || g.Rows > 12 {
		return fmt.Errorf("invalid board dimensions %dx%d", g.Cols, g.Rows)
	}
	if len(g.Board) != g.Cols*g.Rows {
		return fmt.Errorf("board length %d does not match %dx%d", len(g.Board), g.Rows, g.Cols)
	}
	if g.Options.WinLength != 4 {
		return fmt.Errorf("invalid winLength %d", g.Options.WinLength)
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

// NewGame initializes a 2-player Connect Four match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) != 2 {
		return nil, fmt.Errorf("connectfour requires exactly 2 players, got %d", len(seats))
	}
	size := opts.BoardSize
	if size == "" {
		size = SizeStandard
	}
	var cols, rows int
	switch size {
	case SizeStandard:
		cols, rows = 7, 6
	case SizeWide:
		cols, rows = 8, 7
	default:
		return nil, fmt.Errorf("unsupported boardSize %q", size)
	}
	winLen := opts.WinLength
	if winLen == 0 {
		winLen = 4
	}
	if winLen != 4 {
		return nil, fmt.Errorf("unsupported winLength %d (must be 4)", winLen)
	}
	opts.BoardSize = size
	opts.WinLength = winLen

	seatsCopy := make([]cards.Seat, 2)
	copy(seatsCopy, seats)

	first := int(seed % 2)
	return &GameState{
		Seed:         seed,
		Options:      opts,
		Seats:        seatsCopy,
		Cols:         cols,
		Rows:         rows,
		Board:        make([]int, cols*rows),
		Turn:         first,
		WinningCells: []Cell{},
		Phase:        PhasePlaying,
		WinnerSeat:   -1,
		LastBanner:   fmt.Sprintf("%s goes first.", seatsCopy[first].DisplayName),
	}, nil
}

func (g *GameState) clone() *GameState {
	cp := *g
	cp.Seats = append([]cards.Seat(nil), g.Seats...)
	cp.Board = append([]int(nil), g.Board...)
	cp.WinningCells = append([]Cell{}, g.WinningCells...)
	cp.WinnerSeats = append([]int(nil), g.WinnerSeats...)
	if g.LastMove != nil {
		lm := *g.LastMove
		cp.LastMove = &lm
	}
	return &cp
}

func (g *GameState) cellAt(r, c int) int {
	return g.Board[r*g.Cols+c]
}

// LandingRow returns the lowest empty row in col, or -1 if col is out of range or full.
func (g *GameState) LandingRow(col int) int {
	if col < 0 || col >= g.Cols {
		return -1
	}
	for r := g.Rows - 1; r >= 0; r-- {
		if g.cellAt(r, col) == 0 {
			return r
		}
	}
	return -1
}

// LegalColumns returns all non-full column indices.
func (g *GameState) LegalColumns() []int {
	cols := make([]int, 0, g.Cols)
	for c := 0; c < g.Cols; c++ {
		if g.LandingRow(c) >= 0 {
			cols = append(cols, c)
		}
	}
	return cols
}

func findWinningLine(board []int, rows, cols, winLen, row, col, piece int) []Cell {
	dirs := [][2]int{{0, 1}, {1, 0}, {1, 1}, {1, -1}}
	for _, d := range dirs {
		dr, dc := d[0], d[1]
		line := []Cell{{Row: row, Col: col}}
		for step := 1; step < winLen; step++ {
			r, c := row+dr*step, col+dc*step
			if r < 0 || r >= rows || c < 0 || c >= cols || board[r*cols+c] != piece {
				break
			}
			line = append(line, Cell{Row: r, Col: c})
		}
		for step := 1; step < winLen; step++ {
			r, c := row-dr*step, col-dc*step
			if r < 0 || r >= rows || c < 0 || c >= cols || board[r*cols+c] != piece {
				break
			}
			line = append([]Cell{{Row: r, Col: c}}, line...)
		}
		if len(line) >= winLen {
			return line
		}
	}
	return nil
}

// ApplyAction validates and applies a disc drop for seatIndex.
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
	if act.Type != ActionDrop {
		return nil, nil, fmt.Errorf("unsupported action type %q", act.Type)
	}
	row := state.LandingRow(act.Col)
	if row < 0 {
		return nil, nil, fmt.Errorf("column %d is invalid or full", act.Col)
	}

	g := state.clone()
	g.ActionSeq++
	piece := seatIndex + 1
	oppPiece := (1 - seatIndex) + 1

	// Detect whether this drop blocks an opponent's immediate winning move here.
	oppWouldWin := len(findWinningLine(g.Board, g.Rows, g.Cols, g.Options.WinLength, row, act.Col, oppPiece)) >= g.Options.WinLength

	g.Board[row*g.Cols+act.Col] = piece
	g.MoveCount++
	g.LastMove = &Cell{Row: row, Col: act.Col}
	events := make([]cards.BanterEvent, 0, 2)

	if line := findWinningLine(g.Board, g.Rows, g.Cols, g.Options.WinLength, row, act.Col, piece); len(line) >= g.Options.WinLength {
		g.WinningCells = line
		g.Phase = PhaseFinished
		g.WinnerSeat = seatIndex
		g.WinnerSeats = []int{seatIndex}
		g.IsTie = false
		g.LastBanner = fmt.Sprintf("%s connects four and wins!", g.Seats[seatIndex].DisplayName)
		events = append(events, cards.EventFourInARow)
		return g, events, nil
	}

	if g.MoveCount >= g.Cols*g.Rows {
		g.Phase = PhaseFinished
		g.WinnerSeat = -1
		g.WinnerSeats = []int{0, 1}
		g.IsTie = true
		g.LastBanner = "Board full — it's a draw!"
		return g, events, nil
	}

	if oppWouldWin {
		events = append(events, cards.EventNearWinBlock)
	}
	g.Turn = 1 - seatIndex
	g.LastBanner = fmt.Sprintf("%s's turn.", g.Seats[g.Turn].DisplayName)
	return g, events, nil
}

// SeatSnapshot is the public board state delivered to viewerSeat.
type SeatSnapshot struct {
	Phase        Phase        `json:"phase"`
	Options      Options      `json:"options"`
	Seats        []cards.Seat `json:"seats"`
	ViewerSeat   int          `json:"viewerSeat"`
	Cols         int          `json:"cols"`
	Rows         int          `json:"rows"`
	Board        []int        `json:"board"`
	Turn         int          `json:"turn"`
	MoveCount    int          `json:"moveCount"`
	LastMove     *Cell        `json:"lastMove,omitempty"`
	WinningCells []Cell       `json:"winningCells"`
	WinnerSeat   int          `json:"winnerSeat"`
	WinnerSeats  []int        `json:"winnerSeats,omitempty"`
	IsTie        bool         `json:"isTie,omitempty"`
	LastBanner   string       `json:"lastBanner,omitempty"`
}

// SnapshotForSeat returns a copy of the public Connect Four board snapshot.
func SnapshotForSeat(g *GameState, viewerSeat int) SeatSnapshot {
	if err := validateState(g); err != nil {
		return SeatSnapshot{ViewerSeat: viewerSeat, WinnerSeat: -1, WinningCells: []Cell{}, Board: []int{}}
	}
	winCells := make([]Cell, len(g.WinningCells))
	copy(winCells, g.WinningCells)
	var lm *Cell
	if g.LastMove != nil {
		c := *g.LastMove
		lm = &c
	}
	return SeatSnapshot{
		Phase:        g.Phase,
		Options:      g.Options,
		Seats:        append([]cards.Seat(nil), g.Seats...),
		ViewerSeat:   viewerSeat,
		Cols:         g.Cols,
		Rows:         g.Rows,
		Board:        append([]int(nil), g.Board...),
		Turn:         g.Turn,
		MoveCount:    g.MoveCount,
		LastMove:     lm,
		WinningCells: winCells,
		WinnerSeat:   g.WinnerSeat,
		WinnerSeats:  append([]int(nil), g.WinnerSeats...),
		IsTie:        g.IsTie,
		LastBanner:   g.LastBanner,
	}
}

// MatchSummary is emitted when a Connect Four match finishes.
type MatchSummary struct {
	WinnerSeat  int   `json:"winnerSeat"`
	WinnerSeats []int `json:"winnerSeats"`
	IsTie       bool  `json:"isTie"`
	MoveCount   int   `json:"moveCount"`
}

// Summary returns the final public summary for g.
func Summary(g *GameState) MatchSummary {
	if g == nil {
		return MatchSummary{WinnerSeat: -1}
	}
	return MatchSummary{
		WinnerSeat:  g.WinnerSeat,
		WinnerSeats: append([]int(nil), g.WinnerSeats...),
		IsTie:       g.IsTie,
		MoveCount:   g.MoveCount,
	}
}
