package farkle

import (
	"encoding/json"
	"errors"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	// PhasePlaying indicates turns are actively in progress.
	PhasePlaying = "playing"
	// PhaseFinished indicates a winner has been determined.
	PhaseFinished = "finished"

	// ActionRoll rolls 6 fresh dice (start of turn / Hot Dice) or locks selected dice and rolls remaining.
	ActionRoll = "roll"
	// ActionToggleSelect toggles selection of a single scoring-eligible die.
	ActionToggleSelect = "toggle_select"
	// ActionSelectDice atomically sets the selected die indices (must be valid scoring dice).
	ActionSelectDice = "select_dice"
	// ActionBank commits selected dice (if any) and banks turnBank into total score.
	ActionBank = "bank"

	// EventFarkleHotDice fires when all 6 dice score in one turn.
	EventFarkleHotDice cards.BanterEvent = "farkle_hot_dice"
	// EventFarkleBigBank fires when a player banks 1000+ points in one turn.
	EventFarkleBigBank cards.BanterEvent = "farkle_big_bank"
	// EventFarkleBust fires when a player Farkles and loses unbanked points.
	EventFarkleBust cards.BanterEvent = "farkle_bust"
)

// Options configures optional Farkle house rules.
type Options struct {
	TargetScore      int  `json:"targetScore"`      // 5000 or 10000
	OpeningThreshold int  `json:"openingThreshold"` // 0 (none) or 500
	FinalRound       bool `json:"finalRound"`       // default true
}

// DefaultOptions returns classic kid-friendly Farkle options.
func DefaultOptions() Options {
	return Options{TargetScore: 10000, OpeningThreshold: 0, FinalRound: true}
}

// UnmarshalJSON defaults TargetScore=10000, OpeningThreshold=0, FinalRound=true.
func (o *Options) UnmarshalJSON(data []byte) error {
	type rawOpts struct {
		TargetScore      *int  `json:"targetScore"`
		OpeningThreshold *int  `json:"openingThreshold"`
		FinalRound       *bool `json:"finalRound"`
	}
	var raw rawOpts
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	def := DefaultOptions()
	if raw.TargetScore != nil {
		def.TargetScore = *raw.TargetScore
	}
	if raw.OpeningThreshold != nil {
		def.OpeningThreshold = *raw.OpeningThreshold
	}
	if raw.FinalRound != nil {
		def.FinalRound = *raw.FinalRound
	}
	*o = def.Normalize()
	return nil
}

// Normalize coerces options to supported house-rule values.
func (o Options) Normalize() Options {
	if o.TargetScore != 5000 && o.TargetScore != 10000 {
		o.TargetScore = 10000
	}
	if o.OpeningThreshold != 0 && o.OpeningThreshold != 500 {
		o.OpeningThreshold = 0
	}
	return o
}

// Action describes one Farkle player action.
type Action struct {
	Type     string `json:"type"`
	DieIndex *int   `json:"dieIndex,omitempty"`
	Indices  []int  `json:"indices,omitempty"`
}

// GameState stores the complete deterministic Farkle match state.
type GameState struct {
	Seed                  uint64       `json:"seed"`
	Options               Options      `json:"options"`
	Phase                 string       `json:"phase"`
	Seats                 []cards.Seat `json:"seats"`
	Scores                []int        `json:"scores"`
	Turn                  int          `json:"turn"`
	RollSeq               uint64       `json:"rollSeq"`
	MoveCount             int          `json:"moveCount"`
	ActiveDice            []int        `json:"activeDice"`
	SelectedMask          []bool       `json:"selectedMask"`
	EligibleMask          []bool       `json:"eligibleMask"`
	LockedDice            []int        `json:"lockedDice"`
	TurnBank              int          `json:"turnBank"`
	SelectedScore         int          `json:"selectedScore"`
	SelectionValid        bool         `json:"selectionValid"`
	RollHasScoringCombo   bool         `json:"rollHasScoringCombo"`
	CanRoll               bool         `json:"canRoll"`
	CanBank               bool         `json:"canBank"`
	HotDice               bool         `json:"hotDice"`
	Farkled               bool         `json:"farkled"`
	LastFarkleDice        []int        `json:"lastFarkleDice,omitempty"`
	LastFarkleSeat        int          `json:"lastFarkleSeat"`
	LastBanner            string       `json:"lastBanner,omitempty"`
	FinalRoundActive      bool         `json:"finalRoundActive"`
	FinalRoundTriggerSeat int          `json:"finalRoundTriggerSeat"`
	FinalRoundRemaining   []bool       `json:"finalRoundRemaining"`
	WinnerSeat            int          `json:"winnerSeat"`
	WinnerSeats           []int        `json:"winnerSeats,omitempty"`
	IsTie                 bool         `json:"isTie"`
	BestTurnBank          []int        `json:"bestTurnBank"`
	HotDiceCount          []int        `json:"hotDiceCount"`
}

