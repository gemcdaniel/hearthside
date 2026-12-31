package yacht

import (
	"encoding/json"
	"errors"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	// PhasePlaying indicates turns are actively in progress.
	PhasePlaying = "playing"
	// PhaseFinished indicates all 13 rounds are complete.
	PhaseFinished = "finished"

	// ActionRoll rolls all unheld dice (up to 3 rolls per turn).
	ActionRoll = "roll"
	// ActionToggleHold locks or unlocks one die (index 0..4).
	ActionToggleHold = "toggle_hold"
	// ActionScoreCategory commits the current dice roll to an open category.
	ActionScoreCategory = "score_category"

	// MaxRollsPerTurn is the standard 3-roll limit per turn.
	MaxRollsPerTurn = 3
	// TotalRounds is the number of rounds in a full Yacht Dice game.
	TotalRounds = 13

	// EventYachtFiveOfAKind fires when a player rolls Five of a Kind.
	EventYachtFiveOfAKind cards.BanterEvent = "yacht_five_of_a_kind"
	// EventYachtUpperBonus fires when a player secures the +35 Upper Bonus.
	EventYachtUpperBonus cards.BanterEvent = "yacht_upper_bonus"
	// EventYachtScratch fires when a player commits a zero score.
	EventYachtScratch cards.BanterEvent = "yacht_scratch"
)

// Options configures optional Yacht Dice house rules.
type Options struct {
	YachtBonus bool `json:"yachtBonus"`
}

// DefaultOptions returns standard Yacht Dice options (Yacht Bonus on).
func DefaultOptions() Options {
	return Options{YachtBonus: true}
}

// UnmarshalJSON defaults YachtBonus to true when omitted.
func (o *Options) UnmarshalJSON(data []byte) error {
	type rawOpts struct {
		YachtBonus *bool `json:"yachtBonus"`
	}
	var raw rawOpts
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	o.YachtBonus = true
	if raw.YachtBonus != nil {
		o.YachtBonus = *raw.YachtBonus
	}
	return nil
}

// Action describes one Yacht Dice player action.
type Action struct {
	Type     string   `json:"type"`
	DieIndex *int     `json:"dieIndex,omitempty"`
	Category Category `json:"category,omitempty"`
}

// GameState stores the complete deterministic Yacht Dice match state.
type GameState struct {
	Seed           uint64           `json:"seed"`
	Options        Options          `json:"options"`
	Phase          string           `json:"phase"`
	Seats          []cards.Seat     `json:"seats"`
	Scorecards     []Scorecard      `json:"scorecards"`
	Dice           [5]int           `json:"dice"`
	Held           [5]bool          `json:"held"`
	RollsRemaining int              `json:"rollsRemaining"`
	Turn           int              `json:"turn"`
	Round          int              `json:"round"`
	RollSeq        uint64           `json:"rollSeq"`
	MoveCount      int              `json:"moveCount"`
	WinnerSeat     int              `json:"winnerSeat"`
	WinnerSeats    []int            `json:"winnerSeats,omitempty"`
	IsTie          bool             `json:"isTie"`
	LastBanner     string           `json:"lastBanner,omitempty"`
	LastScoredCat  Category         `json:"lastScoredCategory,omitempty"`
	LastScoredSeat int              `json:"lastScoredSeat"`
	LastScoredPts  int              `json:"lastScoredPoints"`
	LastYachtBonus bool             `json:"lastYachtBonus,omitempty"`
	PreviewScores  map[Category]int `json:"previewScores"`
	Yachts         []int            `json:"yachts"`
	UpperBonuses   []int            `json:"upperBonuses"`
}

