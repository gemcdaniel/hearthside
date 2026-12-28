package backgammon

import (
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	// PhaseRolling awaits the active player's dice roll (or optional double offer).
	PhaseRolling = "rolling"
	// PhaseMoving awaits checker steps using RemainingDice (or confirm_turn when exhausted).
	PhaseMoving = "moving"
	// PhaseCubeResponse awaits the opponent's accept_double / drop_double decision.
	PhaseCubeResponse = "cube_response"
	// PhaseGameOver marks a finished game within a multi-point match.
	PhaseGameOver = "game_over"
	// PhaseFinished marks the completed match.
	PhaseFinished = "finished"

	// ActionRoll rolls 2 dice authoritatively via PRNG.
	ActionRoll = "roll"
	// ActionMove applies a single checker step.
	ActionMove = "move"
	// ActionUndoStep undoes the most recent step in the active turn.
	ActionUndoStep = "undo_step"
	// ActionConfirmTurn commits the turn once no more legal steps remain.
	ActionConfirmTurn = "confirm_turn"
	// ActionOfferDouble offers the doubling cube before rolling.
	ActionOfferDouble = "offer_double"
	// ActionAcceptDouble accepts an offered double and keeps playing.
	ActionAcceptDouble = "accept_double"
	// ActionDropDouble declines an offered double, forfeiting the current cube value.
	ActionDropDouble = "drop_double"
	// ActionNextGame starts the next game in a multi-point match.
	ActionNextGame = "next_game"

	// BarFrom represents moving a checker onto the board from the Bar.
	BarFrom = -1
	// BearOffTo represents bearing a checker off the board.
	BearOffTo = 24

	// EventDoubles fires when a player rolls doubles.
	EventDoubles cards.BanterEvent = "backgammon_doubles"
	// EventHitBar fires when a checker hits an opponent blot.
	EventHitBar cards.BanterEvent = "backgammon_hit_bar"
	// EventBlocked fires when a player has no legal moves on their roll.
	EventBlocked cards.BanterEvent = "backgammon_blocked"
	// EventGammon fires on a Gammon or Backgammon win.
	EventGammon cards.BanterEvent = "backgammon_gammon"
)

// Options configures Backgammon house rules.
type Options struct {
	MatchTarget  int  `json:"matchTarget"`
	DoublingCube bool `json:"doublingCube"`
	ShowPipCount bool `json:"showPipCount"`
}

// DefaultOptions returns casual family defaults (Single Game, Cube Off, Pip Count On).
func DefaultOptions() Options {
	return Options{MatchTarget: 1, DoublingCube: false, ShowPipCount: true}
}

// UnmarshalJSON defaults ShowPipCount to true when omitted.
func (o *Options) UnmarshalJSON(data []byte) error {
	type rawOpts struct {
		MatchTarget  *int  `json:"matchTarget"`
		DoublingCube *bool `json:"doublingCube"`
		ShowPipCount *bool `json:"showPipCount"`
	}
	var raw rawOpts
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	o.MatchTarget = 1
	o.DoublingCube = false
	o.ShowPipCount = true
	if raw.MatchTarget != nil {
		o.MatchTarget = *raw.MatchTarget
	}
	if raw.DoublingCube != nil {
		o.DoublingCube = *raw.DoublingCube
	}
	if raw.ShowPipCount != nil {
		o.ShowPipCount = *raw.ShowPipCount
	}
	return nil
}

// Normalize enforces valid match targets.
func (o Options) Normalize() Options {
	if o.MatchTarget != 1 && o.MatchTarget != 3 && o.MatchTarget != 5 {
		o.MatchTarget = 1
	}
	return o
}

// Step represents a single die movement.
type Step struct {
	From int  `json:"from"`
	To   int  `json:"to"`
	Die  int  `json:"die"`
	Hit  bool `json:"hit,omitempty"`
}

// Action describes a Backgammon move or turn command.
type Action struct {
	Type string `json:"type"`
	From int    `json:"from"`
	To   int    `json:"to"`
	Die  int    `json:"die"`
}

// TurnSnapshot stores the pre-step board state inside a moving turn for undo.
type TurnSnapshot struct {
	Points        [24]int `json:"points"`
	Bar           [2]int  `json:"bar"`
	BorneOff      [2]int  `json:"borneOff"`
	RemainingDice []int   `json:"remainingDice"`
}

