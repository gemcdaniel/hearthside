package crazyeights

import (
	"errors"
	"fmt"
	"strings"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// DrawRule controls how drawing works when a player draws from the stock pile (D66).
type DrawRule string

// Supported Crazy Eights draw rules.
const (
	DrawOneThenPass   DrawRule = "draw_one_then_pass"
	DrawUntilPlayable DrawRule = "draw_until_playable"
)

// ParseDrawRule normalizes and validates a draw rule string (defaulting empty to draw_one_then_pass).
func ParseDrawRule(raw string) (DrawRule, error) {
	switch DrawRule(strings.ToLower(strings.TrimSpace(raw))) {
	case "", DrawOneThenPass:
		return DrawOneThenPass, nil
	case DrawUntilPlayable:
		return DrawUntilPlayable, nil
	default:
		return "", fmt.Errorf("invalid drawRule %q", raw)
	}
}

// Status reports the lifecycle phase of a Crazy Eights round.
type Status string

// Crazy Eights round statuses.
const (
	StatusPlaying  Status = "playing"
	StatusFinished Status = "finished"
)

// Phase reports the detailed round/match phase for multi-round Crazy Eights (D75).
type Phase string

// Supported Crazy Eights phases.
const (
	PhasePlaying     Phase = "playing"
	PhaseHandSummary Phase = "hand_summary"
	PhaseFinished    Phase = "finished"
)

// ActionKind identifies the move submitted by the active seat.
type ActionKind string

// Supported Crazy Eights action kinds.
const (
	ActionPlayCard ActionKind = "play_card"
	ActionDrawCard ActionKind = "draw_card"
	ActionPassTurn ActionKind = "pass_turn"
	ActionNextHand ActionKind = "next_hand"
)

// GameOptions holds optional configuration for a new Crazy Eights round or match.
type GameOptions struct {
	DrawRule    DrawRule `json:"drawRule,omitempty"`
	TargetScore int      `json:"targetScore,omitempty"`
}

// Action represents a single Crazy Eights turn action.
type Action struct {
	Kind         ActionKind `json:"kind"`
	Card         cards.Card `json:"card,omitzero"`
	DeclaredSuit cards.Suit `json:"declaredSuit,omitempty"`
}

// LegalMoves describes every valid move available to a seat.
type LegalMoves struct {
	PlayableCards []cards.Card `json:"playableCards"`
	CanDraw       bool         `json:"canDraw"`
	CanPass       bool         `json:"canPass"`
}

// GameState stores the complete, serializable authoritative state of a Crazy Eights round.
type GameState struct {
	Seed               uint64               `json:"seed"`
	Seats              []cards.Seat         `json:"seats"`
	Hands              [][]cards.Card       `json:"hands"`
	Stock              []cards.Card         `json:"stock"`
	Discard            []cards.Card         `json:"discard"`
	ActiveSuit         cards.Suit           `json:"activeSuit"`
	ActiveSeatIndex    int                  `json:"activeSeat"`
	DrawRule           DrawRule             `json:"drawRule"`
	TargetScore        int                  `json:"targetScore,omitempty"`
	HandNumber         int                  `json:"handNumber,omitempty"`
	Phase              Phase                `json:"phase,omitempty"`
	StarterSeat        int                  `json:"starterSeat,omitempty"`
	HandPointsAwarded  int                  `json:"handPointsAwarded,omitempty"`
	LastHandWinnerSeat int                  `json:"lastHandWinnerSeat"`
	TotalScores        []int                `json:"totalScores,omitempty"`
	DrawnThisTurn      bool                 `json:"drawnThisTurn"`
	ConsecutivePasses  int                  `json:"consecutivePasses"`
	VoidSuits          map[int][]cards.Suit `json:"voidSuits,omitempty"`
	WinnerSeat         int                  `json:"winnerSeat"`
	WinnerSeats        []int                `json:"winnerSeats,omitempty"`
	Scores             []int                `json:"scores"`
	TurnCount          int                  `json:"turnCount"`
	Status             Status               `json:"status"`
	RNGState           uint64               `json:"rngState"`
	FinishReason       string               `json:"finishReason,omitempty"`
}

// ActiveSeat implements cardrooms.GameState and returns the seat whose turn it is (-1 when finished or in hand_summary).
func (s *GameState) ActiveSeat() int {
	if s == nil || s.Status != StatusPlaying || s.Phase == PhaseHandSummary {
		return -1
	}
	return s.ActiveSeatIndex
}

// CanSeatAct implements cardrooms.MultiSeatGameState.
func (s *GameState) CanSeatAct(seatIndex int) bool {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return false
	}
	if s.Status != StatusPlaying {
		return false
	}
	if s.Phase == PhaseHandSummary {
		return s.Seats[seatIndex].Kind == cards.SeatHuman
	}
	return s.ActiveSeatIndex == seatIndex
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

// PublicSeatSummary exposes non-secret player metadata and card count only.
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
	TotalScore  int               `json:"totalScore,omitempty"`
}