// SeatSnapshot is the public Farkle state delivered to clients and WebSockets.
type SeatSnapshot struct {
	Options               Options      `json:"options"`
	Phase                 string       `json:"phase"`
	Seats                 []cards.Seat `json:"seats"`
	Scores                []int        `json:"scores"`
	Turn                  int          `json:"turn"`
	ViewerSeat            int          `json:"viewerSeat"`
	MoveCount             int          `json:"moveCount"`
	ActiveDice            []int        `json:"activeDice"`
	SelectedMask          []bool       `json:"selectedMask"`
	EligibleMask          []bool       `json:"eligibleMask"`
	LockedDice            []int        `json:"lockedDice"`
	TurnBank              int          `json:"turnBank"`
	SelectedScore         int          `json:"selectedScore"`
	SelectionValid        bool         `json:"selectionValid"`
	RollHasScoringCombo   bool         `json:"rollHasScoringCombo"`
	CanRoll               bool         `json:"canRoll"`
	CanBank               bool         `json:"canBank"`
	HotDice               bool         `json:"hotDice"`
	Farkled               bool         `json:"farkled"`
	LastFarkleDice        []int        `json:"lastFarkleDice,omitempty"`
	LastFarkleSeat        int          `json:"lastFarkleSeat"`
	LastBanner            string       `json:"lastBanner,omitempty"`
	FinalRoundActive      bool         `json:"finalRoundActive"`
	FinalRoundTriggerSeat int          `json:"finalRoundTriggerSeat"`
	FinalRoundRemaining   []bool       `json:"finalRoundRemaining"`
	WinnerSeat            int          `json:"winnerSeat"`
	WinnerSeats           []int        `json:"winnerSeats,omitempty"`
	IsTie                 bool         `json:"isTie"`
	BestTurnBank          []int        `json:"bestTurnBank"`
	HotDiceCount          []int        `json:"hotDiceCount"`
}

// MatchSummary summarizes a finished Farkle match for stats & victory UI.
type MatchSummary struct {
	WinnerSeat   int   `json:"winnerSeat"`
	WinnerSeats  []int `json:"winnerSeats"`
	IsTie        bool  `json:"isTie"`
	Scores       []int `json:"scores"`
	BestTurnBank []int `json:"bestTurnBank"`
	HotDiceCount []int `json:"hotDiceCount"`
	MoveCount    int   `json:"moveCount"`
}

// ActiveSeat implements cardrooms.GameState.
func (s *GameState) ActiveSeat() int {
	if s == nil {
		return -1
	}
	return s.Turn
}

// SyncSeat updates seat metadata safely without touching scores or dice.
func (s *GameState) SyncSeat(seatIndex int, seat cards.Seat) {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return
	}
	seat.Index = seatIndex
	s.Seats[seatIndex] = seat
}

// NewGame initializes a deterministic 2–4 player Farkle match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) < 2 || len(seats) > 4 {
		return nil, errors.New("farkle requires 2 to 4 players")
	}
	opts = opts.Normalize()
	copiedSeats := make([]cards.Seat, len(seats))
	for i, s := range seats {
		s.Index = i
		copiedSeats[i] = s
	}
	return &GameState{
		Seed:                  seed,
		Options:               opts,
		Phase:                 PhasePlaying,
		Seats:                 copiedSeats,
		Scores:                make([]int, len(seats)),
		Turn:                  0,
		ActiveDice:            []int{},
		SelectedMask:          []bool{},
		EligibleMask:          []bool{},
		LockedDice:            []int{},
		CanRoll:               true,
		CanBank:               false,
		LastFarkleSeat:        -1,
		FinalRoundTriggerSeat: -1,
		FinalRoundRemaining:   make([]bool, len(seats)),
		WinnerSeat:            -1,
		BestTurnBank:          make([]int, len(seats)),
		HotDiceCount:          make([]int, len(seats)),
	}, nil
}

