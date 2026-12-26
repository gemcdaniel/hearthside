package ginrummy

import (
	"errors"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	numSeats       = 2
	handSize       = 10
	wallStockLimit = 2
	knockThreshold = 10
	ginBonus       = 25
	bigGinBonus    = 31
	undercutBonus  = 25
	minTargetScore = 25
	maxTargetScore = 500
)

// Phase represents the lifecycle phase of a Gin Rummy match.
type Phase string

// Gin Rummy match phases.
const (
	PhaseFirstDraw   Phase = "first_draw"
	PhaseDraw        Phase = "draw"
	PhaseDiscard     Phase = "discard"
	PhaseHandSummary Phase = "hand_summary"
	PhaseFinished    Phase = "finished"
)

// ActionKind identifies the player action submitted to ApplyAction.
type ActionKind string

// Gin Rummy action kinds.
const (
	ActionPassUpcard  ActionKind = "pass_upcard"
	ActionDrawStock   ActionKind = "draw_stock"
	ActionDrawDiscard ActionKind = "draw_discard"
	ActionDiscard     ActionKind = "discard"
	ActionKnock       ActionKind = "knock"
	ActionNextHand    ActionKind = "next_hand"
)

// Outcome describes how a Gin Rummy hand ended.
type Outcome string

// Gin Rummy hand outcomes.
const (
	OutcomeGin      Outcome = "gin"
	OutcomeBigGin   Outcome = "big_gin"
	OutcomeKnock    Outcome = "knock"
	OutcomeUndercut Outcome = "undercut"
	OutcomeWallDraw Outcome = "wall_draw"
)

// Action represents a single Gin Rummy move.
type Action struct {
	Kind ActionKind  `json:"kind"`
	Card *cards.Card `json:"card,omitempty"`
}

// Variant selects the Gin Rummy knock/scoring ruleset (D75).
type Variant string

// Supported Gin Rummy variants.
const (
	VariantStandard    Variant = "standard"
	VariantStraightGin Variant = "straight_gin"
	VariantOklahoma    Variant = "oklahoma"
)

// Options configures a Gin Rummy match (D75).
type Options struct {
	TargetScore int     `json:"targetScore,omitempty"`
	Variant     Variant `json:"variant,omitempty"`
}

// HandResult stores full reveal and scoring details after a hand ends.
type HandResult struct {
	Outcome          Outcome        `json:"outcome"`
	KnockerSeat      int            `json:"knockerSeat"`
	ScoringSeat      int            `json:"scoringSeat"`
	PointsAwarded    int            `json:"pointsAwarded"`
	KnockerMelds     [][]cards.Card `json:"knockerMelds"`
	KnockerDeadwood  []cards.Card   `json:"knockerDeadwood"`
	KnockerDWPoints  int            `json:"knockerDWPoints"`
	DefenderMelds    [][]cards.Card `json:"defenderMelds"`
	DefenderDeadwood []cards.Card   `json:"defenderDeadwood"`
	DefenderDWPoints int            `json:"defenderDWPoints"`
	LaidOff          []cards.Card   `json:"laidOff,omitempty"`
}

// GameState stores the complete, serializable authoritative state of a Gin Rummy match.
type GameState struct {
	Seed             uint64         `json:"seed"`
	Seats            []cards.Seat   `json:"seats"`
	Phase            Phase          `json:"phase"`
	HandNumber       int            `json:"handNumber"`
	DealerSeat       int            `json:"dealerSeat"`
	Hands            [][]cards.Card `json:"hands"`
	Stock            []cards.Card   `json:"stock"`
	Discard          []cards.Card   `json:"discard"`
	DrawnFromDiscard *cards.Card    `json:"drawnFromDiscard,omitempty"`
	FirstDrawPasses  int            `json:"firstDrawPasses"`
	MustDrawStock    bool           `json:"mustDrawStock"`
	OppPickups       [][]cards.Card `json:"oppPickups"`
	OppDiscards      [][]cards.Card `json:"oppDiscards"`
	ActiveSeatIndex  int            `json:"activeSeat"`
	Scores           [2]int         `json:"scores"`
	Gins             [2]int         `json:"gins,omitempty"`
	Undercuts        [2]int         `json:"undercuts,omitempty"`
	TargetScore      int            `json:"targetScore"`
	Variant          Variant        `json:"variant,omitempty"`
	MaxKnockDeadwood int            `json:"maxKnockDeadwood"`
	DoublePoints     bool           `json:"doublePoints,omitempty"`
	LastHandResult   *HandResult    `json:"lastHandResult,omitempty"`
	WinnerSeat       int            `json:"winnerSeat"`
	TurnCount        int            `json:"turnCount"`
	RNGState         uint64         `json:"rngState"`
}