// SeatSnapshot is the hidden-hand-safe view delivered to a single seat.
// Only ViewerSeat's own hand is ever included.
type SeatSnapshot struct {
	Status             Status              `json:"status"`
	Phase              Phase               `json:"phase"`
	TargetScore        int                 `json:"targetScore,omitempty"`
	HandNumber         int                 `json:"handNumber,omitempty"`
	HandPointsAwarded  int                 `json:"handPointsAwarded,omitempty"`
	LastHandWinnerSeat int                 `json:"lastHandWinnerSeat"`
	TotalScores        []int               `json:"totalScores,omitempty"`
	CanNextHand        bool                `json:"canNextHand,omitempty"`
	ViewerSeat         int                 `json:"viewerSeat"`
	ActiveSeat         int                 `json:"activeSeat"`
	ActiveSuit         cards.Suit          `json:"activeSuit"`
	TopDiscard         cards.Card          `json:"topDiscard"`
	StockCount         int                 `json:"stockCount"`
	DiscardCount       int                 `json:"discardCount"`
	DrawRule           DrawRule            `json:"drawRule"`
	Drawn              bool                `json:"drawnThisTurn"`
	MyHand             []cards.Card        `json:"myHand"`
	LegalMoves         LegalMoves          `json:"legalMoves"`
	Seats              []PublicSeatSummary `json:"seats"`
	WinnerSeat         int                 `json:"winnerSeat"`
	WinnerSeats        []int               `json:"winnerSeats,omitempty"`
	IsTie              bool                `json:"isTie,omitempty"`
	TurnCount          int                 `json:"turnCount"`
	FinishReason       string              `json:"finishReason,omitempty"`
}

// RoundSummary holds final round results once Status == StatusFinished.
type RoundSummary struct {
	WinnerSeat   int                 `json:"winnerSeat"`
	WinnerSeats  []int               `json:"winnerSeats,omitempty"`
	IsTie        bool                `json:"isTie,omitempty"`
	FinishReason string              `json:"finishReason"`
	TurnCount    int                 `json:"turnCount"`
	Scores       []int               `json:"scores"`
	TotalScores  []int               `json:"totalScores,omitempty"`
	HandNumber   int                 `json:"handNumber,omitempty"`
	TargetScore  int                 `json:"targetScore,omitempty"`
	Seats        []PublicSeatSummary `json:"seats"`
}

// CardPoints returns the Crazy Eights penalty value for a single card (D66).
func CardPoints(c cards.Card) int {
	switch c.Rank {
	case cards.Eight:
		return 50
	case cards.Jack, cards.Queen, cards.King:
		return 10
	case cards.Ace:
		return 1
	default:
		return int(c.Rank)
	}
}

// HandPoints returns the total remaining penalty points for a hand.
func HandPoints(hand []cards.Card) int {
	total := 0
	for _, c := range hand {
		total += CardPoints(c)
	}
	return total
}

