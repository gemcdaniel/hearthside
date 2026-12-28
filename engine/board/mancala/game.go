package mancala

import (
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	// PhasePlaying indicates active alternating sowing turns.
	PhasePlaying = "playing"
	// PhaseFinished indicates all pits on one side are empty and stones are swept.
	PhaseFinished = "finished"

	// ActionSow sows all stones from a pit counter-clockwise.
	ActionSow = "sow"

	// Store0 is seat 0's end store index.
	Store0 = 6
	// Store1 is seat 1's end store index.
	Store1 = 13

	// EventExtraTurn fires when a player's last stone lands in their own store.
	EventExtraTurn cards.BanterEvent = "mancala_extra_turn"
	// EventCapture fires when a player captures the opposite pit.
	EventCapture cards.BanterEvent = "mancala_capture"
)

// Options configures Mancala / Kalah house rules.
type Options struct {
	StonesPerPit int  `json:"stonesPerPit"`
	CaptureRule  bool `json:"captureRule"`
}

// DefaultOptions returns standard Kalah rules (4 stones/pit, capture on).
func DefaultOptions() Options {
	return Options{StonesPerPit: 4, CaptureRule: true}
}

// UnmarshalJSON defaults CaptureRule to true when omitted.
func (o *Options) UnmarshalJSON(data []byte) error {
	type rawOpts struct {
		StonesPerPit *int  `json:"stonesPerPit"`
		CaptureRule  *bool `json:"captureRule"`
	}
	var raw rawOpts
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	o.StonesPerPit = 4
	o.CaptureRule = true
	if raw.StonesPerPit != nil {
		o.StonesPerPit = *raw.StonesPerPit
	}
	if raw.CaptureRule != nil {
		o.CaptureRule = *raw.CaptureRule
	}
	return nil
}

// Normalize validates and normalizes house rule options.
func (o Options) Normalize() Options {
	if o.StonesPerPit != 3 && o.StonesPerPit != 4 {
		o.StonesPerPit = 4
	}
	return o
}

// Action describes a Mancala move.
type Action struct {
	Type string `json:"type"`
	Pit  int    `json:"pit"`
}

// GameState stores the complete deterministic Mancala match state.
type GameState struct {
	Seed              uint64       `json:"seed"`
	Options           Options      `json:"options"`
	Seats             []cards.Seat `json:"seats"`
	Pits              [14]int      `json:"pits"`
	Turn              int          `json:"turn"`
	Phase             string       `json:"phase"`
	MoveCount         int          `json:"moveCount"`
	WinnerSeat        int          `json:"winnerSeat"`
	WinnerSeats       []int        `json:"winnerSeats,omitempty"`
	IsTie             bool         `json:"isTie"`
	ExtraTurns        [2]int       `json:"extraTurns"`
	Captures          [2]int       `json:"captures"`
	LastPit           int          `json:"lastPit"`
	LastSowingSteps   []int        `json:"lastSowingSteps,omitempty"`
	LastExtraTurn     bool         `json:"lastExtraTurn"`
	LastCapturePit    int          `json:"lastCapturePit"`
	LastCapturedCount int          `json:"lastCapturedCount"`
	LastBanner        string       `json:"lastBanner"`
}

// SeatSnapshot is the public board snapshot rendered for viewerSeat.
type SeatSnapshot struct {
	Seed              uint64       `json:"seed"`
	Options           Options      `json:"options"`
	Seats             []cards.Seat `json:"seats"`
	ViewerSeat        int          `json:"viewerSeat"`
	Pits              [14]int      `json:"pits"`
	Stores            [2]int       `json:"stores"`
	LegalPits         []int        `json:"legalPits"`
	Turn              int          `json:"turn"`
	Phase             string       `json:"phase"`
	MoveCount         int          `json:"moveCount"`
	WinnerSeat        int          `json:"winnerSeat"`
	WinnerSeats       []int        `json:"winnerSeats,omitempty"`
	IsTie             bool         `json:"isTie"`
	ExtraTurns        [2]int       `json:"extraTurns"`
	Captures          [2]int       `json:"captures"`
	LastPit           int          `json:"lastPit"`
	LastSowingSteps   []int        `json:"lastSowingSteps,omitempty"`
	LastExtraTurn     bool         `json:"lastExtraTurn"`
	LastCapturePit    int          `json:"lastCapturePit"`
	LastCapturedCount int          `json:"lastCapturedCount"`
	LastBanner        string       `json:"lastBanner"`
}

// MatchSummary is emitted to cardstats when a Mancala match ends.
type MatchSummary struct {
	WinnerSeat  int    `json:"winnerSeat"`
	WinnerSeats []int  `json:"winnerSeats,omitempty"`
	IsTie       bool   `json:"isTie"`
	Stores      [2]int `json:"stores"`
	ExtraTurns  [2]int `json:"extraTurns"`
	Captures    [2]int `json:"captures"`
	MoveCount   int    `json:"moveCount"`
}