// GameState stores the complete deterministic Backgammon match state.
type GameState struct {
	Seed            uint64         `json:"seed"`
	Options         Options        `json:"options"`
	Seats           []cards.Seat   `json:"seats"`
	Points          [24]int        `json:"points"` // +n Seat 0 (23->0), -n Seat 1 (0->23)
	Bar             [2]int         `json:"bar"`
	BorneOff        [2]int         `json:"borneOff"`
	PipCounts       [2]int         `json:"pipCounts"`
	Turn            int            `json:"turn"`
	Phase           string         `json:"phase"`
	GameNumber      int            `json:"gameNumber"`
	RollSeq         int            `json:"rollSeq"`
	Dice            [2]int         `json:"dice"`
	RemainingDice   []int          `json:"remainingDice"`
	PendingSteps    []Step         `json:"pendingSteps,omitempty"`
	TurnUndoStack   []TurnSnapshot `json:"turnUndoStack,omitempty"`
	CubeValue       int            `json:"cubeValue"`
	CubeOwner       int            `json:"cubeOwner"` // -1 centered, 0/1 owner
	CubeOfferer     int            `json:"cubeOfferer"`
	MatchScores     [2]int         `json:"matchScores"`
	WinnerSeat      int            `json:"winnerSeat"`
	LastWinType     string         `json:"lastWinType,omitempty"` // standard|gammon|backgammon|drop
	LastPointsWon   int            `json:"lastPointsWon"`
	LastTurnBlocked bool           `json:"lastTurnBlocked"`
	Gammons         [2]int         `json:"gammons"`
	Backgammons     [2]int         `json:"backgammons"`
	BarHits         [2]int         `json:"barHits"`
	MoveCount       int            `json:"moveCount"`
	LastBanner      string         `json:"lastBanner"`
	LastStep        *Step          `json:"lastStep,omitempty"`
}

// SeatSnapshot is the public board snapshot sent to viewerSeat.
type SeatSnapshot struct {
	Seed            uint64       `json:"seed"`
	Options         Options      `json:"options"`
	Seats           []cards.Seat `json:"seats"`
	ViewerSeat      int          `json:"viewerSeat"`
	Points          [24]int      `json:"points"`
	Bar             [2]int       `json:"bar"`
	BorneOff        [2]int       `json:"borneOff"`
	PipCounts       [2]int       `json:"pipCounts"`
	Turn            int          `json:"turn"`
	Phase           string       `json:"phase"`
	GameNumber      int          `json:"gameNumber"`
	RollSeq         int          `json:"rollSeq"`
	Dice            [2]int       `json:"dice"`
	RemainingDice   []int        `json:"remainingDice"`
	PendingSteps    []Step       `json:"pendingSteps,omitempty"`
	LegalSteps      []Step       `json:"legalSteps"`
	CanUndoStep     bool         `json:"canUndoStep"`
	CanConfirmTurn  bool         `json:"canConfirmTurn"`
	CanOfferDouble  bool         `json:"canOfferDouble"`
	CubeValue       int          `json:"cubeValue"`
	CubeOwner       int          `json:"cubeOwner"`
	CubeOfferer     int          `json:"cubeOfferer"`
	MatchScores     [2]int       `json:"matchScores"`
	WinnerSeat      int          `json:"winnerSeat"`
	LastWinType     string       `json:"lastWinType,omitempty"`
	LastPointsWon   int          `json:"lastPointsWon"`
	LastTurnBlocked bool         `json:"lastTurnBlocked"`
	Gammons         [2]int       `json:"gammons"`
	Backgammons     [2]int       `json:"backgammons"`
	BarHits         [2]int       `json:"barHits"`
	MoveCount       int          `json:"moveCount"`
	LastBanner      string       `json:"lastBanner"`
	LastStep        *Step        `json:"lastStep,omitempty"`
}

// MatchSummary is emitted to cardstats when a Backgammon match completes.
type MatchSummary struct {
	WinnerSeat  int    `json:"winnerSeat"`
	IsTie       bool   `json:"isTie"`
	MatchScores [2]int `json:"matchScores"`
	Gammons     [2]int `json:"gammons"`
	Backgammons [2]int `json:"backgammons"`
	BarHits     [2]int `json:"barHits"`
}