// NewGame initializes a deterministic 2-to-4 player Crazy Eights round.
func NewGame(seed uint64, seats []cards.Seat, opts GameOptions) (*GameState, error) {
	if len(seats) < 2 || len(seats) > 4 {
		return nil, fmt.Errorf("crazyeights requires 2 to 4 seats (got %d)", len(seats))
	}
	if opts.TargetScore < 0 || opts.TargetScore > 500 {
		return nil, fmt.Errorf("invalid targetScore %d (must be 0 or 1..500)", opts.TargetScore)
	}
	rule, err := ParseDrawRule(string(opts.DrawRule))
	if err != nil {
		return nil, err
	}

	handSize := 5
	if len(seats) == 2 {
		handSize = 7
	}

	deck := cards.Shuffle(cards.StandardDeck(), seed)
	hands, stock, err := cards.Deal(deck, len(seats), handSize)
	if err != nil {
		return nil, err
	}

	// Flip a non-Eight starter card (reshuffling stock deterministically if needed).
	rng := cards.NewRNG(seed ^ 0x517cc1b727220a95)
	starterIdx := 0
	for starterIdx < len(stock) && stock[starterIdx].Rank == cards.Eight {
		starterIdx++
	}
	if starterIdx >= len(stock) {
		return nil, errors.New("could not find non-eight starter card in stock")
	}
	if starterIdx > 0 {
		// Move skipped 8s to the back of stock via deterministic shuffle.
		stock[0], stock[starterIdx] = stock[starterIdx], stock[0]
		rest := cards.Shuffle(stock[1:], rng.Uint64())
		stock = append([]cards.Card{stock[0]}, rest...)
	}

	starter := stock[0]
	stock = append([]cards.Card(nil), stock[1:]...)

	clonedSeats := make([]cards.Seat, len(seats))
	for i, s := range seats {
		s.Index = i
		s.Hand = nil
		if s.Expression == "" {
			s.Expression = cards.ExprIdle
		}
		clonedSeats[i] = s
	}

	return &GameState{
		Seed:               seed,
		Seats:              clonedSeats,
		Hands:              hands,
		Stock:              stock,
		Discard:            []cards.Card{starter},
		ActiveSuit:         starter.Suit,
		ActiveSeatIndex:    0,
		DrawRule:           rule,
		TargetScore:        opts.TargetScore,
		HandNumber:         1,
		Phase:              PhasePlaying,
		StarterSeat:        0,
		LastHandWinnerSeat: -1,
		TotalScores:        make([]int, len(seats)),
		WinnerSeat:         -1,
		WinnerSeats:        []int{},
		Scores:             make([]int, len(seats)),
		Status:             StatusPlaying,
		RNGState:           cards.MaskSafeRNGState(rng.Uint64()),
		VoidSuits:          make(map[int][]cards.Suit),
	}, nil
}

// IsCardPlayable reports whether c may be played on topDiscard under activeSuit.
func IsCardPlayable(c cards.Card, topDiscard cards.Card, activeSuit cards.Suit) bool {
	if !c.Valid() {
		return false
	}
	return c.Rank == cards.Eight || c.Suit == activeSuit || c.Rank == topDiscard.Rank
}

// LegalActions computes all valid moves available to seatIndex.
func LegalActions(state *GameState, seatIndex int) LegalMoves {
	if state == nil || state.Status != StatusPlaying || state.Phase == PhaseHandSummary || seatIndex != state.ActiveSeatIndex {
		return LegalMoves{PlayableCards: []cards.Card{}}
	}
	if seatIndex < 0 || seatIndex >= len(state.Hands) || len(state.Discard) == 0 {
		return LegalMoves{PlayableCards: []cards.Card{}}
	}

	top := state.Discard[len(state.Discard)-1]
	playable := make([]cards.Card, 0)
	for _, c := range state.Hands[seatIndex] {
		if IsCardPlayable(c, top, state.ActiveSuit) {
			playable = append(playable, c)
		}
	}

	hasDrawSource := len(state.Stock) > 0 || len(state.Discard) > 1
	var canDraw, canPass bool
	switch state.DrawRule {
	case DrawUntilPlayable:
		canDraw = len(playable) == 0 && hasDrawSource
		canPass = len(playable) == 0 && !hasDrawSource
	default:
		canDraw = !state.DrawnThisTurn && hasDrawSource
		canPass = state.DrawnThisTurn || !hasDrawSource
	}

	return LegalMoves{
		PlayableCards: playable,
		CanDraw:       canDraw,
		CanPass:       canPass,
	}
}