// ActiveSeat implements cardrooms.GameState. Returns -1 during hand_summary/finished.
func (s *GameState) ActiveSeat() int {
	if s == nil {
		return -1
	}
	switch s.Phase {
	case PhaseFirstDraw, PhaseDraw, PhaseDiscard:
		return s.ActiveSeatIndex
	default:
		return -1
	}
}

// CanSeatAct implements cardrooms.MultiSeatGameState.
func (s *GameState) CanSeatAct(seatIndex int) bool {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return false
	}
	switch s.Phase {
	case PhaseFirstDraw, PhaseDraw, PhaseDiscard:
		return s.ActiveSeatIndex == seatIndex
	case PhaseHandSummary:
		return s.Seats[seatIndex].Kind == cards.SeatHuman
	default:
		return false
	}
}

// SyncSeat updates seat metadata inside the authoritative game state.
func (s *GameState) SyncSeat(seatIndex int, seat cards.Seat) {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return
	}
	seat.Index = seatIndex
	seat.Hand = nil
	if seat.Expression == "" {
		seat.Expression = cards.ExprIdle
	}
	s.Seats[seatIndex] = seat
}

// PublicSeatSummary exposes non-secret player metadata, hand count, and score.
type PublicSeatSummary struct {
	Index       int               `json:"index"`
	Kind        cards.SeatKind    `json:"kind"`
	UserID      string            `json:"userId,omitempty"`
	CharacterID cards.CharacterID `json:"characterId,omitempty"`
	DisplayName string            `json:"displayName"`
	Difficulty  cards.Difficulty  `json:"difficulty,omitempty"`
	Connected   bool              `json:"connected"`
	Expression  cards.Expression  `json:"expression"`
	HandCount   int               `json:"handCount"`
	Score       int               `json:"score"`
}

// SeatSnapshot is the hidden-hand-safe view delivered strictly to ViewerSeat.
type SeatSnapshot struct {
	Phase            Phase               `json:"phase"`
	HandNumber       int                 `json:"handNumber"`
	DealerSeat       int                 `json:"dealerSeat"`
	ViewerSeat       int                 `json:"viewerSeat"`
	ActiveSeat       int                 `json:"activeSeat"`
	MyHand           []cards.Card        `json:"myHand"`
	SelfEval         HandEval            `json:"selfEval"`
	CanPassUpcard    bool                `json:"canPassUpcard"`
	CanDrawStock     bool                `json:"canDrawStock"`
	CanDrawDiscard   bool                `json:"canDrawDiscard"`
	LegalDiscards    []cards.Card        `json:"legalDiscards"`
	CanKnock         bool                `json:"canKnock"`
	CanGin           bool                `json:"canGin"`
	CanBigGin        bool                `json:"canBigGin"`
	KnockDiscards    []cards.Card        `json:"knockDiscards"`
	GinDiscards      []cards.Card        `json:"ginDiscards,omitempty"`
	DiscardTop       *cards.Card         `json:"discardTop,omitempty"`
	DiscardCount     int                 `json:"discardCount"`
	StockCount       int                 `json:"stockCount"`
	Scores           [2]int              `json:"scores"`
	TargetScore      int                 `json:"targetScore"`
	Variant          Variant             `json:"variant,omitempty"`
	MaxKnockDeadwood int                 `json:"maxKnockDeadwood"`
	DoublePoints     bool                `json:"doublePoints,omitempty"`
	CanNextHand      bool                `json:"canNextHand"`
	LastHandResult   *HandResult         `json:"lastHandResult,omitempty"`
	Seats            []PublicSeatSummary `json:"seats"`
	WinnerSeat       int                 `json:"winnerSeat"`
	TurnCount        int                 `json:"turnCount"`
}