func standardPoints() [24]int {
	var p [24]int
	// Seat 0 (+n): moves 23 -> 0, home board 0..5.
	p[23] = 2
	p[12] = 5
	p[7] = 3
	p[5] = 5
	// Seat 1 (-n): moves 0 -> 23, home board 18..23.
	p[0] = -2
	p[11] = -5
	p[16] = -3
	p[18] = -5
	return p
}

// ComputePipCounts computes the total remaining pip distance for both seats.
func ComputePipCounts(points [24]int, bar [2]int) [2]int {
	p0 := bar[0] * 25
	p1 := bar[1] * 25
	for i := 0; i < 24; i++ {
		if points[i] > 0 {
			p0 += points[i] * (i + 1)
		} else if points[i] < 0 {
			p1 += (-points[i]) * (24 - i)
		}
	}
	return [2]int{p0, p1}
}

func newGameBoard(st *GameState) {
	st.Points = standardPoints()
	st.Bar = [2]int{0, 0}
	st.BorneOff = [2]int{0, 0}
	st.PipCounts = ComputePipCounts(st.Points, st.Bar)
	st.PendingSteps = nil
	st.TurnUndoStack = nil
	st.CubeValue = 1
	st.CubeOwner = -1
	st.CubeOfferer = -1
	st.LastTurnBlocked = false
	st.LastStep = nil
	st.LastWinType = ""
	st.LastPointsWon = 0

	// Opening roll tiebreaker: roll deterministically until d0 != d1.
	rng := rand.New(rand.NewPCG(st.Seed^uint64(st.GameNumber)*977, uint64(st.GameNumber+1)*0x9e3779b97f4a7c15))
	d0, d1 := 1, 1
	for d0 == d1 {
		d0 = rng.IntN(6) + 1
		d1 = rng.IntN(6) + 1
		st.RollSeq++
	}
	st.Dice = [2]int{d0, d1}
	st.RemainingDice = []int{d0, d1}
	if d0 > d1 {
		st.Turn = 0
	} else {
		st.Turn = 1
	}
	st.Phase = PhaseMoving
	st.LastBanner = fmt.Sprintf("Opening roll %d–%d: %s moves first!", d0, d1, st.Seats[st.Turn].DisplayName)
}

// NewGame initializes a new 2-player Backgammon match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) != 2 {
		return nil, errors.New("backgammon requires exactly 2 seats")
	}
	if seed == 0 {
		seed = 1
	}
	st := &GameState{
		Seed:       seed,
		Options:    opts.Normalize(),
		Seats:      append([]cards.Seat(nil), seats...),
		GameNumber: 1,
		WinnerSeat: -1,
	}
	newGameBoard(st)
	return st, nil
}

func cloneState(s *GameState) *GameState {
	cp := *s
	cp.Seats = append([]cards.Seat(nil), s.Seats...)
	if s.RemainingDice != nil {
		cp.RemainingDice = append([]int(nil), s.RemainingDice...)
	}
	if s.PendingSteps != nil {
		cp.PendingSteps = append([]Step(nil), s.PendingSteps...)
	}
	if s.TurnUndoStack != nil {
		cp.TurnUndoStack = make([]TurnSnapshot, len(s.TurnUndoStack))
		for i, snap := range s.TurnUndoStack {
			cp.TurnUndoStack[i] = TurnSnapshot{
				Points:        snap.Points,
				Bar:           snap.Bar,
				BorneOff:      snap.BorneOff,
				RemainingDice: append([]int(nil), snap.RemainingDice...),
			}
		}
	}
	if s.LastStep != nil {
		ls := *s.LastStep
		cp.LastStep = &ls
	}
	return &cp
}