func (s *GameState) clone() *GameState {
	seatsCopy := make([]cards.Seat, len(s.Seats))
	copy(seatsCopy, s.Seats)
	handsCopy := make([][]cards.Card, len(s.Hands))
	for i, h := range s.Hands {
		hc := make([]cards.Card, len(h))
		copy(hc, h)
		handsCopy[i] = hc
	}
	stockCopy := make([]cards.Card, len(s.Stock))
	copy(stockCopy, s.Stock)
	discardCopy := make([]cards.Card, len(s.Discard))
	copy(discardCopy, s.Discard)
	scoresCopy := make([]int, len(s.Scores))
	copy(scoresCopy, s.Scores)
	totalCopy := make([]int, len(s.TotalScores))
	copy(totalCopy, s.TotalScores)
	winnersCopy := make([]int, len(s.WinnerSeats))
	copy(winnersCopy, s.WinnerSeats)
	voidCopy := make(map[int][]cards.Suit, len(s.VoidSuits))
	for k, v := range s.VoidSuits {
		vc := make([]cards.Suit, len(v))
		copy(vc, v)
		voidCopy[k] = vc
	}
	return &GameState{
		Seed:               s.Seed,
		Seats:              seatsCopy,
		Hands:              handsCopy,
		Stock:              stockCopy,
		Discard:            discardCopy,
		ActiveSuit:         s.ActiveSuit,
		ActiveSeatIndex:    s.ActiveSeatIndex,
		DrawRule:           s.DrawRule,
		TargetScore:        s.TargetScore,
		HandNumber:         s.HandNumber,
		Phase:              s.Phase,
		StarterSeat:        s.StarterSeat,
		HandPointsAwarded:  s.HandPointsAwarded,
		LastHandWinnerSeat: s.LastHandWinnerSeat,
		TotalScores:        totalCopy,
		DrawnThisTurn:      s.DrawnThisTurn,
		ConsecutivePasses:  s.ConsecutivePasses,
		VoidSuits:          voidCopy,
		WinnerSeat:         s.WinnerSeat,
		WinnerSeats:        winnersCopy,
		Scores:             scoresCopy,
		TurnCount:          s.TurnCount,
		Status:             s.Status,
		RNGState:           s.RNGState,
		FinishReason:       s.FinishReason,
	}
}

func (s *GameState) recordVoidSuit(seatIndex int, suit cards.Suit) {
	if !suit.Valid() {
		return
	}
	if s.VoidSuits == nil {
		s.VoidSuits = make(map[int][]cards.Suit)
	}
	for _, existing := range s.VoidSuits[seatIndex] {
		if existing == suit {
			return
		}
	}
	s.VoidSuits[seatIndex] = append(s.VoidSuits[seatIndex], suit)
}

func (s *GameState) clearVoidSuit(seatIndex int, suit cards.Suit) {
	list := s.VoidSuits[seatIndex]
	if len(list) == 0 {
		return
	}
	filtered := make([]cards.Suit, 0, len(list))
	for _, existing := range list {
		if existing != suit {
			filtered = append(filtered, existing)
		}
	}
	if len(filtered) == 0 {
		delete(s.VoidSuits, seatIndex)
	} else {
		s.VoidSuits[seatIndex] = filtered
	}
}

func (s *GameState) reshuffleStockIfEmpty() bool {
	if len(s.Stock) > 0 {
		return true
	}
	if len(s.Discard) <= 1 {
		return false
	}
	top := s.Discard[len(s.Discard)-1]
	toShuffle := s.Discard[:len(s.Discard)-1]
	s.RNGState = cards.MaskSafeRNGState(cards.NewRNG(s.RNGState ^ uint64(s.TurnCount+1)).Uint64())
	s.Stock = cards.Shuffle(toShuffle, s.RNGState)
	s.Discard = []cards.Card{top}
	return len(s.Stock) > 0
}