// RoundSummary holds final Gin Rummy match results once Phase == PhaseFinished.
type RoundSummary struct {
	WinnerSeat  int                 `json:"winnerSeat"`
	Scores      [2]int              `json:"scores"`
	Gins        [2]int              `json:"gins,omitempty"`
	Undercuts   [2]int              `json:"undercuts,omitempty"`
	HandNumber  int                 `json:"handNumber"`
	TargetScore int                 `json:"targetScore"`
	Seats       []PublicSeatSummary `json:"seats"`
}

// NewGame initializes a deterministic 2-player (1v1) Gin Rummy match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) != numSeats {
		return nil, fmt.Errorf("ginrummy requires exactly %d seats (got %d)", numSeats, len(seats))
	}
	target := opts.TargetScore
	if target == 0 {
		target = DefaultTargetScore
	}
	if target < minTargetScore || target > maxTargetScore {
		return nil, fmt.Errorf("invalid targetScore %d (must be between %d and %d)", target, minTargetScore, maxTargetScore)
	}

	clonedSeats := make([]cards.Seat, numSeats)
	for i, s := range seats {
		s.Index = i
		s.Hand = nil
		if s.Expression == "" {
			s.Expression = cards.ExprIdle
		}
		clonedSeats[i] = s
	}

	variant := opts.Variant
	if variant == "" {
		variant = VariantStandard
	}
	if variant != VariantStandard && variant != VariantStraightGin && variant != VariantOklahoma {
		return nil, fmt.Errorf("invalid variant %q", opts.Variant)
	}

	st := &GameState{
		Seed:             seed,
		Seats:            clonedSeats,
		HandNumber:       1,
		DealerSeat:       0,
		TargetScore:      target,
		Variant:          variant,
		MaxKnockDeadwood: knockThreshold,
		ActiveSeatIndex:  -1,
		WinnerSeat:       -1,
		RNGState:         cards.MaskSafeRNGState(seed ^ 0x243f6a8885a308d3),
	}
	st.dealHand()
	return st, nil
}

func (s *GameState) effectiveKnockLimit() int {
	if s.Variant == VariantStraightGin {
		return 0
	}
	if s.Variant == VariantOklahoma {
		return s.MaxKnockDeadwood
	}
	if s.MaxKnockDeadwood > 0 {
		return s.MaxKnockDeadwood
	}
	return knockThreshold
}

func (s *GameState) dealHand() {
	rng := cards.NewRNG(s.RNGState)
	dealSeed := rng.Uint64()
	s.RNGState = cards.MaskSafeRNGState(rng.Uint64())

	deck := cards.Shuffle(cards.StandardDeck(), dealSeed)
	hands, rem, _ := cards.Deal(deck, numSeats, handSize)
	for i := range hands {
		sortHandAceLow(hands[i])
	}
	s.Hands = hands
	s.Discard = []cards.Card{rem[0]}
	s.Stock = cloneCards(rem[1:])
	s.DoublePoints = false
	switch s.Variant {
	case VariantStraightGin:
		s.MaxKnockDeadwood = 0
	case VariantOklahoma:
		upcard := rem[0]
		switch upcard.Rank {
		case cards.Ace:
			s.MaxKnockDeadwood = 0
		case cards.Jack, cards.Queen, cards.King:
			s.MaxKnockDeadwood = 10
		default:
			s.MaxKnockDeadwood = int(upcard.Rank)
		}
		if upcard.Suit == cards.Spades {
			s.DoublePoints = true
		}
	default:
		s.MaxKnockDeadwood = knockThreshold
	}
	s.DrawnFromDiscard = nil
	s.FirstDrawPasses = 0
	s.MustDrawStock = false
	s.OppPickups = [][]cards.Card{{}, {}}
	s.OppDiscards = [][]cards.Card{{}, {}}
	s.LastHandResult = nil
	s.Phase = PhaseFirstDraw
	s.ActiveSeatIndex = 1 - s.DealerSeat
}