func cloneState(s *GameState) *GameState {
	cp := *s
	cp.Seats = append([]cards.Seat{}, s.Seats...)
	cp.Scores = append([]int{}, s.Scores...)
	cp.ActiveDice = append([]int{}, s.ActiveDice...)
	cp.SelectedMask = append([]bool{}, s.SelectedMask...)
	cp.EligibleMask = append([]bool{}, s.EligibleMask...)
	cp.LockedDice = append([]int{}, s.LockedDice...)
	cp.LastFarkleDice = append([]int(nil), s.LastFarkleDice...)
	cp.FinalRoundRemaining = append([]bool{}, s.FinalRoundRemaining...)
	cp.WinnerSeats = append([]int(nil), s.WinnerSeats...)
	cp.BestTurnBank = append([]int{}, s.BestTurnBank...)
	cp.HotDiceCount = append([]int{}, s.HotDiceCount...)
	return &cp
}

func validateState(s *GameState) error {
	if s == nil {
		return errors.New("state is nil")
	}
	n := len(s.Seats)
	if n < 2 || n > 4 {
		return errors.New("invalid seat count")
	}
	if len(s.Scores) != n || len(s.BestTurnBank) != n || len(s.HotDiceCount) != n || len(s.FinalRoundRemaining) != n {
		return errors.New("seat state length mismatch")
	}
	if s.Turn < 0 || s.Turn >= n {
		return errors.New("turn out of range")
	}
	if len(s.ActiveDice) > 6 || len(s.SelectedMask) != len(s.ActiveDice) {
		return errors.New("active dice mismatch")
	}
	if s.Phase != PhasePlaying && s.Phase != PhaseFinished {
		return errors.New("invalid phase")
	}
	return nil
}

func selectedFaces(s *GameState) []int {
	faces := make([]int, 0, len(s.ActiveDice))
	for i, sel := range s.SelectedMask {
		if sel && i < len(s.ActiveDice) {
			faces = append(faces, s.ActiveDice[i])
		}
	}
	return faces
}

func recomputeDerived(s *GameState) {
	s.EligibleMask = ScoringEligibleMask(s.ActiveDice)
	s.RollHasScoringCombo = HasScoringCombo(s.ActiveDice)
	sel := selectedFaces(s)
	score, valid := EvaluateSelection(sel)
	s.SelectedScore = score
	s.SelectionValid = valid

	if s.Phase != PhasePlaying {
		s.CanRoll = false
		s.CanBank = false
		return
	}

	if len(s.ActiveDice) == 0 {
		s.CanRoll = true
		s.CanBank = false
		return
	}

	// Must select at least one valid scoring die/combo before rolling again or banking.
	s.CanRoll = valid
	potentialBank := s.TurnBank + score
	threshold := 0
	if s.Scores[s.Turn] == 0 {
		threshold = s.Options.OpeningThreshold
	}
	s.CanBank = valid && potentialBank > 0 && potentialBank >= threshold
}

func rollDice(s *GameState, count int) []int {
	s.RollSeq++
	rng := cards.NewRNG(s.Seed ^ (s.RollSeq * 0x9e3779b97f4a7c15))
	out := make([]int, count)
	for i := range count {
		out[i] = rng.Intn(6) + 1
	}
	return out
}

func resolveWinners(scores []int) (winner int, winners []int, isTie bool) {
	best := -1
	for i, sc := range scores {
		if sc > best {
			best = sc
			winners = []int{i}
		} else if sc == best {
			winners = append(winners, i)
		}
	}
	if len(winners) == 1 {
		return winners[0], winners, false
	}
	return -1, winners, true
}

func finishTurn(s *GameState, seatIndex int) {
	s.ActiveDice = []int{}
	s.SelectedMask = []bool{}
	s.EligibleMask = []bool{}
	s.LockedDice = []int{}
	s.TurnBank = 0
	s.SelectedScore = 0
	s.SelectionValid = false
	s.RollHasScoringCombo = false
	s.HotDice = false

	if s.FinalRoundActive {
		s.FinalRoundRemaining[seatIndex] = false
		for i := 1; i <= len(s.Seats); i++ {
			cand := (seatIndex + i) % len(s.Seats)
			if s.FinalRoundRemaining[cand] {
				s.Turn = cand
				recomputeDerived(s)
				return
			}
		}
		s.Phase = PhaseFinished
		w, ws, tie := resolveWinners(s.Scores)
		s.WinnerSeat = w
		s.WinnerSeats = ws
		s.IsTie = tie
		recomputeDerived(s)
		return
	}

	s.Turn = (seatIndex + 1) % len(s.Seats)
	recomputeDerived(s)
}