func (s *GameState) completeHand(winnerSeat int, reason string) {
	scores := make([]int, len(s.Hands))
	awarded := 0
	for i, h := range s.Hands {
		pts := HandPoints(h)
		scores[i] = pts
		if i != winnerSeat {
			awarded += pts
		}
	}
	s.Scores = scores
	s.LastHandWinnerSeat = winnerSeat
	s.HandPointsAwarded = awarded
	s.WinnerSeats = []int{winnerSeat}
	s.ActiveSeatIndex = -1
	s.FinishReason = reason

	if s.TargetScore <= 0 {
		s.WinnerSeat = winnerSeat
		s.Phase = PhaseFinished
		s.Status = StatusFinished
		return
	}

	if len(s.TotalScores) != len(s.Hands) {
		s.TotalScores = make([]int, len(s.Hands))
	}
	s.TotalScores[winnerSeat] += awarded
	if s.TotalScores[winnerSeat] >= s.TargetScore {
		s.WinnerSeat = winnerSeat
		s.Phase = PhaseFinished
		s.Status = StatusFinished
	} else {
		s.Phase = PhaseHandSummary
		s.Status = StatusPlaying
	}
}

func (s *GameState) dealNextHand() error {
	handSize := 5
	if len(s.Seats) == 2 {
		handSize = 7
	}
	s.HandNumber++
	s.StarterSeat = (s.StarterSeat + 1) % len(s.Seats)
	dealSeed := cards.NewRNG(s.RNGState ^ uint64(s.HandNumber*1009+1)).Uint64()
	deck := cards.Shuffle(cards.StandardDeck(), dealSeed)
	hands, stock, err := cards.Deal(deck, len(s.Seats), handSize)
	if err != nil {
		return err
	}
	rng := cards.NewRNG(dealSeed ^ 0x517cc1b727220a95)
	starterIdx := 0
	for starterIdx < len(stock) && stock[starterIdx].Rank == cards.Eight {
		starterIdx++
	}
	if starterIdx >= len(stock) {
		return errors.New("could not find non-eight starter card in stock")
	}
	if starterIdx > 0 {
		stock[0], stock[starterIdx] = stock[starterIdx], stock[0]
		rest := cards.Shuffle(stock[1:], rng.Uint64())
		stock = append([]cards.Card{stock[0]}, rest...)
	}
	starter := stock[0]
	s.Hands = hands
	s.Stock = append([]cards.Card(nil), stock[1:]...)
	s.Discard = []cards.Card{starter}
	s.ActiveSuit = starter.Suit
	s.ActiveSeatIndex = s.StarterSeat
	s.DrawnThisTurn = false
	s.ConsecutivePasses = 0
	s.VoidSuits = make(map[int][]cards.Suit)
	s.HandPointsAwarded = 0
	s.LastHandWinnerSeat = -1
	s.WinnerSeats = []int{}
	s.Scores = make([]int, len(s.Seats))
	s.Phase = PhasePlaying
	s.Status = StatusPlaying
	s.FinishReason = ""
	s.RNGState = cards.MaskSafeRNGState(rng.Uint64())
	return nil
}

func (s *GameState) finishByLowestPoints() {
	bestPts := HandPoints(s.Hands[0])
	scores := make([]int, len(s.Hands))
	scores[0] = bestPts
	for i := 1; i < len(s.Hands); i++ {
		pts := HandPoints(s.Hands[i])
		scores[i] = pts
		if pts < bestPts {
			bestPts = pts
		}
	}
	var winners []int
	for i, pts := range scores {
		if pts == bestPts {
			winners = append(winners, i)
		}
	}
	if len(winners) == 1 {
		s.completeHand(winners[0], "blocked_lowest_points")
		return
	}
	s.Scores = scores
	s.LastHandWinnerSeat = -1
	s.HandPointsAwarded = 0
	s.WinnerSeats = winners
	s.ActiveSeatIndex = -1
	s.FinishReason = "blocked_tie"
	if s.TargetScore <= 0 {
		s.WinnerSeat = -1
		s.Phase = PhaseFinished
		s.Status = StatusFinished
	} else {
		s.Phase = PhaseHandSummary
		s.Status = StatusPlaying
	}
}

func (s *GameState) advanceTurn() {
	s.ActiveSeatIndex = (s.ActiveSeatIndex + 1) % len(s.Seats)
	s.DrawnThisTurn = false
}