// LegalDiscards returns cards seatIndex may legally discard (excluding DrawnFromDiscard).
func LegalDiscards(s *GameState, seatIndex int) []cards.Card {
	if s == nil || s.Phase != PhaseDiscard || s.ActiveSeatIndex != seatIndex {
		return []cards.Card{}
	}
	hand := s.Hands[seatIndex]
	out := make([]cards.Card, 0, len(hand))
	for _, c := range hand {
		if s.DrawnFromDiscard != nil && c == *s.DrawnFromDiscard {
			continue
		}
		out = append(out, c)
	}
	return out
}

// KnockDiscards returns all cards whose removal leaves seatIndex with <= 10 deadwood.
func KnockDiscards(s *GameState, seatIndex int) []cards.Card {
	if s == nil || s.Phase != PhaseDiscard || s.ActiveSeatIndex != seatIndex {
		return []cards.Card{}
	}
	hand := s.Hands[seatIndex]
	out := []cards.Card{}
	for i, c := range hand {
		if s.DrawnFromDiscard != nil && c == *s.DrawnFromDiscard {
			continue
		}
		rem := make([]cards.Card, 0, len(hand)-1)
		rem = append(rem, hand[:i]...)
		rem = append(rem, hand[i+1:]...)
		if EvaluateHand(rem).DeadwoodPoints <= s.effectiveKnockLimit() {
			out = append(out, c)
		}
	}
	return out
}

// GinDiscards returns all legal discards whose removal leaves seatIndex with 0 deadwood.
func GinDiscards(s *GameState, seatIndex int) []cards.Card {
	if s == nil || s.Phase != PhaseDiscard || s.ActiveSeatIndex != seatIndex {
		return []cards.Card{}
	}
	hand := s.Hands[seatIndex]
	out := []cards.Card{}
	for i, c := range hand {
		if s.DrawnFromDiscard != nil && c == *s.DrawnFromDiscard {
			continue
		}
		rem := make([]cards.Card, 0, len(hand)-1)
		rem = append(rem, hand[:i]...)
		rem = append(rem, hand[i+1:]...)
		if EvaluateHand(rem).DeadwoodPoints == 0 {
			out = append(out, c)
		}
	}
	return out
}

// ApplyAction validates and applies a Gin Rummy action, returning a cloned next state and banter events.
func ApplyAction(s *GameState, seatIndex int, act Action) (*GameState, []cards.BanterEvent, error) {
	if s == nil {
		return nil, nil, errors.New("missing ginrummy state")
	}
	if seatIndex < 0 || seatIndex >= numSeats {
		return nil, nil, fmt.Errorf("invalid seat index %d", seatIndex)
	}

	next := s.Clone()
	switch act.Kind {
	case ActionPassUpcard:
		return applyPassUpcard(next, seatIndex)
	case ActionDrawStock:
		return applyDrawStock(next, seatIndex)
	case ActionDrawDiscard:
		return applyDrawDiscard(next, seatIndex)
	case ActionDiscard:
		if act.Card == nil {
			return nil, nil, errors.New("discard requires card")
		}
		return applyDiscard(next, seatIndex, *act.Card)
	case ActionKnock:
		return applyKnock(next, seatIndex, act.Card)
	case ActionNextHand:
		return applyNextHand(next)
	default:
		return nil, nil, fmt.Errorf("unknown ginrummy action %q", act.Kind)
	}
}

