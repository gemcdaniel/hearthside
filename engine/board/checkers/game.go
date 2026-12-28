package checkers

import (
	"encoding/json"
	"errors"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// Phase identifies the current state of a Checkers match.
type Phase string

// Checkers phases.
const (
	PhasePlaying  Phase = "playing"
	PhaseFinished Phase = "finished"
)

// Piece values stored in the 8x8 board (row-major).
const (
	Empty     = 0
	RedMan    = 1 // seat 0
	RedKing   = 2 // seat 0
	BlackMan  = 3 // seat 1 (charcoal)
	BlackKing = 4 // seat 1 (charcoal)
)

// Board dimensions and draw-rule limits.
const (
	BoardSize         = 8
	MaxHalfMovesNoCap = 80 // 40 full moves without capture -> draw
)

// Cell identifies a row/col coordinate on the 8x8 board.
type Cell struct {
	Row int `json:"row"`
	Col int `json:"col"`
}

// Move represents a complete legal turn (single step, single jump, or multi-jump chain).
type Move struct {
	Path     []Cell `json:"path"`
	Captured []Cell `json:"captured"`
	Promotes bool   `json:"promotes"`
}

// Action describes a player move (matching one legal Move path).
type Action struct {
	Type string `json:"type"`
	Path []Cell `json:"path"`
}

// Options configures house rules for Checkers.
type Options struct {
	ForcedJump  bool `json:"forcedJump"`
	FlyingKings bool `json:"flyingKings,omitempty"`
	forcedSet   bool
}

// UnmarshalJSON preserves an explicit forcedJump: false while defaulting omitted to true.
func (o *Options) UnmarshalJSON(data []byte) error {
	var raw struct {
		ForcedJump  *bool `json:"forcedJump"`
		FlyingKings bool  `json:"flyingKings"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	o.forcedSet = true
	if raw.ForcedJump != nil {
		o.ForcedJump = *raw.ForcedJump
	} else {
		o.ForcedJump = true
	}
	o.FlyingKings = raw.FlyingKings
	return nil
}

// GameState is the complete authoritative state of a Checkers match.
type GameState struct {
	Seed           uint64       `json:"seed"`
	Options        Options      `json:"options"`
	Seats          []cards.Seat `json:"seats"`
	Board          []int        `json:"board"` // 64 ints
	Turn           int          `json:"turn"`
	MoveCount      int          `json:"moveCount"`
	HalfMovesNoCap int          `json:"halfMovesNoCap"`
	CapturedCount  []int        `json:"capturedCount"` // [seat0Captured, seat1Captured]
	KingsCrowned   []int        `json:"kingsCrowned"`
	MultiJumps     []int        `json:"multiJumps"`
	LastMove       *Move        `json:"lastMove,omitempty"`
	Phase          Phase        `json:"phase"`
	WinnerSeat     int          `json:"winnerSeat"` // -1 if active or draw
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
	if len(g.CapturedCount) != 2 || len(g.KingsCrowned) != 2 || len(g.MultiJumps) != 2 {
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

func pieceOwner(p int) int {
	switch p {
	case RedMan, RedKing:
		return 0
	case BlackMan, BlackKing:
		return 1
	default:
		return -1
	}
}

func isKing(p int) bool {
	return p == RedKing || p == BlackKing
}

func inBounds(r, c int) bool {
	return r >= 0 && r < BoardSize && c >= 0 && c < BoardSize
}

func isPromotionRow(seat, row int) bool {
	return (seat == 0 && row == 0) || (seat == 1 && row == BoardSize-1)
}

func forwardDirs(seat int) [][2]int {
	if seat == 0 {
		return [][2]int{{-1, -1}, {-1, 1}}
	}
	return [][2]int{{1, -1}, {1, 1}}
}

func allDiagDirs() [][2]int {
	return [][2]int{{-1, -1}, {-1, 1}, {1, -1}, {1, 1}}
}

// NewGame initializes a standard 8x8 Checkers match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) != 2 {
		return nil, fmt.Errorf("checkers requires exactly 2 players, got %d", len(seats))
	}
	if !opts.forcedSet && !opts.ForcedJump {
		opts.ForcedJump = true
	}
	board := make([]int, BoardSize*BoardSize)
	for r := 0; r < 3; r++ {
		for c := 0; c < BoardSize; c++ {
			if (r+c)%2 == 1 {
				board[r*BoardSize+c] = BlackMan
			}
		}
	}
	for r := 5; r < 8; r++ {
		for c := 0; c < BoardSize; c++ {
			if (r+c)%2 == 1 {
				board[r*BoardSize+c] = RedMan
			}
		}
	}
	seatsCopy := make([]cards.Seat, 2)
	copy(seatsCopy, seats)

	return &GameState{
		Seed:          seed,
		Options:       opts,
		Seats:         seatsCopy,
		Board:         board,
		Turn:          0, // Red moves first
		CapturedCount: []int{0, 0},
		KingsCrowned:  []int{0, 0},
		MultiJumps:    []int{0, 0},
		Phase:         PhasePlaying,
		WinnerSeat:    -1,
		LastBanner:    fmt.Sprintf("%s (Red) moves first.", seatsCopy[0].DisplayName),
	}, nil
}

func (g *GameState) clone() *GameState {
	cp := *g
	cp.Seats = append([]cards.Seat(nil), g.Seats...)
	cp.Board = append([]int(nil), g.Board...)
	cp.CapturedCount = append([]int(nil), g.CapturedCount...)
	cp.KingsCrowned = append([]int(nil), g.KingsCrowned...)
	cp.MultiJumps = append([]int(nil), g.MultiJumps...)
	cp.WinnerSeats = append([]int(nil), g.WinnerSeats...)
	if g.LastMove != nil {
		lm := Move{
			Path:     append([]Cell(nil), g.LastMove.Path...),
			Captured: append([]Cell(nil), g.LastMove.Captured...),
			Promotes: g.LastMove.Promotes,
		}
		cp.LastMove = &lm
	}
	return &cp
}

// LegalMoves returns all legal Move paths for seatIndex under opts.
func LegalMoves(board []int, seatIndex int, opts Options) []Move {
	jumps := make([]Move, 0)
	steps := make([]Move, 0)
	for r := 0; r < BoardSize; r++ {
		for c := 0; c < BoardSize; c++ {
			p := board[r*BoardSize+c]
			if pieceOwner(p) != seatIndex {
				continue
			}
			pieceJumps := findJumpChains(board, r, c, p, seatIndex, opts.FlyingKings, map[Cell]bool{}, []Cell{{Row: r, Col: c}}, nil)
			jumps = append(jumps, pieceJumps...)
			if len(jumps) == 0 || !opts.ForcedJump {
				pieceSteps := findSimpleMoves(board, r, c, p, seatIndex, opts.FlyingKings)
				steps = append(steps, pieceSteps...)
			}
		}
	}
	if opts.ForcedJump && len(jumps) > 0 {
		return jumps
	}
	out := make([]Move, 0, len(jumps)+len(steps))
	out = append(out, jumps...)
	out = append(out, steps...)
	return out
}

func findSimpleMoves(board []int, r, c, p, seat int, flyingKings bool) []Move {
	dirs := forwardDirs(seat)
	king := isKing(p)
	if king {
		dirs = allDiagDirs()
	}
	out := make([]Move, 0, 4)
	for _, d := range dirs {
		dr, dc := d[0], d[1]
		if king && flyingKings {
			for step := 1; step < BoardSize; step++ {
				nr, nc := r+dr*step, c+dc*step
				if !inBounds(nr, nc) || board[nr*BoardSize+nc] != Empty {
					break
				}
				out = append(out, Move{
					Path:     []Cell{{Row: r, Col: c}, {Row: nr, Col: nc}},
					Captured: []Cell{},
					Promotes: false,
				})
			}
		} else {
			nr, nc := r+dr, c+dc
			if inBounds(nr, nc) && board[nr*BoardSize+nc] == Empty {
				out = append(out, Move{
					Path:     []Cell{{Row: r, Col: c}, {Row: nr, Col: nc}},
					Captured: []Cell{},
					Promotes: !king && isPromotionRow(seat, nr),
				})
			}
		}
	}
	return out
}

func findJumpChains(
	board []int,
	r, c, p, seat int,
	flyingKings bool,
	jumped map[Cell]bool,
	path []Cell,
	captured []Cell,
) []Move {
	king := isKing(p)
	dirs := forwardDirs(seat)
	if king {
		dirs = allDiagDirs()
	}
	opp := 1 - seat
	results := make([]Move, 0)

	for _, d := range dirs {
		dr, dc := d[0], d[1]
		if king && flyingKings {
			enemyCell := Cell{-1, -1}
			for dist := 1; dist < BoardSize; dist++ {
				mr, mc := r+dr*dist, c+dc*dist
				if !inBounds(mr, mc) {
					break
				}
				mp := board[mr*BoardSize+mc]
				if mp == Empty {
					continue
				}
				if pieceOwner(mp) == opp && !jumped[Cell{Row: mr, Col: mc}] {
					enemyCell = Cell{Row: mr, Col: mc}
				}
				break
			}
			if enemyCell.Row < 0 {
				continue
			}
			var continuing []Move
			var stops []Move
			for landDist := 1; landDist < BoardSize; landDist++ {
				lr, lc := enemyCell.Row+dr*landDist, enemyCell.Col+dc*landDist
				if !inBounds(lr, lc) || (board[lr*BoardSize+lc] != Empty && (lr != path[0].Row || lc != path[0].Col)) {
					break
				}
				nextBoard := append([]int(nil), board...)
				nextBoard[r*BoardSize+c] = Empty
				nextBoard[lr*BoardSize+lc] = p
				nextJumped := copyCellSet(jumped)
				nextJumped[enemyCell] = true
				nextPath := append(append([]Cell(nil), path...), Cell{Row: lr, Col: lc})
				nextCap := append(append([]Cell(nil), captured...), enemyCell)
				sub := findJumpChains(nextBoard, lr, lc, p, seat, flyingKings, nextJumped, nextPath, nextCap)
				if len(sub) == 0 {
					stops = append(stops, Move{Path: nextPath, Captured: nextCap, Promotes: false})
				} else {
					continuing = append(continuing, sub...)
				}
			}
			if len(continuing) > 0 {
				results = append(results, continuing...)
			} else {
				results = append(results, stops...)
			}
		} else {
			mr, mc := r+dr, c+dc
			lr, lc := r+dr*2, c+dc*2
			if !inBounds(lr, lc) {
				continue
			}
			enemy := Cell{Row: mr, Col: mc}
			if pieceOwner(board[mr*BoardSize+mc]) != opp || jumped[enemy] {
				continue
			}
			if board[lr*BoardSize+lc] != Empty && (lr != path[0].Row || lc != path[0].Col) {
				continue
			}
			nextPath := append(append([]Cell(nil), path...), Cell{Row: lr, Col: lc})
			nextCap := append(append([]Cell(nil), captured...), enemy)
			promotesNow := !king && isPromotionRow(seat, lr)
			if promotesNow {
				// Standard American Checkers: reaching back rank promotes and immediately ends the turn.
				results = append(results, Move{Path: nextPath, Captured: nextCap, Promotes: true})
				continue
			}
			nextBoard := append([]int(nil), board...)
			nextBoard[r*BoardSize+c] = Empty
			nextBoard[lr*BoardSize+lc] = p
			nextJumped := copyCellSet(jumped)
			nextJumped[enemy] = true
			sub := findJumpChains(nextBoard, lr, lc, p, seat, flyingKings, nextJumped, nextPath, nextCap)
			if len(sub) == 0 {
				results = append(results, Move{Path: nextPath, Captured: nextCap, Promotes: false})
			} else {
				results = append(results, sub...)
			}
		}
	}
	return results
}

func copyCellSet(src map[Cell]bool) map[Cell]bool {
	out := make(map[Cell]bool, len(src)+1)
	for k, v := range src {
		out[k] = v
	}
	return out
}

func pathsEqual(a, b []Cell) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func applyMoveToBoard(board []int, seat int, mv Move) []int {
	next := append([]int(nil), board...)
	start := mv.Path[0]
	end := mv.Path[len(mv.Path)-1]
	p := next[start.Row*BoardSize+start.Col]
	next[start.Row*BoardSize+start.Col] = Empty
	for _, capCell := range mv.Captured {
		next[capCell.Row*BoardSize+capCell.Col] = Empty
	}
	if mv.Promotes {
		if seat == 0 {
			p = RedKing
		} else {
			p = BlackKing
		}
	}
	next[end.Row*BoardSize+end.Col] = p
	return next
}

// ApplyAction validates and applies a Checkers move path for seatIndex.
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
	if act.Type != "move" {
		return nil, nil, fmt.Errorf("unsupported action type %q", act.Type)
	}
	legal := LegalMoves(state.Board, seatIndex, state.Options)
	var chosen *Move
	for i := range legal {
		if pathsEqual(legal[i].Path, act.Path) {
			chosen = &legal[i]
			break
		}
	}
	if chosen == nil {
		return nil, nil, errors.New("illegal checkers move")
	}

	g := state.clone()
	g.ActionSeq++
	movedPiece := state.Board[chosen.Path[0].Row*BoardSize+chosen.Path[0].Col]
	g.Board = applyMoveToBoard(g.Board, seatIndex, *chosen)
	g.MoveCount++
	lm := Move{
		Path:     append([]Cell(nil), chosen.Path...),
		Captured: append([]Cell(nil), chosen.Captured...),
		Promotes: chosen.Promotes,
	}
	g.LastMove = &lm
	events := make([]cards.BanterEvent, 0, 2)

	if len(chosen.Captured) > 0 {
		g.HalfMovesNoCap = 0
		g.CapturedCount[seatIndex] += len(chosen.Captured)
		if len(chosen.Captured) >= 2 {
			g.MultiJumps[seatIndex]++
			events = append(events, cards.EventMultiJump)
		}
	} else if !isKing(movedPiece) {
		g.HalfMovesNoCap = 0
	} else {
		g.HalfMovesNoCap++
	}
	if chosen.Promotes {
		g.KingsCrowned[seatIndex]++
		events = append(events, cards.EventCheckersKing)
	}

	opp := 1 - seatIndex
	oppPieces := 0
	for _, p := range g.Board {
		if pieceOwner(p) == opp {
			oppPieces++
		}
	}
	oppMoves := LegalMoves(g.Board, opp, g.Options)
	if oppPieces == 0 || len(oppMoves) == 0 {
		g.Phase = PhaseFinished
		g.WinnerSeat = seatIndex
		g.WinnerSeats = []int{seatIndex}
		g.IsTie = false
		g.LastBanner = fmt.Sprintf("%s wins!", g.Seats[seatIndex].DisplayName)
		events = append(events, cards.EventWinRound)
		return g, events, nil
	}
	if g.HalfMovesNoCap >= MaxHalfMovesNoCap {
		g.Phase = PhaseFinished
		g.WinnerSeat = -1
		g.WinnerSeats = []int{0, 1}
		g.IsTie = true
		g.LastBanner = "40 moves without a capture — Draw!"
		return g, events, nil
	}

	g.Turn = opp
	if len(chosen.Captured) >= 2 {
		g.LastBanner = fmt.Sprintf("%s landed a %d-piece jump!", g.Seats[seatIndex].DisplayName, len(chosen.Captured))
	} else if chosen.Promotes {
		g.LastBanner = fmt.Sprintf("%s crowned a King!", g.Seats[seatIndex].DisplayName)
	} else {
		g.LastBanner = fmt.Sprintf("%s's turn.", g.Seats[opp].DisplayName)
	}
	return g, events, nil
}

// SeatSnapshot is the public Checkers view delivered to viewerSeat.
type SeatSnapshot struct {
	Phase          Phase        `json:"phase"`
	Options        Options      `json:"options"`
	Seats          []cards.Seat `json:"seats"`
	ViewerSeat     int          `json:"viewerSeat"`
	Board          []int        `json:"board"`
	Turn           int          `json:"turn"`
	MoveCount      int          `json:"moveCount"`
	HalfMovesNoCap int          `json:"halfMovesNoCap"`
	CapturedCount  []int        `json:"capturedCount"`
	KingsCrowned   []int        `json:"kingsCrowned"`
	MultiJumps     []int        `json:"multiJumps"`
	LastMove       *Move        `json:"lastMove,omitempty"`
	LegalMoves     []Move       `json:"legalMoves"`
	MustJump       bool         `json:"mustJump"`
	WinnerSeat     int          `json:"winnerSeat"`
	WinnerSeats    []int        `json:"winnerSeats,omitempty"`
	IsTie          bool         `json:"isTie,omitempty"`
	LastBanner     string       `json:"lastBanner,omitempty"`
}

// SnapshotForSeat returns the Checkers board snapshot for viewerSeat.
func SnapshotForSeat(g *GameState, viewerSeat int) SeatSnapshot {
	if err := validateState(g); err != nil {
		return SeatSnapshot{ViewerSeat: viewerSeat, WinnerSeat: -1, Board: []int{}, LegalMoves: []Move{}}
	}
	legal := []Move{}
	mustJump := false
	if g.Phase == PhasePlaying && g.Turn == viewerSeat {
		legal = LegalMoves(g.Board, viewerSeat, g.Options)
		if g.Options.ForcedJump && len(legal) > 0 && len(legal[0].Captured) > 0 {
			mustJump = true
		}
	}
	var lm *Move
	if g.LastMove != nil {
		cp := Move{
			Path:     append([]Cell(nil), g.LastMove.Path...),
			Captured: append([]Cell(nil), g.LastMove.Captured...),
			Promotes: g.LastMove.Promotes,
		}
		lm = &cp
	}
	return SeatSnapshot{
		Phase:          g.Phase,
		Options:        g.Options,
		Seats:          append([]cards.Seat(nil), g.Seats...),
		ViewerSeat:     viewerSeat,
		Board:          append([]int(nil), g.Board...),
		Turn:           g.Turn,
		MoveCount:      g.MoveCount,
		HalfMovesNoCap: g.HalfMovesNoCap,
		CapturedCount:  append([]int(nil), g.CapturedCount...),
		KingsCrowned:   append([]int(nil), g.KingsCrowned...),
		MultiJumps:     append([]int(nil), g.MultiJumps...),
		LastMove:       lm,
		LegalMoves:     legal,
		MustJump:       mustJump,
		WinnerSeat:     g.WinnerSeat,
		WinnerSeats:    append([]int(nil), g.WinnerSeats...),
		IsTie:          g.IsTie,
		LastBanner:     g.LastBanner,
	}
}

// MatchSummary is emitted once a Checkers match ends.
type MatchSummary struct {
	WinnerSeat   int   `json:"winnerSeat"`
	WinnerSeats  []int `json:"winnerSeats"`
	IsTie        bool  `json:"isTie"`
	MoveCount    int   `json:"moveCount"`
	KingsCrowned []int `json:"kingsCrowned"`
	MultiJumps   []int `json:"multiJumps"`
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
		MoveCount:    g.MoveCount,
		KingsCrowned: append([]int(nil), g.KingsCrowned...),
		MultiJumps:   append([]int(nil), g.MultiJumps...),
	}
}