// ApplyAction validates and applies action for seatIndex, returning the next state
// and any reactive BanterEvents triggered by the move.
func ApplyAction(state *GameState, seatIndex int, action Action) (*GameState, []cards.BanterEvent, error) {
	if state == nil || state.Status != StatusPlaying {
		return nil, nil, errors.New("game is not in playing state")
	}
	if seatIndex < 0 || seatIndex >= len(state.Seats) {
		return nil, nil, fmt.Errorf("invalid seat index %d", seatIndex)
	}
	if action.Kind == ActionNextHand {
		if state.Phase != PhaseHandSummary {
			return nil, nil, errors.New("next_hand is only valid during hand_summary")
		}
		next := state.clone()
		if err := next.dealNextHand(); err != nil {
			return nil, nil, err
		}
		return next, []cards.BanterEvent{cards.EventGameStart}, nil
	}
	if state.Phase == PhaseHandSummary {
		return nil, nil, errors.New("hand is complete; call next_hand to continue")
	}
	if seatIndex != state.ActiveSeatIndex {
		return nil, nil, fmt.Errorf("not seat %d's turn (active seat is %d)", seatIndex, state.ActiveSeatIndex)
	}

	moves := LegalActions(state, seatIndex)
	next := state.clone()

	switch action.Kind {
	case ActionPlayCard:
		if len(next.Discard) == 0 {
			return nil, nil, errors.New("discard pile is empty")
		}
		top := next.Discard[len(next.Discard)-1]
		if !IsCardPlayable(action.Card, top, next.ActiveSuit) {
			return nil, nil, fmt.Errorf("card %s is not playable on %s (active suit %s)", action.Card, top, next.ActiveSuit)
		}
		newHand, ok := cards.RemoveCard(next.Hands[seatIndex], action.Card)
		if !ok {
			return nil, nil, fmt.Errorf("card %s is not in seat %d's hand", action.Card, seatIndex)
		}
		nextSuit := action.Card.Suit
		if action.Card.Rank == cards.Eight {
			if !action.DeclaredSuit.Valid() {
				return nil, nil, errors.New("playing an 8 requires a valid declaredSuit")
			}
			nextSuit = action.DeclaredSuit
		} else {
			next.clearVoidSuit(seatIndex, action.Card.Suit)
		}

		next.Hands[seatIndex] = newHand
		next.Discard = append(next.Discard, action.Card)
		next.ActiveSuit = nextSuit
		next.ConsecutivePasses = 0
		next.TurnCount++

		var events []cards.BanterEvent
		if len(newHand) == 0 {
			next.completeHand(seatIndex, "empty_hand")
			events = append(events, cards.EventWinRound)
			return next, events, nil
		}

		if action.Card.Rank == cards.Eight || len(newHand) == 1 {
			events = append(events, cards.EventBigPlay)
		}
		next.advanceTurn()
		return next, events, nil

	case ActionDrawCard:
		if !moves.CanDraw {
			return nil, nil, errors.New("draw_card is not legal right now")
		}
		if !next.reshuffleStockIfEmpty() {
			return nil, nil, errors.New("stock is empty and cannot be reshuffled")
		}
		drawn := next.Stock[0]
		next.Stock = next.Stock[1:]
		next.Hands[seatIndex] = append(next.Hands[seatIndex], drawn)
		next.DrawnThisTurn = true
		next.recordVoidSuit(seatIndex, state.ActiveSuit)
		next.clearVoidSuit(seatIndex, drawn.Suit)
		return next, []cards.BanterEvent{cards.EventBadDraw}, nil

	case ActionPassTurn:
		if !moves.CanPass {
			return nil, nil, errors.New("pass_turn is not legal right now")
		}
		next.recordVoidSuit(seatIndex, state.ActiveSuit)
		next.ConsecutivePasses++
		next.TurnCount++
		hasDrawSource := len(next.Stock) > 0 || len(next.Discard) > 1
		if !hasDrawSource && next.ConsecutivePasses >= len(next.Seats) {
			next.finishByLowestPoints()
			if next.LastHandWinnerSeat == seatIndex && len(next.WinnerSeats) == 1 {
				return next, []cards.BanterEvent{cards.EventWinRound}, nil
			}
			return next, []cards.BanterEvent{cards.EventLoseRound}, nil
		}
		next.advanceTurn()
		return next, []cards.BanterEvent{cards.EventBadDraw}, nil

	default:
		return nil, nil, fmt.Errorf("unknown action kind %q", action.Kind)
	}
}