func applyPassUpcard(next *GameState, seatIndex int) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhaseFirstDraw {
		return nil, nil, errors.New("pass_upcard only allowed in first_draw phase")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}
	next.TurnCount++
	next.FirstDrawPasses++
	if next.FirstDrawPasses == 1 {
		next.ActiveSeatIndex = next.DealerSeat
		return next, nil, nil
	}
	// Both passed: non-dealer must draw from stock.
	next.Phase = PhaseDraw
	next.MustDrawStock = true
	next.ActiveSeatIndex = 1 - next.DealerSeat
	return next, nil, nil
}

func applyDrawStock(next *GameState, seatIndex int) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhaseDraw {
		return nil, nil, errors.New("draw_stock only allowed in draw phase")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}
	if len(next.Stock) == 0 {
		return nil, nil, errors.New("stock is empty")
	}
	drawn := next.Stock[len(next.Stock)-1]
	next.Stock = next.Stock[:len(next.Stock)-1]
	next.Hands[seatIndex] = append(next.Hands[seatIndex], drawn)
	sortHandAceLow(next.Hands[seatIndex])
	next.DrawnFromDiscard = nil
	next.MustDrawStock = false
	next.Phase = PhaseDiscard
	next.TurnCount++
	return next, nil, nil
}

func applyDrawDiscard(next *GameState, seatIndex int) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhaseFirstDraw && next.Phase != PhaseDraw {
		return nil, nil, errors.New("draw_discard not allowed in current phase")
	}
	if next.Phase == PhaseDraw && next.MustDrawStock {
		return nil, nil, errors.New("must draw from stock after both players passed upcard")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}
	if len(next.Discard) == 0 {
		return nil, nil, errors.New("discard pile is empty")
	}
	drawn := next.Discard[len(next.Discard)-1]
	next.Discard = next.Discard[:len(next.Discard)-1]
	next.Hands[seatIndex] = append(next.Hands[seatIndex], drawn)
	sortHandAceLow(next.Hands[seatIndex])
	drawnCopy := drawn
	next.DrawnFromDiscard = &drawnCopy
	next.OppPickups[seatIndex] = append(next.OppPickups[seatIndex], drawn)
	next.MustDrawStock = false
	next.Phase = PhaseDiscard
	next.TurnCount++
	return next, []cards.BanterEvent{cards.EventGotBlocked}, nil
}

func applyDiscard(next *GameState, seatIndex int, card cards.Card) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhaseDiscard {
		return nil, nil, errors.New("not in discard phase")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}
	if next.DrawnFromDiscard != nil && card == *next.DrawnFromDiscard {
		return nil, nil, errors.New("cannot immediately discard the card drawn from discard pile")
	}
	idx := indexOfCard(next.Hands[seatIndex], card)
	if idx < 0 {
		return nil, nil, fmt.Errorf("card %s not in hand", card.String())
	}
	next.Hands[seatIndex] = append(next.Hands[seatIndex][:idx], next.Hands[seatIndex][idx+1:]...)
	next.Discard = append(next.Discard, card)
	next.OppDiscards[seatIndex] = append(next.OppDiscards[seatIndex], card)
	next.DrawnFromDiscard = nil
	next.TurnCount++

	// Stock exhaustion (wall draw): when <= 2 cards remain in stock after discarding.
	if len(next.Stock) <= wallStockLimit {
		next.LastHandResult = &HandResult{
			Outcome:          OutcomeWallDraw,
			KnockerSeat:      -1,
			ScoringSeat:      -1,
			KnockerMelds:     [][]cards.Card{},
			KnockerDeadwood:  []cards.Card{},
			DefenderMelds:    [][]cards.Card{},
			DefenderDeadwood: []cards.Card{},
			LaidOff:          []cards.Card{},
		}
		next.Phase = PhaseHandSummary
		next.ActiveSeatIndex = -1
		return next, []cards.BanterEvent{cards.EventBadDraw}, nil
	}

	next.Phase = PhaseDraw
	next.ActiveSeatIndex = 1 - seatIndex
	return next, nil, nil
}