func validateState(s *GameState) error {
	if s == nil {
		return errors.New("nil backgammon state")
	}
	if len(s.Seats) != 2 {
		return errors.New("backgammon state requires 2 seats")
	}
	if s.Turn != 0 && s.Turn != 1 {
		return errors.New("invalid turn seat")
	}
	if s.Bar[0] < 0 || s.Bar[1] < 0 || s.BorneOff[0] < 0 || s.BorneOff[1] < 0 {
		return errors.New("negative checker count")
	}
	if s.Bar[0] > 15 || s.Bar[1] > 15 || s.BorneOff[0] > 15 || s.BorneOff[1] > 15 {
		return errors.New("checker count exceeds 15")
	}
	for i, v := range s.Points {
		if v < -15 || v > 15 {
			return fmt.Errorf("invalid checker count %d at point %d", v, i)
		}
	}
	if s.CubeValue < 1 || s.CubeValue > 64 {
		return errors.New("invalid cube value")
	}
	if s.CubeOwner < -1 || s.CubeOwner > 1 || s.CubeOfferer < -1 || s.CubeOfferer > 1 {
		return errors.New("invalid cube seat reference")
	}
	if len(s.RemainingDice) > 4 {
		return errors.New("too many remaining dice")
	}
	for _, d := range s.RemainingDice {
		if d < 1 || d > 6 {
			return fmt.Errorf("invalid die value %d", d)
		}
	}
	switch s.Phase {
	case PhaseRolling, PhaseMoving, PhaseCubeResponse, PhaseGameOver, PhaseFinished:
	default:
		return fmt.Errorf("invalid phase %q", s.Phase)
	}
	return nil
}

func signFor(seat int) int {
	if seat == 0 {
		return 1
	}
	return -1
}

func allInHomeBoard(points [24]int, bar [2]int, seat int) bool {
	if bar[seat] > 0 {
		return false
	}
	if seat == 0 {
		for i := 6; i < 24; i++ {
			if points[i] > 0 {
				return false
			}
		}
		return true
	}
	for i := 0; i < 18; i++ {
		if points[i] < 0 {
			return false
		}
	}
	return true
}

func hasCheckerFurtherBack(points [24]int, seat, idx int) bool {
	if seat == 0 {
		for i := idx + 1; i <= 5; i++ {
			if points[i] > 0 {
				return true
			}
		}
		return false
	}
	for i := idx - 1; i >= 18; i-- {
		if points[i] < 0 {
			return true
		}
	}
	return false
}

func canLandOn(points [24]int, seat, target int) bool {
	v := points[target]
	if seat == 0 {
		return v >= -1
	}
	return v <= 1
}

func singleDieSteps(points [24]int, bar [2]int, seat, die int) []Step {
	if die < 1 || die > 6 {
		return nil
	}
	// Mandatory bar re-entry.
	if bar[seat] > 0 {
		target := 24 - die
		if seat == 1 {
			target = die - 1
		}
		if canLandOn(points, seat, target) {
			hit := (seat == 0 && points[target] == -1) || (seat == 1 && points[target] == 1)
			return []Step{{From: BarFrom, To: target, Die: die, Hit: hit}}
		}
		return nil
	}

	homeReady := allInHomeBoard(points, bar, seat)
	steps := make([]Step, 0, 8)
	if seat == 0 {
		for i := 23; i >= 0; i-- {
			if points[i] <= 0 {
				continue
			}
			dest := i - die
			if dest >= 0 {
				if canLandOn(points, 0, dest) {
					steps = append(steps, Step{From: i, To: dest, Die: die, Hit: points[dest] == -1})
				}
			} else if homeReady {
				if dest == -1 || !hasCheckerFurtherBack(points, 0, i) {
					steps = append(steps, Step{From: i, To: BearOffTo, Die: die})
				}
			}
		}
	} else {
		for i := 0; i < 24; i++ {
			if points[i] >= 0 {
				continue
			}
			dest := i + die
			if dest < 24 {
				if canLandOn(points, 1, dest) {
					steps = append(steps, Step{From: i, To: dest, Die: die, Hit: points[dest] == 1})
				}
			} else if homeReady {
				if dest == 24 || !hasCheckerFurtherBack(points, 1, i) {
					steps = append(steps, Step{From: i, To: BearOffTo, Die: die})
				}
			}
		}
	}
	return steps
}

func applyStepRaw(points [24]int, bar [2]int, borneOff [2]int, seat int, step Step) ([24]int, [2]int, [2]int, bool) {
	p := points
	b := bar
	bo := borneOff
	sgn := signFor(seat)

	if step.From == BarFrom {
		b[seat]--
	} else {
		p[step.From] -= sgn
	}
	hit := false
	if step.To == BearOffTo {
		bo[seat]++
	} else {
		opp := 1 - seat
		if (seat == 0 && p[step.To] == -1) || (seat == 1 && p[step.To] == 1) {
			p[step.To] = 0
			b[opp]++
			hit = true
		}
		p[step.To] += sgn
	}
	return p, b, bo, hit
}