// SnapshotForSeat returns a strictly redacted view containing ONLY viewerSeat's private hand.
func SnapshotForSeat(state *GameState, viewerSeat int) SeatSnapshot {
	publicSeats := make([]PublicSeatSummary, len(state.Seats))
	for i, s := range state.Seats {
		expr := s.Expression
		if expr == "" {
			expr = cards.ExprIdle
		}
		handCount := 0
		if i < len(state.Hands) {
			handCount = len(state.Hands[i])
		}
		score := 0
		if i < len(state.Scores) {
			score = state.Scores[i]
		}
		totalScore := 0
		if i < len(state.TotalScores) {
			totalScore = state.TotalScores[i]
		}
		publicSeats[i] = PublicSeatSummary{
			Index:       s.Index,
			Kind:        s.Kind,
			UserID:      s.UserID,
			CharacterID: s.CharacterID,
			DisplayName: s.DisplayName,
			Difficulty:  s.Difficulty,
			Connected:   s.Connected,
			Expression:  expr,
			HandCount:   handCount,
			Score:       score,
			TotalScore:  totalScore,
		}
	}

	myHand := []cards.Card{}
	if viewerSeat >= 0 && viewerSeat < len(state.Hands) {
		myHand = make([]cards.Card, len(state.Hands[viewerSeat]))
		copy(myHand, state.Hands[viewerSeat])
	}

	var topDiscard cards.Card
	if len(state.Discard) > 0 {
		topDiscard = state.Discard[len(state.Discard)-1]
	}

	phase := state.Phase
	if phase == "" {
		if state.Status == StatusFinished {
			phase = PhaseFinished
		} else {
			phase = PhasePlaying
		}
	}
	var totalScoresCopy []int
	if len(state.TotalScores) > 0 {
		totalScoresCopy = append([]int(nil), state.TotalScores...)
	}
	winnerSeatsCopy := effectiveWinnerSeats(state)

	return SeatSnapshot{
		Status:             state.Status,
		Phase:              phase,
		TargetScore:        state.TargetScore,
		HandNumber:         state.HandNumber,
		HandPointsAwarded:  state.HandPointsAwarded,
		LastHandWinnerSeat: state.LastHandWinnerSeat,
		TotalScores:        totalScoresCopy,
		CanNextHand:        phase == PhaseHandSummary,
		ViewerSeat:         viewerSeat,
		ActiveSeat:         state.ActiveSeat(),
		ActiveSuit:         state.ActiveSuit,
		TopDiscard:         topDiscard,
		StockCount:         len(state.Stock),
		DiscardCount:       len(state.Discard),
		DrawRule:           state.DrawRule,
		Drawn:              state.DrawnThisTurn && viewerSeat == state.ActiveSeatIndex,
		MyHand:             myHand,
		LegalMoves:         LegalActions(state, viewerSeat),
		Seats:              publicSeats,
		WinnerSeat:         state.WinnerSeat,
		WinnerSeats:        winnerSeatsCopy,
		IsTie:              len(winnerSeatsCopy) > 1,
		TurnCount:          state.TurnCount,
		FinishReason:       state.FinishReason,
	}
}

func effectiveWinnerSeats(state *GameState) []int {
	if len(state.WinnerSeats) > 0 {
		return append([]int(nil), state.WinnerSeats...)
	}
	if state.WinnerSeat >= 0 {
		return []int{state.WinnerSeat}
	}
	return []int{}
}

// Summary builds the public RoundSummary for a finished (or in-progress) game.
func Summary(state *GameState) RoundSummary {
	snap := SnapshotForSeat(state, -1)
	scores := make([]int, len(state.Scores))
	copy(scores, state.Scores)
	var totalScores []int
	if len(state.TotalScores) > 0 {
		totalScores = append([]int(nil), state.TotalScores...)
	}
	winnerSeats := effectiveWinnerSeats(state)
	return RoundSummary{
		WinnerSeat:   state.WinnerSeat,
		WinnerSeats:  winnerSeats,
		IsTie:        len(winnerSeats) > 1,
		FinishReason: state.FinishReason,
		TurnCount:    state.TurnCount,
		Scores:       scores,
		TotalScores:  totalScores,
		HandNumber:   state.HandNumber,
		TargetScore:  state.TargetScore,
		Seats:        snap.Seats,
	}
}