func applyKnock(next *GameState, seatIndex int, discardCard *cards.Card) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhaseDiscard {
		return nil, nil, errors.New("knock only allowed in discard phase")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}

	var knockerEval HandEval
	outcome := OutcomeKnock
	if discardCard == nil {
		// Big Gin attempt: all 11 cards must form valid melds with 0 deadwood.
		ev := EvaluateHand(next.Hands[seatIndex])
		if ev.DeadwoodPoints != 0 {
			return nil, nil, fmt.Errorf("cannot declare Big Gin with %d deadwood", ev.DeadwoodPoints)
		}
		knockerEval = ev
		outcome = OutcomeBigGin
	} else {
		if next.DrawnFromDiscard != nil && *discardCard == *next.DrawnFromDiscard {
			return nil, nil, errors.New("cannot discard the card just drawn from discard pile")
		}
		idx := indexOfCard(next.Hands[seatIndex], *discardCard)
		if idx < 0 {
			return nil, nil, fmt.Errorf("card %s not in hand", discardCard.String())
		}
		rem := make([]cards.Card, 0, len(next.Hands[seatIndex])-1)
		rem = append(rem, next.Hands[seatIndex][:idx]...)
		rem = append(rem, next.Hands[seatIndex][idx+1:]...)
		ev := EvaluateHand(rem)
		limit := next.effectiveKnockLimit()
		if ev.DeadwoodPoints > limit {
			return nil, nil, fmt.Errorf("cannot knock with %d deadwood (max %d)", ev.DeadwoodPoints, limit)
		}
		next.Hands[seatIndex] = rem
		next.Discard = append(next.Discard, *discardCard)
		knockerEval = ev
		if ev.DeadwoodPoints == 0 {
			outcome = OutcomeGin
		}
	}

	defSeat := 1 - seatIndex
	defEval := EvaluateHand(next.Hands[defSeat])
	updatedMelds := knockerEval.Melds
	defRemaining := defEval.Deadwood
	var laidOff []cards.Card

	// Lay-offs apply only on a standard Knock (not Gin or Big Gin).
	if outcome == OutcomeKnock {
		updatedMelds, defRemaining, laidOff = ApplyLayoffs(knockerEval.Melds, defEval.Deadwood)
	}
	defDW := 0
	for _, c := range defRemaining {
		defDW += DeadwoodValue(c)
	}

	scoringSeat := seatIndex
	pts := 0
	var events []cards.BanterEvent
	switch outcome {
	case OutcomeBigGin:
		pts = bigGinBonus + defDW
		next.Gins[scoringSeat]++
		events = append(events, cards.EventBigPlay)
	case OutcomeGin:
		pts = ginBonus + defDW
		next.Gins[scoringSeat]++
		events = append(events, cards.EventBigPlay)
	default:
		if knockerEval.DeadwoodPoints < defDW {
			pts = defDW - knockerEval.DeadwoodPoints
		} else {
			outcome = OutcomeUndercut
			scoringSeat = defSeat
			pts = undercutBonus + (knockerEval.DeadwoodPoints - defDW)
			next.Undercuts[scoringSeat]++
			events = append(events, cards.EventBigPlay)
		}
	}

	if next.DoublePoints {
		pts *= 2
	}
	next.Scores[scoringSeat] += pts
	next.DrawnFromDiscard = nil
	next.TurnCount++
	next.LastHandResult = &HandResult{
		Outcome:          outcome,
		KnockerSeat:      seatIndex,
		ScoringSeat:      scoringSeat,
		PointsAwarded:    pts,
		KnockerMelds:     updatedMelds,
		KnockerDeadwood:  knockerEval.Deadwood,
		KnockerDWPoints:  knockerEval.DeadwoodPoints,
		DefenderMelds:    defEval.Melds,
		DefenderDeadwood: defRemaining,
		DefenderDWPoints: defDW,
		LaidOff:          laidOff,
	}

	if next.Scores[scoringSeat] >= next.TargetScore {
		next.Phase = PhaseFinished
		next.WinnerSeat = scoringSeat
		next.ActiveSeatIndex = -1
		events = append(events, cards.EventWinRound)
	} else {
		next.Phase = PhaseHandSummary
		next.ActiveSeatIndex = -1
	}
	return next, events, nil
}