// GenerateValidTurnSequences returns all maximal legal step sequences from the given board and dice,
// enforcing must-use-both-dice and must-use-higher-die rules.
func GenerateValidTurnSequences(points [24]int, bar [2]int, borneOff [2]int, seat int, dice []int) [][]Step {
	if len(dice) == 0 {
		return nil
	}
	var all [][]Step
	maxLen := 0

	var dfs func(p [24]int, b [2]int, bo [2]int, rem []int, path []Step)
	dfs = func(p [24]int, b [2]int, bo [2]int, rem []int, path []Step) {
		if bo[seat] == 15 || len(rem) == 0 {
			if len(path) > 0 {
				if len(path) > maxLen {
					maxLen = len(path)
				}
				cp := append([]Step(nil), path...)
				all = append(all, cp)
			}
			return
		}
		triedDie := [7]bool{}
		foundMove := false
		for idx, die := range rem {
			if die < 1 || die > 6 || triedDie[die] {
				continue
			}
			triedDie[die] = true
			candidates := singleDieSteps(p, b, seat, die)
			if len(candidates) == 0 {
				continue
			}
			foundMove = true
			nextRem := make([]int, 0, len(rem)-1)
			nextRem = append(nextRem, rem[:idx]...)
			nextRem = append(nextRem, rem[idx+1:]...)
			for _, st := range candidates {
				np, nb, nbo, _ := applyStepRaw(p, b, bo, seat, st)
				dfs(np, nb, nbo, nextRem, append(path, st))
			}
		}
		if !foundMove && len(path) > 0 {
			if len(path) > maxLen {
				maxLen = len(path)
			}
			cp := append([]Step(nil), path...)
			all = append(all, cp)
		}
	}

	dfs(points, bar, borneOff, dice, nil)
	if len(all) == 0 {
		return nil
	}

	// Keep only maximal-length sequences (must use as many dice as possible).
	maximal := make([][]Step, 0, len(all))
	for _, seq := range all {
		if len(seq) == maxLen {
			maximal = append(maximal, seq)
		}
	}

	// Must-play-higher-die rule when only 1 die out of 2 distinct dice can be played.
	if maxLen == 1 && len(dice) == 2 && dice[0] != dice[1] {
		high := dice[0]
		if dice[1] > high {
			high = dice[1]
		}
		highOnly := make([][]Step, 0, len(maximal))
		for _, seq := range maximal {
			if seq[0].Die == high {
				highOnly = append(highOnly, seq)
			}
		}
		if len(highOnly) > 0 {
			return highOnly
		}
	}
	return maximal
}

// LegalSteps returns the deduplicated valid first steps for the active turn state.
func LegalSteps(s *GameState) []Step {
	if s == nil || s.Phase != PhaseMoving || len(s.RemainingDice) == 0 {
		return nil
	}
	seqs := GenerateValidTurnSequences(s.Points, s.Bar, s.BorneOff, s.Turn, s.RemainingDice)
	if len(seqs) == 0 {
		return nil
	}
	type stepKey struct{ from, to, die int }
	seen := make(map[stepKey]bool, len(seqs))
	out := make([]Step, 0, len(seqs))
	for _, seq := range seqs {
		st := seq[0]
		k := stepKey{st.From, st.To, st.Die}
		if !seen[k] {
			seen[k] = true
			out = append(out, st)
		}
	}
	return out
}

func canOfferDouble(s *GameState, seat int) bool {
	if !s.Options.DoublingCube || s.Phase != PhaseRolling || s.Turn != seat {
		return false
	}
	if s.CubeValue >= 64 {
		return false
	}
	return s.CubeOwner == -1 || s.CubeOwner == seat
}

func loserHasCheckerInWinnerHome(points [24]int, winner int) bool {
	if winner == 0 {
		for i := 0; i <= 5; i++ {
			if points[i] < 0 {
				return true
			}
		}
		return false
	}
	for i := 18; i <= 23; i++ {
		if points[i] > 0 {
			return true
		}
	}
	return false
}