// SeatSnapshot is the public Yacht Dice state delivered to clients and WebSockets.
type SeatSnapshot struct {
	Options        Options          `json:"options"`
	Phase          string           `json:"phase"`
	Seats          []cards.Seat     `json:"seats"`
	Scorecards     []Scorecard      `json:"scorecards"`
	Dice           [5]int           `json:"dice"`
	Held           [5]bool          `json:"held"`
	RollsRemaining int              `json:"rollsRemaining"`
	Turn           int              `json:"turn"`
	Round          int              `json:"round"`
	ViewerSeat     int              `json:"viewerSeat"`
	MoveCount      int              `json:"moveCount"`
	WinnerSeat     int              `json:"winnerSeat"`
	WinnerSeats    []int            `json:"winnerSeats,omitempty"`
	IsTie          bool             `json:"isTie"`
	LastBanner     string           `json:"lastBanner,omitempty"`
	LastScoredCat  Category         `json:"lastScoredCategory,omitempty"`
	LastScoredSeat int              `json:"lastScoredSeat"`
	LastScoredPts  int              `json:"lastScoredPoints"`
	LastYachtBonus bool             `json:"lastYachtBonus,omitempty"`
	PreviewScores  map[Category]int `json:"previewScores"`
	Yachts         []int            `json:"yachts"`
	UpperBonuses   []int            `json:"upperBonuses"`
}

// MatchSummary summarizes a finished Yacht Dice match for stats & victory UI.
type MatchSummary struct {
	WinnerSeat   int   `json:"winnerSeat"`
	WinnerSeats  []int `json:"winnerSeats"`
	IsTie        bool  `json:"isTie"`
	HighScores   []int `json:"highScores"`
	Yachts       []int `json:"yachts"`
	UpperBonuses []int `json:"upperBonuses"`
	MoveCount    int   `json:"moveCount"`
}

// ActiveSeat implements cardrooms.GameState.
func (s *GameState) ActiveSeat() int {
	if s == nil {
		return -1
	}
	return s.Turn
}

// SyncSeat updates seat metadata safely without touching scorecards or dice.
func (s *GameState) SyncSeat(seatIndex int, seat cards.Seat) {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return
	}
	seat.Index = seatIndex
	s.Seats[seatIndex] = seat
}

// NewGame initializes a deterministic 1–4 player Yacht Dice match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) < 1 || len(seats) > 4 {
		return nil, errors.New("yacht dice requires 1 to 4 players")
	}
	copiedSeats := make([]cards.Seat, len(seats))
	scorecards := make([]Scorecard, len(seats))
	for i, seat := range seats {
		seat.Index = i
		copiedSeats[i] = seat
		scorecards[i] = NewScorecard()
	}
	return &GameState{
		Seed:           seed,
		Options:        opts,
		Phase:          PhasePlaying,
		Seats:          copiedSeats,
		Scorecards:     scorecards,
		RollsRemaining: MaxRollsPerTurn,
		Turn:           0,
		Round:          1,
		WinnerSeat:     -1,
		LastScoredSeat: -1,
		PreviewScores:  make(map[Category]int),
		Yachts:         make([]int, len(seats)),
		UpperBonuses:   make([]int, len(seats)),
	}, nil
}

func cloneState(s *GameState) *GameState {
	cp := *s
	cp.Seats = append([]cards.Seat{}, s.Seats...)
	cp.Scorecards = make([]Scorecard, len(s.Scorecards))
	for i, sc := range s.Scorecards {
		cp.Scorecards[i] = cloneScorecard(sc)
	}
	cp.WinnerSeats = append([]int(nil), s.WinnerSeats...)
	cp.Yachts = append([]int{}, s.Yachts...)
	cp.UpperBonuses = append([]int{}, s.UpperBonuses...)
	cp.PreviewScores = make(map[Category]int, len(s.PreviewScores))
	for k, v := range s.PreviewScores {
		cp.PreviewScores[k] = v
	}
	return &cp
}

func validateState(s *GameState) error {
	if s == nil {
		return errors.New("state is nil")
	}
	n := len(s.Seats)
	if n < 1 || n > 4 {
		return errors.New("invalid seat count")
	}
	if len(s.Scorecards) != n || len(s.Yachts) != n || len(s.UpperBonuses) != n {
		return errors.New("seat state length mismatch")
	}
	if s.Turn < 0 || s.Turn >= n {
		return errors.New("turn out of range")
	}
	if s.RollsRemaining < 0 || s.RollsRemaining > MaxRollsPerTurn {
		return errors.New("rollsRemaining out of range")
	}
	if s.Phase != PhasePlaying && s.Phase != PhaseFinished {
		return errors.New("invalid phase")
	}
	return nil
}