func applyNextHand(next *GameState) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhaseHandSummary {
		return nil, nil, errors.New("not in hand_summary phase")
	}
	next.HandNumber++
	if next.LastHandResult != nil && next.LastHandResult.ScoringSeat >= 0 {
		// Winner of previous hand deals next hand (or rotates on wall draw).
		next.DealerSeat = next.LastHandResult.ScoringSeat
	} else {
		next.DealerSeat = 1 - next.DealerSeat
	}
	next.dealHand()
	return next, []cards.BanterEvent{cards.EventGameStart}, nil
}

// SnapshotForSeat returns the hidden-hand-safe view strictly for viewerSeat.
func SnapshotForSeat(s *GameState, viewerSeat int) SeatSnapshot {
	if s == nil {
		return SeatSnapshot{WinnerSeat: -1}
	}
	seats := make([]PublicSeatSummary, len(s.Seats))
	for i, seat := range s.Seats {
		seats[i] = PublicSeatSummary{
			Index:       seat.Index,
			Kind:        seat.Kind,
			UserID:      seat.UserID,
			CharacterID: seat.CharacterID,
			DisplayName: seat.DisplayName,
			Difficulty:  seat.Difficulty,
			Connected:   seat.Connected,
			Expression:  seat.Expression,
			HandCount:   len(s.Hands[i]),
			Score:       s.Scores[i],
		}
	}

	myHand := []cards.Card{}
	var selfEval HandEval
	var canKnock, canGin, canBigGin bool
	var knockDiscards []cards.Card
	var ginDiscards []cards.Card
	if viewerSeat >= 0 && viewerSeat < len(s.Hands) {
		myHand = cloneCards(s.Hands[viewerSeat])
		selfEval = EvaluateHand(myHand)
		if s.Phase == PhaseDiscard && s.ActiveSeatIndex == viewerSeat {
			var bestEval HandEval
			_, bestEval, canKnock, canGin, canBigGin = BestKnockDiscard(myHand, s.DrawnFromDiscard)
			if canKnock && !canBigGin {
				canKnock = bestEval.DeadwoodPoints <= s.effectiveKnockLimit()
			}
			knockDiscards = KnockDiscards(s, viewerSeat)
			ginDiscards = GinDiscards(s, viewerSeat)
		}
	}
	if knockDiscards == nil {
		knockDiscards = []cards.Card{}
	}
	if ginDiscards == nil {
		ginDiscards = []cards.Card{}
	}

	var topDiscard *cards.Card
	if len(s.Discard) > 0 {
		c := s.Discard[len(s.Discard)-1]
		topDiscard = &c
	}

	var res *HandResult
	if (s.Phase == PhaseHandSummary || s.Phase == PhaseFinished) && s.LastHandResult != nil {
		cp := *s.LastHandResult
		res = &cp
	}

	isActive := s.ActiveSeatIndex == viewerSeat
	return SeatSnapshot{
		Phase:            s.Phase,
		HandNumber:       s.HandNumber,
		DealerSeat:       s.DealerSeat,
		ViewerSeat:       viewerSeat,
		ActiveSeat:       s.ActiveSeat(),
		MyHand:           myHand,
		SelfEval:         selfEval,
		CanPassUpcard:    isActive && s.Phase == PhaseFirstDraw,
		CanDrawStock:     isActive && s.Phase == PhaseDraw && len(s.Stock) > 0,
		CanDrawDiscard:   isActive && (s.Phase == PhaseFirstDraw || (s.Phase == PhaseDraw && !s.MustDrawStock)) && len(s.Discard) > 0,
		LegalDiscards:    LegalDiscards(s, viewerSeat),
		CanKnock:         canKnock,
		CanGin:           canGin,
		CanBigGin:        canBigGin,
		KnockDiscards:    knockDiscards,
		GinDiscards:      ginDiscards,
		DiscardTop:       topDiscard,
		DiscardCount:     len(s.Discard),
		StockCount:       len(s.Stock),
		Scores:           s.Scores,
		TargetScore:      s.TargetScore,
		Variant:          s.Variant,
		MaxKnockDeadwood: s.effectiveKnockLimit(),
		DoublePoints:     s.DoublePoints,
		CanNextHand:      s.Phase == PhaseHandSummary,
		LastHandResult:   res,
		Seats:            seats,
		WinnerSeat:       s.WinnerSeat,
		TurnCount:        s.TurnCount,
	}
}