func finishGame(next *GameState, winner int, dropped bool, events *[]cards.BanterEvent) {
	loser := 1 - winner
	mult := 1
	winType := "standard"
	if dropped {
		winType = "drop"
	} else if next.BorneOff[loser] == 0 {
		if next.Bar[loser] > 0 || loserHasCheckerInWinnerHome(next.Points, winner) {
			mult = 3
			winType = "backgammon"
			next.Backgammons[winner]++
		} else {
			mult = 2
			winType = "gammon"
			next.Gammons[winner]++
		}
		*events = append(*events, EventGammon)
	}
	pts := mult * next.CubeValue
	next.MatchScores[winner] += pts
	next.LastWinType = winType
	next.LastPointsWon = pts
	next.RemainingDice = nil
	next.PendingSteps = nil
	next.TurnUndoStack = nil

	if next.MatchScores[winner] >= next.Options.MatchTarget {
		next.Phase = PhaseFinished
		next.WinnerSeat = winner
		next.LastBanner = fmt.Sprintf("%s wins the match %d–%d (%s)!", next.Seats[winner].DisplayName, next.MatchScores[winner], next.MatchScores[loser], winType)
		if winner == 0 {
			*events = append(*events, cards.EventWinRound)
		} else {
			*events = append(*events, cards.EventLoseRound)
		}
	} else {
		next.Phase = PhaseGameOver
		next.LastBanner = fmt.Sprintf("%s wins Game %d (+%d, %s)!", next.Seats[winner].DisplayName, next.GameNumber, pts, winType)
	}
}