// NewGame initializes a new 2-player Mancala match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) != 2 {
		return nil, errors.New("mancala requires exactly 2 seats")
	}
	norm := opts.Normalize()
	if seed == 0 {
		seed = 1
	}
	st := &GameState{
		Seed:           seed,
		Options:        norm,
		Seats:          append([]cards.Seat(nil), seats...),
		Turn:           0,
		Phase:          PhasePlaying,
		WinnerSeat:     -1,
		LastPit:        -1,
		LastCapturePit: -1,
		LastBanner:     fmt.Sprintf("%s to sow first", seats[0].DisplayName),
	}
	for i := 0; i < 6; i++ {
		st.Pits[i] = norm.StonesPerPit
		st.Pits[7+i] = norm.StonesPerPit
	}
	return st, nil
}

func cloneState(s *GameState) *GameState {
	cp := *s
	cp.Seats = append([]cards.Seat(nil), s.Seats...)
	if s.WinnerSeats != nil {
		cp.WinnerSeats = append([]int(nil), s.WinnerSeats...)
	}
	if s.LastSowingSteps != nil {
		cp.LastSowingSteps = append([]int(nil), s.LastSowingSteps...)
	}
	return &cp
}

func validateState(s *GameState) error {
	if s == nil {
		return errors.New("nil mancala state")
	}
	if len(s.Seats) != 2 {
		return errors.New("mancala state requires exactly 2 seats")
	}
	if s.Turn != 0 && s.Turn != 1 {
		return errors.New("invalid turn seat")
	}
	if s.Phase != PhasePlaying && s.Phase != PhaseFinished {
		return errors.New("invalid phase")
	}
	for i, c := range s.Pits {
		if c < 0 || c > 96 {
			return fmt.Errorf("invalid stone count at pit %d", i)
		}
	}
	return nil
}

func ownStore(seat int) int {
	if seat == 0 {
		return Store0
	}
	return Store1
}

func oppStore(seat int) int {
	if seat == 0 {
		return Store1
	}
	return Store0
}

func isOwnPit(seat, pit int) bool {
	if seat == 0 {
		return pit >= 0 && pit <= 5
	}
	return pit >= 7 && pit <= 12
}

// LegalPits returns all non-empty pit indices belonging to seat.
func LegalPits(s *GameState, seat int) []int {
	if s == nil || s.Phase != PhasePlaying {
		return nil
	}
	start := 0
	if seat == 1 {
		start = 7
	}
	out := make([]int, 0, 6)
	for i := 0; i < 6; i++ {
		if s.Pits[start+i] > 0 {
			out = append(out, start+i)
		}
	}
	return out
}

func sideEmpty(pits [14]int, seat int) bool {
	start := 0
	if seat == 1 {
		start = 7
	}
	for i := 0; i < 6; i++ {
		if pits[start+i] > 0 {
			return false
		}
	}
	return true
}

func applySowRaw(pits [14]int, seat, pit int, captureRule bool) (nextPits [14]int, steps []int, extraTurn bool, capturePit int, captured int, finished bool) {
	nextPits = pits
	stones := nextPits[pit]
	nextPits[pit] = 0
	capturePit = -1
	skip := oppStore(seat)
	store := ownStore(seat)

	idx := pit
	steps = make([]int, 0, stones)
	for stones > 0 {
		idx = (idx + 1) % 14
		if idx == skip {
			continue
		}
		nextPits[idx]++
		steps = append(steps, idx)
		stones--
	}

	if idx == store {
		extraTurn = true
	} else if captureRule && isOwnPit(seat, idx) && nextPits[idx] == 1 {
		opp := 12 - idx
		if nextPits[opp] > 0 {
			captured = nextPits[opp] + 1
			nextPits[store] += captured
			nextPits[opp] = 0
			nextPits[idx] = 0
			capturePit = opp
		}
	}

	if sideEmpty(nextPits, 0) || sideEmpty(nextPits, 1) {
		finished = true
		extraTurn = false
		for i := 0; i < 6; i++ {
			nextPits[Store0] += nextPits[i]
			nextPits[i] = 0
			nextPits[Store1] += nextPits[7+i]
			nextPits[7+i] = 0
		}
	}
	return nextPits, steps, extraTurn, capturePit, captured, finished
}