// ApplyAction validates and applies a Farkle action for seatIndex.
func ApplyAction(state *GameState, seatIndex int, action Action) (*GameState, []cards.BanterEvent, error) {
	if err := validateState(state); err != nil {
		return nil, nil, err
	}
	if state.Phase != PhasePlaying {
		return nil, nil, errors.New("game is already finished")
	}
	if seatIndex != state.Turn {
		return nil, nil, errors.New("not your turn")
	}

	next := cloneState(state)
	events := make([]cards.BanterEvent, 0, 3)

	switch action.Type {
	case ActionToggleSelect:
		if len(next.ActiveDice) == 0 {
			return nil, nil, errors.New("roll the dice first")
		}
		if action.DieIndex == nil || *action.DieIndex < 0 || *action.DieIndex >= len(next.ActiveDice) {
			return nil, nil, errors.New("dieIndex out of range")
		}
		idx := *action.DieIndex
		if !next.SelectedMask[idx] && !ScoringEligibleMask(next.ActiveDice)[idx] {
			return nil, nil, errors.New("that die is not part of a scoring combination")
		}
		next.SelectedMask[idx] = !next.SelectedMask[idx]
		recomputeDerived(next)
		return next, events, nil

	case ActionSelectDice:
		if len(next.ActiveDice) == 0 {
			return nil, nil, errors.New("roll the dice first")
		}
		mask := make([]bool, len(next.ActiveDice))
		chosen := make([]int, 0, len(action.Indices))
		for _, idx := range action.Indices {
			if idx < 0 || idx >= len(next.ActiveDice) || mask[idx] {
				return nil, nil, errors.New("invalid die index in selection")
			}
			mask[idx] = true
			chosen = append(chosen, next.ActiveDice[idx])
		}
		if _, ok := EvaluateSelection(chosen); !ok {
			return nil, nil, errors.New("selected dice do not form a valid scoring combination")
		}
		next.SelectedMask = mask
		recomputeDerived(next)
		return next, events, nil

	case ActionRoll:
		next.Farkled = false
		next.HotDice = false
		rollCount := 6
		if len(next.ActiveDice) > 0 {
			sel := selectedFaces(next)
			score, ok := EvaluateSelection(sel)
			if !ok {
				return nil, nil, errors.New("lock at least one valid scoring die before rolling again")
			}
			next.TurnBank += score
			next.LockedDice = append(next.LockedDice, sel...)
			remaining := len(next.ActiveDice) - len(sel)
			if remaining == 0 {
				// Hot Dice! All 6 dice scored — preserve turnBank and roll 6 fresh dice.
				rollCount = 6
				next.LockedDice = []int{}
				next.HotDice = true
				next.HotDiceCount[seatIndex]++
				events = append(events, EventFarkleHotDice)
			} else {
				rollCount = remaining
			}
		}

		rolled := rollDice(next, rollCount)
		next.ActiveDice = rolled
		next.SelectedMask = make([]bool, len(rolled))
		next.MoveCount++

		if !HasScoringCombo(rolled) {
			next.Farkled = true
			next.HotDice = false
			next.LastFarkleDice = append([]int(nil), rolled...)
			next.LastFarkleSeat = seatIndex
			next.LastBanner = fmt.Sprintf("FARKLE! %s lost unbanked points.", next.Seats[seatIndex].DisplayName)
			events = append(events, EventFarkleBust)
			finishTurn(next, seatIndex)
			return next, events, nil
		}

		if next.HotDice {
			next.LastBanner = "HOT DICE! All 6 dice are live!"
		} else {
			next.LastBanner = ""
		}
		recomputeDerived(next)
		return next, events, nil

	case ActionBank:
		if len(next.ActiveDice) == 0 {
			return nil, nil, errors.New("roll the dice before banking")
		}
		sel := selectedFaces(next)
		score, ok := EvaluateSelection(sel)
		if !ok {
			return nil, nil, errors.New("select a valid scoring combination before banking")
		}
		totalBank := next.TurnBank + score
		if next.Scores[seatIndex] == 0 && totalBank < next.Options.OpeningThreshold {
			return nil, nil, fmt.Errorf("need at least %d points to open scoring", next.Options.OpeningThreshold)
		}

		next.Scores[seatIndex] += totalBank
		if totalBank > next.BestTurnBank[seatIndex] {
			next.BestTurnBank[seatIndex] = totalBank
		}
		next.MoveCount++
		next.Farkled = false
		next.LastBanner = fmt.Sprintf("%s banked +%d pts!", next.Seats[seatIndex].DisplayName, totalBank)
		if totalBank >= 1000 {
			events = append(events, EventFarkleBigBank)
		}

		if !next.FinalRoundActive && next.Scores[seatIndex] >= next.Options.TargetScore {
			if next.Options.FinalRound {
				next.FinalRoundActive = true
				next.FinalRoundTriggerSeat = seatIndex
				for i := range next.Seats {
					next.FinalRoundRemaining[i] = i != seatIndex
				}
				next.LastBanner = fmt.Sprintf("FINAL ROUND! %s hit %d!", next.Seats[seatIndex].DisplayName, next.Scores[seatIndex])
			} else {
				next.Phase = PhaseFinished
				next.WinnerSeat = seatIndex
				next.WinnerSeats = []int{seatIndex}
				next.IsTie = false
				next.ActiveDice = []int{}
				next.SelectedMask = []bool{}
				next.EligibleMask = []bool{}
				next.LockedDice = []int{}
				next.TurnBank = 0
				recomputeDerived(next)
				events = append(events, cards.EventWinRound)
				return next, events, nil
			}
		}

		prevPhase := next.Phase
		finishTurn(next, seatIndex)
		if prevPhase == PhasePlaying && next.Phase == PhaseFinished {
			events = append(events, cards.EventWinRound)
		}
		return next, events, nil

	default:
		return nil, nil, fmt.Errorf("unsupported farkle action %q", action.Type)
	}
}