// ApplyAction validates and applies a Backgammon action for seatIndex.
func ApplyAction(state *GameState, seatIndex int, act Action) (*GameState, []cards.BanterEvent, error) {
	if err := validateState(state); err != nil {
		return nil, nil, err
	}
	if state.Phase == PhaseFinished {
		return nil, nil, errors.New("match already finished")
	}
	events := make([]cards.BanterEvent, 0, 2)
	next := cloneState(state)

	switch act.Type {
	case ActionNextGame:
		if seatIndex != 0 && seatIndex != 1 {
			return nil, nil, errors.New("invalid seat")
		}
		if state.Phase != PhaseGameOver {
			return nil, nil, errors.New("not between games")
		}
		next.GameNumber++
		newGameBoard(next)
		return next, events, nil

	case ActionRoll:
		if state.Phase != PhaseRolling {
			return nil, nil, errors.New("cannot roll in current phase")
		}
		if seatIndex != state.Turn {
			return nil, nil, errors.New("not your turn")
		}
		next.RollSeq++
		rng := rand.New(rand.NewPCG(next.Seed^uint64(next.RollSeq)*1664525, uint64(next.MoveCount+next.GameNumber*31+1)*0x9e3779b97f4a7c15))
		d1 := rng.IntN(6) + 1
		d2 := rng.IntN(6) + 1
		next.Dice = [2]int{d1, d2}
		next.PendingSteps = nil
		next.TurnUndoStack = nil
		next.LastTurnBlocked = false
		if d1 == d2 {
			next.RemainingDice = []int{d1, d1, d1, d1}
			events = append(events, EventDoubles)
		} else {
			next.RemainingDice = []int{d1, d2}
		}
		next.Phase = PhaseMoving
		if len(LegalSteps(next)) == 0 {
			next.LastTurnBlocked = true
			events = append(events, EventBlocked)
			actor := next.Seats[seatIndex].DisplayName
			next.Turn = 1 - seatIndex
			next.Phase = PhaseRolling
			next.RemainingDice = nil
			next.LastBanner = fmt.Sprintf("%s rolled %d–%d — no legal moves! %s to roll.", actor, d1, d2, next.Seats[next.Turn].DisplayName)
		} else if d1 == d2 {
			next.LastBanner = fmt.Sprintf("%s rolled double %ds! 4 moves.", next.Seats[seatIndex].DisplayName, d1)
		} else {
			next.LastBanner = fmt.Sprintf("%s rolled %d and %d.", next.Seats[seatIndex].DisplayName, d1, d2)
		}
		return next, events, nil

	case ActionOfferDouble:
		if !canOfferDouble(state, seatIndex) {
			return nil, nil, errors.New("cannot offer double right now")
		}
		next.CubeOfferer = seatIndex
		next.Turn = 1 - seatIndex
		next.Phase = PhaseCubeResponse
		next.LastBanner = fmt.Sprintf("%s offers to double to %d!", next.Seats[seatIndex].DisplayName, next.CubeValue*2)
		return next, events, nil

	case ActionAcceptDouble:
		if state.Phase != PhaseCubeResponse || seatIndex != state.Turn {
			return nil, nil, errors.New("no double to accept")
		}
		if state.CubeOfferer != 0 && state.CubeOfferer != 1 {
			return nil, nil, errors.New("invalid cube offerer")
		}
		next.CubeValue *= 2
		next.CubeOwner = seatIndex
		next.Turn = state.CubeOfferer
		next.CubeOfferer = -1
		next.Phase = PhaseRolling
		next.LastBanner = fmt.Sprintf("%s accepts %d× cube! %s to roll.", next.Seats[seatIndex].DisplayName, next.CubeValue, next.Seats[next.Turn].DisplayName)
		return next, events, nil

	case ActionDropDouble:
		if state.Phase != PhaseCubeResponse || seatIndex != state.Turn {
			return nil, nil, errors.New("no double to drop")
		}
		if state.CubeOfferer != 0 && state.CubeOfferer != 1 {
			return nil, nil, errors.New("invalid cube offerer")
		}
		winner := state.CubeOfferer
		finishGame(next, winner, true, &events)
		return next, events, nil

	case ActionMove:
		if state.Phase != PhaseMoving || seatIndex != state.Turn {
			return nil, nil, errors.New("cannot move right now")
		}
		legal := LegalSteps(state)
		var matched *Step
		for i := range legal {
			if legal[i].From == act.From && legal[i].To == act.To && legal[i].Die == act.Die {
				matched = &legal[i]
				break
			}
		}
		if matched == nil {
			return nil, nil, errors.New("illegal backgammon move")
		}
		next.TurnUndoStack = append(next.TurnUndoStack, TurnSnapshot{
			Points:        next.Points,
			Bar:           next.Bar,
			BorneOff:      next.BorneOff,
			RemainingDice: append([]int(nil), next.RemainingDice...),
		})
		np, nb, nbo, hit := applyStepRaw(next.Points, next.Bar, next.BorneOff, seatIndex, *matched)
		next.Points = np
		next.Bar = nb
		next.BorneOff = nbo
		next.PipCounts = ComputePipCounts(np, nb)
		dieIdx := slices.Index(next.RemainingDice, matched.Die)
		if dieIdx >= 0 {
			next.RemainingDice = append(next.RemainingDice[:dieIdx], next.RemainingDice[dieIdx+1:]...)
		}
		stepCopy := *matched
		stepCopy.Hit = hit
		next.PendingSteps = append(next.PendingSteps, stepCopy)
		next.LastStep = &stepCopy
		next.MoveCount++
		if hit {
			next.BarHits[seatIndex]++
			events = append(events, EventHitBar)
		}

		if next.BorneOff[seatIndex] == 15 {
			finishGame(next, seatIndex, false, &events)
			return next, events, nil
		}
		if len(LegalSteps(next)) == 0 {
			next.LastBanner = "No moves left — confirm turn to pass dice."
		} else if hit {
			next.LastBanner = fmt.Sprintf("%s hit a blot and sent it to the Bar!", next.Seats[seatIndex].DisplayName)
		}
		return next, events, nil

	case ActionUndoStep:
		if state.Phase != PhaseMoving || seatIndex != state.Turn || len(state.TurnUndoStack) == 0 {
			return nil, nil, errors.New("nothing to undo")
		}
		top := next.TurnUndoStack[len(next.TurnUndoStack)-1]
		next.TurnUndoStack = next.TurnUndoStack[:len(next.TurnUndoStack)-1]
		next.Points = top.Points
		next.Bar = top.Bar
		next.BorneOff = top.BorneOff
		next.RemainingDice = top.RemainingDice
		next.PipCounts = ComputePipCounts(next.Points, next.Bar)
		if len(next.PendingSteps) > 0 {
			last := next.PendingSteps[len(next.PendingSteps)-1]
			next.PendingSteps = next.PendingSteps[:len(next.PendingSteps)-1]
			if last.Hit && next.BarHits[seatIndex] > 0 {
				next.BarHits[seatIndex]--
			}
			if next.MoveCount > 0 {
				next.MoveCount--
			}
		}
		next.LastStep = nil
		next.LastBanner = "Undid last step."
		return next, events, nil

	case ActionConfirmTurn:
		if state.Phase != PhaseMoving || seatIndex != state.Turn {
			return nil, nil, errors.New("cannot confirm turn right now")
		}
		if len(LegalSteps(state)) > 0 {
			return nil, nil, errors.New("must play remaining legal dice first")
		}
		next.Turn = 1 - seatIndex
		next.Phase = PhaseRolling
		next.RemainingDice = nil
		next.PendingSteps = nil
		next.TurnUndoStack = nil
		next.LastTurnBlocked = false
		next.LastBanner = fmt.Sprintf("%s to roll.", next.Seats[next.Turn].DisplayName)
		return next, events, nil

	default:
		return nil, nil, fmt.Errorf("unknown backgammon action %q", act.Type)
	}
}