func rollDiceDeterministic(s *GameState) {
	s.RollSeq++
	rng := cards.NewRNG(s.Seed ^ (s.RollSeq * 0x9e3779b97f4a7c15))
	for i := range 5 {
		if s.RollsRemaining == MaxRollsPerTurn || !s.Held[i] {
			s.Dice[i] = rng.Intn(6) + 1
		}
	}
}

func resolveWinners(scorecards []Scorecard) (winner int, winners []int, isTie bool) {
	best := -1
	for i, sc := range scorecards {
		if sc.GrandTotal > best {
			best = sc.GrandTotal
			winners = []int{i}
		} else if sc.GrandTotal == best {
			winners = append(winners, i)
		}
	}
	if len(winners) == 1 {
		return winners[0], winners, false
	}
	return -1, winners, true
}

// ApplyAction validates and applies a Yacht Dice action for seatIndex.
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
	case ActionRoll:
		if next.RollsRemaining <= 0 {
			return nil, nil, errors.New("no rolls remaining — choose a category to score")
		}
		isFirst := next.RollsRemaining == MaxRollsPerTurn
		rollDiceDeterministic(next)
		if isFirst {
			next.Held = [5]bool{}
		}
		next.RollsRemaining--
		next.MoveCount++
		next.LastBanner = ""
		next.LastYachtBonus = false
		next.PreviewScores = PreviewScores(next.Dice, next.Scorecards[seatIndex], next.Options.YachtBonus)
		if isYacht, _ := IsFiveOfAKind(next.Dice); isYacht {
			next.LastBanner = "YACHT! Five of a Kind!"
			events = append(events, EventYachtFiveOfAKind)
		}
		return next, events, nil

	case ActionToggleHold:
		if next.RollsRemaining == MaxRollsPerTurn || next.RollsRemaining == 0 {
			return nil, nil, errors.New("cannot hold dice right now")
		}
		if action.DieIndex == nil || *action.DieIndex < 0 || *action.DieIndex >= 5 {
			return nil, nil, errors.New("dieIndex must be between 0 and 4")
		}
		idx := *action.DieIndex
		next.Held[idx] = !next.Held[idx]
		return next, events, nil

	case ActionScoreCategory:
		if next.RollsRemaining == MaxRollsPerTurn {
			return nil, nil, errors.New("roll the dice before scoring")
		}
		if !IsValidCategory(action.Category) {
			return nil, nil, fmt.Errorf("invalid category %q", action.Category)
		}
		sc := next.Scorecards[seatIndex]
		if _, used := sc.Entries[action.Category]; used {
			return nil, nil, fmt.Errorf("category %q already scored", action.Category)
		}

		prevUpperBonus := sc.UpperBonus
		pts := ScoreCategory(next.Dice, action.Category, sc, next.Options.YachtBonus)
		bonusYacht := false
		if next.Options.YachtBonus {
			if isYacht, _ := IsFiveOfAKind(next.Dice); isYacht {
				if prevYacht, scored := sc.Entries[CatYacht]; scored && prevYacht == 50 {
					sc.YachtBonus += YachtBonusPoints
					next.Yachts[seatIndex]++
					bonusYacht = true
					events = append(events, EventYachtFiveOfAKind)
				}
			}
		}
		if action.Category == CatYacht && pts == 50 {
			next.Yachts[seatIndex]++
			events = append(events, EventYachtFiveOfAKind)
		}

		sc.Entries[action.Category] = pts
		sc.RecomputeTotals()
		next.Scorecards[seatIndex] = sc

		if prevUpperBonus == 0 && sc.UpperBonus == UpperBonusPoints {
			next.UpperBonuses[seatIndex] = 1
			next.LastBanner = "+35 Upper Bonus!"
			events = append(events, EventYachtUpperBonus)
		} else if bonusYacht {
			next.LastBanner = "Bonus Yacht! +100!"
		} else if pts == 0 {
			next.LastBanner = fmt.Sprintf("%s scratched (0)", next.Seats[seatIndex].DisplayName)
			events = append(events, EventYachtScratch)
		} else {
			next.LastBanner = fmt.Sprintf("%s scored +%d", next.Seats[seatIndex].DisplayName, pts)
		}

		next.LastScoredCat = action.Category
		next.LastScoredSeat = seatIndex
		next.LastScoredPts = pts
		next.LastYachtBonus = bonusYacht
		next.MoveCount++

		// Advance turn & round.
		nextTurn := (next.Turn + 1) % len(next.Seats)
		if nextTurn == 0 {
			next.Round++
		}
		next.Held = [5]bool{}
		next.Dice = [5]int{}
		next.PreviewScores = make(map[Category]int)
		if next.Round > TotalRounds {
			next.Phase = PhaseFinished
			next.RollsRemaining = 0
			w, ws, tie := resolveWinners(next.Scorecards)
			next.WinnerSeat = w
			next.WinnerSeats = ws
			next.IsTie = tie
			events = append(events, cards.EventWinRound)
		} else {
			next.Turn = nextTurn
			next.RollsRemaining = MaxRollsPerTurn
		}
		return next, events, nil

	default:
		return nil, nil, fmt.Errorf("unsupported yacht action %q", action.Type)
	}
}