// SnapshotForSeat returns the public Farkle snapshot for viewerSeat.
func SnapshotForSeat(state *GameState, viewerSeat int) SeatSnapshot {
	if state == nil {
		return SeatSnapshot{
			Seats:                 []cards.Seat{},
			Scores:                []int{},
			ViewerSeat:            viewerSeat,
			ActiveDice:            []int{},
			SelectedMask:          []bool{},
			EligibleMask:          []bool{},
			LockedDice:            []int{},
			LastFarkleSeat:        -1,
			FinalRoundTriggerSeat: -1,
			FinalRoundRemaining:   []bool{},
			WinnerSeat:            -1,
			BestTurnBank:          []int{},
			HotDiceCount:          []int{},
		}
	}
	return SeatSnapshot{
		Options:               state.Options,
		Phase:                 state.Phase,
		Seats:                 append([]cards.Seat{}, state.Seats...),
		Scores:                append([]int{}, state.Scores...),
		Turn:                  state.Turn,
		ViewerSeat:            viewerSeat,
		MoveCount:             state.MoveCount,
		ActiveDice:            append([]int{}, state.ActiveDice...),
		SelectedMask:          append([]bool{}, state.SelectedMask...),
		EligibleMask:          append([]bool{}, state.EligibleMask...),
		LockedDice:            append([]int{}, state.LockedDice...),
		TurnBank:              state.TurnBank,
		SelectedScore:         state.SelectedScore,
		SelectionValid:        state.SelectionValid,
		RollHasScoringCombo:   state.RollHasScoringCombo,
		CanRoll:               state.CanRoll,
		CanBank:               state.CanBank,
		HotDice:               state.HotDice,
		Farkled:               state.Farkled,
		LastFarkleDice:        append([]int(nil), state.LastFarkleDice...),
		LastFarkleSeat:        state.LastFarkleSeat,
		LastBanner:            state.LastBanner,
		FinalRoundActive:      state.FinalRoundActive,
		FinalRoundTriggerSeat: state.FinalRoundTriggerSeat,
		FinalRoundRemaining:   append([]bool{}, state.FinalRoundRemaining...),
		WinnerSeat:            state.WinnerSeat,
		WinnerSeats:           append([]int(nil), state.WinnerSeats...),
		IsTie:                 state.IsTie,
		BestTurnBank:          append([]int{}, state.BestTurnBank...),
		HotDiceCount:          append([]int{}, state.HotDiceCount...),
	}
}

// Summary returns the public match summary for stats & victory UI.
func Summary(state *GameState) MatchSummary {
	if state == nil {
		return MatchSummary{
			WinnerSeat:   -1,
			WinnerSeats:  []int{},
			Scores:       []int{},
			BestTurnBank: []int{},
			HotDiceCount: []int{},
		}
	}
	return MatchSummary{
		WinnerSeat:   state.WinnerSeat,
		WinnerSeats:  append([]int{}, state.WinnerSeats...),
		IsTie:        state.IsTie,
		Scores:       append([]int{}, state.Scores...),
		BestTurnBank: append([]int{}, state.BestTurnBank...),
		HotDiceCount: append([]int{}, state.HotDiceCount...),
		MoveCount:    state.MoveCount,
	}
}