// SnapshotForSeat builds the public snapshot for viewerSeat.
func SnapshotForSeat(s *GameState, viewerSeat int) SeatSnapshot {
	legal := LegalSteps(s)
	if legal == nil {
		legal = make([]Step, 0)
	}
	remDice := make([]int, len(s.RemainingDice))
	copy(remDice, s.RemainingDice)
	pending := make([]Step, len(s.PendingSteps))
	copy(pending, s.PendingSteps)
	return SeatSnapshot{
		Seed:            s.Seed,
		Options:         s.Options,
		Seats:           append([]cards.Seat(nil), s.Seats...),
		ViewerSeat:      viewerSeat,
		Points:          s.Points,
		Bar:             s.Bar,
		BorneOff:        s.BorneOff,
		PipCounts:       s.PipCounts,
		Turn:            s.Turn,
		Phase:           s.Phase,
		GameNumber:      s.GameNumber,
		RollSeq:         s.RollSeq,
		Dice:            s.Dice,
		RemainingDice:   remDice,
		PendingSteps:    pending,
		LegalSteps:      legal,
		CanUndoStep:     s.Phase == PhaseMoving && s.Turn == viewerSeat && len(s.TurnUndoStack) > 0,
		CanConfirmTurn:  s.Phase == PhaseMoving && s.Turn == viewerSeat && len(legal) == 0,
		CanOfferDouble:  canOfferDouble(s, viewerSeat),
		CubeValue:       s.CubeValue,
		CubeOwner:       s.CubeOwner,
		CubeOfferer:     s.CubeOfferer,
		MatchScores:     s.MatchScores,
		WinnerSeat:      s.WinnerSeat,
		LastWinType:     s.LastWinType,
		LastPointsWon:   s.LastPointsWon,
		LastTurnBlocked: s.LastTurnBlocked,
		Gammons:         s.Gammons,
		Backgammons:     s.Backgammons,
		BarHits:         s.BarHits,
		MoveCount:       s.MoveCount,
		LastBanner:      s.LastBanner,
		LastStep:        s.LastStep,
	}
}

// ActiveSeat returns the seat index whose turn it is.
func (s *GameState) ActiveSeat() int {
	return s.Turn
}

// CanSeatAct reports whether seatIndex may submit a Backgammon action right now.
// During PhaseGameOver either seated human may advance to the next game.
func (s *GameState) CanSeatAct(seatIndex int) bool {
	if s == nil || s.Phase == PhaseFinished || (seatIndex != 0 && seatIndex != 1) {
		return false
	}
	if s.Phase == PhaseGameOver {
		return true
	}
	return seatIndex == s.Turn
}

// CanBotAct reports whether a CPU occupying seatIndex should actively take a turn.
func (s *GameState) CanBotAct(seatIndex int) bool {
	return s != nil && s.Phase != PhaseFinished && s.Phase != PhaseGameOver && seatIndex == s.Turn
}

// SyncSeat updates seat metadata inside the authoritative game state.
func (s *GameState) SyncSeat(seatIndex int, seat cards.Seat) {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return
	}
	s.Seats[seatIndex] = seat
}

// Summary returns the match summary for stats recording.
func Summary(s *GameState) MatchSummary {
	return MatchSummary{
		WinnerSeat:  s.WinnerSeat,
		IsTie:       false,
		MatchScores: s.MatchScores,
		Gammons:     s.Gammons,
		Backgammons: s.Backgammons,
		BarHits:     s.BarHits,
	}
}