// ApplyAction validates and applies a sowing move for seatIndex.
func ApplyAction(state *GameState, seatIndex int, act Action) (*GameState, []cards.BanterEvent, error) {
	if err := validateState(state); err != nil {
		return nil, nil, err
	}
	if state.Phase != PhasePlaying {
		return nil, nil, errors.New("game already finished")
	}
	if seatIndex != state.Turn {
		return nil, nil, errors.New("not your turn")
	}
	if act.Type != ActionSow {
		return nil, nil, fmt.Errorf("unknown mancala action %q", act.Type)
	}
	if !isOwnPit(seatIndex, act.Pit) {
		return nil, nil, fmt.Errorf("pit %d does not belong to seat %d", act.Pit, seatIndex)
	}
	if state.Pits[act.Pit] <= 0 {
		return nil, nil, fmt.Errorf("pit %d is empty", act.Pit)
	}

	next := cloneState(state)
	nextPits, steps, extraTurn, capturePit, captured, finished := applySowRaw(
		next.Pits, seatIndex, act.Pit, next.Options.CaptureRule,
	)
	next.Pits = nextPits
	next.MoveCount++
	next.LastPit = act.Pit
	next.LastSowingSteps = steps
	next.LastExtraTurn = extraTurn
	next.LastCapturePit = capturePit
	next.LastCapturedCount = captured

	events := make([]cards.BanterEvent, 0, 2)
	actor := next.Seats[seatIndex].DisplayName

	if captured > 0 {
		next.Captures[seatIndex]++
		events = append(events, EventCapture)
	}

	if finished {
		next.Phase = PhaseFinished
		s0, s1 := next.Pits[Store0], next.Pits[Store1]
		switch {
		case s0 > s1:
			next.WinnerSeat = 0
			next.WinnerSeats = []int{0}
			next.IsTie = false
			next.LastBanner = fmt.Sprintf("%s wins %d–%d!", next.Seats[0].DisplayName, s0, s1)
			events = append(events, cards.EventWinRound)
		case s1 > s0:
			next.WinnerSeat = 1
			next.WinnerSeats = []int{1}
			next.IsTie = false
			next.LastBanner = fmt.Sprintf("%s wins %d–%d!", next.Seats[1].DisplayName, s1, s0)
			events = append(events, cards.EventLoseRound)
		default:
			next.WinnerSeat = -1
			next.WinnerSeats = []int{0, 1}
			next.IsTie = true
			next.LastBanner = fmt.Sprintf("It's a tie! %d–%d", s0, s1)
		}
		return next, events, nil
	}

	if extraTurn {
		next.ExtraTurns[seatIndex]++
		events = append(events, EventExtraTurn)
		if captured > 0 {
			next.LastBanner = fmt.Sprintf("%s captured %d & goes again!", actor, captured)
		} else {
			next.LastBanner = fmt.Sprintf("%s landed in store — go again!", actor)
		}
	} else {
		next.Turn = 1 - seatIndex
		nextName := next.Seats[next.Turn].DisplayName
		if captured > 0 {
			next.LastBanner = fmt.Sprintf("%s captured %d stones! %s to sow.", actor, captured, nextName)
		} else {
			next.LastBanner = fmt.Sprintf("%s to sow", nextName)
		}
	}

	return next, events, nil
}

// SnapshotForSeat builds the public snapshot for viewerSeat.
func SnapshotForSeat(s *GameState, viewerSeat int) SeatSnapshot {
	return SeatSnapshot{
		Seed:              s.Seed,
		Options:           s.Options,
		Seats:             append([]cards.Seat(nil), s.Seats...),
		ViewerSeat:        viewerSeat,
		Pits:              s.Pits,
		Stores:            [2]int{s.Pits[Store0], s.Pits[Store1]},
		LegalPits:         LegalPits(s, s.Turn),
		Turn:              s.Turn,
		Phase:             s.Phase,
		MoveCount:         s.MoveCount,
		WinnerSeat:        s.WinnerSeat,
		WinnerSeats:       append([]int(nil), s.WinnerSeats...),
		IsTie:             s.IsTie,
		ExtraTurns:        s.ExtraTurns,
		Captures:          s.Captures,
		LastPit:           s.LastPit,
		LastSowingSteps:   append([]int(nil), s.LastSowingSteps...),
		LastExtraTurn:     s.LastExtraTurn,
		LastCapturePit:    s.LastCapturePit,
		LastCapturedCount: s.LastCapturedCount,
		LastBanner:        s.LastBanner,
	}
}

// ActiveSeat returns the seat index whose turn it is.
func (s *GameState) ActiveSeat() int {
	return s.Turn
}

// SyncSeat updates seat metadata inside the authoritative game state.
func (s *GameState) SyncSeat(seatIndex int, seat cards.Seat) {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return
	}
	s.Seats[seatIndex] = seat
}

// Summary returns the match result summary for stats recording.
func Summary(s *GameState) MatchSummary {
	return MatchSummary{
		WinnerSeat:  s.WinnerSeat,
		WinnerSeats: append([]int(nil), s.WinnerSeats...),
		IsTie:       s.IsTie,
		Stores:      [2]int{s.Pits[Store0], s.Pits[Store1]},
		ExtraTurns:  s.ExtraTurns,
		Captures:    s.Captures,
		MoveCount:   s.MoveCount,
	}
}

func makeRNG(s *GameState, salt uint64) *rand.Rand {
	return rand.New(rand.NewPCG(s.Seed^salt, uint64(s.MoveCount+1)*0x9e3779b97f4a7c15))
}