// SnapshotForSeat returns the public Yacht Dice snapshot for viewerSeat.
func SnapshotForSeat(state *GameState, viewerSeat int) SeatSnapshot {
	if state == nil {
		return SeatSnapshot{
			Seats:          []cards.Seat{},
			Scorecards:     []Scorecard{},
			ViewerSeat:     viewerSeat,
			WinnerSeat:     -1,
			LastScoredSeat: -1,
			PreviewScores:  make(map[Category]int),
			Yachts:         []int{},
			UpperBonuses:   []int{},
		}
	}
	scCopy := make([]Scorecard, len(state.Scorecards))
	for i, sc := range state.Scorecards {
		scCopy[i] = cloneScorecard(sc)
	}
	previews := make(map[Category]int, len(state.PreviewScores))
	for k, v := range state.PreviewScores {
		previews[k] = v
	}
	return SeatSnapshot{
		Options:        state.Options,
		Phase:          state.Phase,
		Seats:          append([]cards.Seat{}, state.Seats...),
		Scorecards:     scCopy,
		Dice:           state.Dice,
		Held:           state.Held,
		RollsRemaining: state.RollsRemaining,
		Turn:           state.Turn,
		Round:          state.Round,
		ViewerSeat:     viewerSeat,
		MoveCount:      state.MoveCount,
		WinnerSeat:     state.WinnerSeat,
		WinnerSeats:    append([]int(nil), state.WinnerSeats...),
		IsTie:          state.IsTie,
		LastBanner:     state.LastBanner,
		LastScoredCat:  state.LastScoredCat,
		LastScoredSeat: state.LastScoredSeat,
		LastScoredPts:  state.LastScoredPts,
		LastYachtBonus: state.LastYachtBonus,
		PreviewScores:  previews,
		Yachts:         append([]int{}, state.Yachts...),
		UpperBonuses:   append([]int{}, state.UpperBonuses...),
	}
}

// Summary returns the match summary for stats recording and victory UI.
func Summary(state *GameState) MatchSummary {
	if state == nil {
		return MatchSummary{
			WinnerSeat:   -1,
			WinnerSeats:  []int{},
			HighScores:   []int{},
			Yachts:       []int{},
			UpperBonuses: []int{},
		}
	}
	highScores := make([]int, len(state.Scorecards))
	for i, sc := range state.Scorecards {
		highScores[i] = sc.GrandTotal
	}
	return MatchSummary{
		WinnerSeat:   state.WinnerSeat,
		WinnerSeats:  append([]int{}, state.WinnerSeats...),
		IsTie:        state.IsTie,
		HighScores:   highScores,
		Yachts:       append([]int{}, state.Yachts...),
		UpperBonuses: append([]int{}, state.UpperBonuses...),
		MoveCount:    state.MoveCount,
	}
}