// Summary returns the final public match summary.
func Summary(s *GameState) RoundSummary {
	snap := SnapshotForSeat(s, -1)
	var gins, undercuts [2]int
	if s != nil {
		gins = s.Gins
		undercuts = s.Undercuts
	}
	return RoundSummary{
		WinnerSeat:  snap.WinnerSeat,
		Scores:      snap.Scores,
		Gins:        gins,
		Undercuts:   undercuts,
		HandNumber:  snap.HandNumber,
		TargetScore: snap.TargetScore,
		Seats:       snap.Seats,
	}
}

// Clone returns a deep copy of GameState.
func (s *GameState) Clone() *GameState {
	if s == nil {
		return nil
	}
	seats := make([]cards.Seat, len(s.Seats))
	copy(seats, s.Seats)
	hands := make([][]cards.Card, len(s.Hands))
	for i := range s.Hands {
		hands[i] = cloneCards(s.Hands[i])
	}
	pickups := make([][]cards.Card, len(s.OppPickups))
	for i := range s.OppPickups {
		pickups[i] = cloneCards(s.OppPickups[i])
	}
	discards := make([][]cards.Card, len(s.OppDiscards))
	for i := range s.OppDiscards {
		discards[i] = cloneCards(s.OppDiscards[i])
	}
	var drawn *cards.Card
	if s.DrawnFromDiscard != nil {
		c := *s.DrawnFromDiscard
		drawn = &c
	}
	var res *HandResult
	if s.LastHandResult != nil {
		cp := *s.LastHandResult
		res = &cp
	}
	return &GameState{
		Seed:             s.Seed,
		Seats:            seats,
		Phase:            s.Phase,
		HandNumber:       s.HandNumber,
		DealerSeat:       s.DealerSeat,
		Hands:            hands,
		Stock:            cloneCards(s.Stock),
		Discard:          cloneCards(s.Discard),
		DrawnFromDiscard: drawn,
		FirstDrawPasses:  s.FirstDrawPasses,
		MustDrawStock:    s.MustDrawStock,
		OppPickups:       pickups,
		OppDiscards:      discards,
		ActiveSeatIndex:  s.ActiveSeatIndex,
		Scores:           s.Scores,
		Gins:             s.Gins,
		Undercuts:        s.Undercuts,
		TargetScore:      s.TargetScore,
		Variant:          s.Variant,
		MaxKnockDeadwood: s.MaxKnockDeadwood,
		DoublePoints:     s.DoublePoints,
		LastHandResult:   res,
		WinnerSeat:       s.WinnerSeat,
		TurnCount:        s.TurnCount,
		RNGState:         s.RNGState,
	}
}

func cloneCards(in []cards.Card) []cards.Card {
	if len(in) == 0 {
		return []cards.Card{}
	}
	out := make([]cards.Card, len(in))
	copy(out, in)
	return out
}

func indexOfCard(list []cards.Card, target cards.Card) int {
	for i, c := range list {
		if c == target {
			return i
		}
	}
	return -1
}
