package hearts

import (
	"errors"
	"fmt"
	"sort"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	numSeats      = 4
	handSize      = 13
	passCardCount = 3
	maxHandPoints = 26
)

var (
	twoOfClubs     = cards.Card{Rank: cards.Two, Suit: cards.Clubs}
	queenOfSpades  = cards.Card{Rank: cards.Queen, Suit: cards.Spades}
	jackOfDiamonds = cards.Card{Rank: cards.Jack, Suit: cards.Diamonds}
)

// MoonMode controls how Shoot the Moon scores (D75).
type MoonMode string

// Supported Shoot the Moon scoring modes.
const (
	MoonAddOthers    MoonMode = "add_others"
	MoonSubtractSelf MoonMode = "subtract_self"
)

// Phase represents the lifecycle phase of a Hearts match.
type Phase string

// Hearts match phases.
const (
	PhasePassing     Phase = "passing"
	PhasePlaying     Phase = "playing"
	PhaseHandSummary Phase = "hand_summary"
	PhaseFinished    Phase = "finished"
)

// PassDirection indicates the direction 3 cards rotate at the start of a hand.
type PassDirection string

// Pass-3 rotation directions.
const (
	PassLeft   PassDirection = "left"
	PassRight  PassDirection = "right"
	PassAcross PassDirection = "across"
	PassHold   PassDirection = "hold"
)

// ActionKind identifies the player action submitted to ApplyAction.
type ActionKind string

// Hearts action kinds.
const (
	ActionSubmitPass ActionKind = "submit_pass"
	ActionPlayCard   ActionKind = "play_card"
	ActionNextHand   ActionKind = "next_hand"
)

// Action represents a single Hearts move.
type Action struct {
	Kind  ActionKind   `json:"kind"`
	Cards []cards.Card `json:"cards,omitempty"`
	Card  *cards.Card  `json:"card,omitempty"`
}

// Options configures a Hearts match (D75).
type Options struct {
	TargetScore    int      `json:"targetScore,omitempty"`
	JackOfDiamonds bool     `json:"jackOfDiamonds,omitempty"`
	MoonMode       MoonMode `json:"moonMode,omitempty"`
}

// TrickPlay records one card played in a trick by Seat.
type TrickPlay struct {
	Seat int        `json:"seat"`
	Card cards.Card `json:"card"`
}

// Trick stores the cards and outcome of a single 4-card trick.
type Trick struct {
	LeadSeat   int         `json:"leadSeat"`
	LeadSuit   cards.Suit  `json:"leadSuit,omitempty"`
	Cards      []TrickPlay `json:"cards"`
	WinnerSeat int         `json:"winnerSeat"`
	Points     int         `json:"points"`
}

// GameState stores the complete, serializable authoritative state of a Hearts match.
type GameState struct {
	Seed            uint64         `json:"seed"`
	Seats           []cards.Seat   `json:"seats"`
	Phase           Phase          `json:"phase"`
	HandNumber      int            `json:"handNumber"`
	PassDirection   PassDirection  `json:"passDirection"`
	PendingPasses   [][]cards.Card `json:"pendingPasses"`
	PassSubmitted   []bool         `json:"passSubmitted"`
	ReceivedPasses  [][]cards.Card `json:"receivedPasses"`
	Hands           [][]cards.Card `json:"hands"`
	CurrentTrick    Trick          `json:"currentTrick"`
	LastTrick       *Trick         `json:"lastTrick,omitempty"`
	TrickNumber     int            `json:"trickNumber"`
	HeartsBroken    bool           `json:"heartsBroken"`
	PlayedCards     []cards.Card   `json:"playedCards"`
	HandPoints      []int          `json:"handPoints"`
	TotalScores     []int          `json:"totalScores"`
	MoonShooterSeat int            `json:"moonShooterSeat"`
	TargetScore     int            `json:"targetScore"`
	JackOfDiamonds  bool           `json:"jackOfDiamonds,omitempty"`
	MoonMode        MoonMode       `json:"moonMode,omitempty"`
	MoonShots       []int          `json:"moonShots,omitempty"`
	JackWinnerSeat  int            `json:"jackWinnerSeat"`
	ActiveSeatIndex int            `json:"activeSeat"`
	WinnerSeats     []int          `json:"winnerSeats"`
	TurnCount       int            `json:"turnCount"`
	RNGState        uint64         `json:"rngState"`
}

// ActiveSeat implements cardrooms.GameState. Returns -1 outside PhasePlaying.
func (s *GameState) ActiveSeat() int {
	if s == nil || s.Phase != PhasePlaying {
		return -1
	}
	return s.ActiveSeatIndex
}

// CanSeatAct implements cardrooms.MultiSeatGameState so simultaneous passing works cleanly.
func (s *GameState) CanSeatAct(seatIndex int) bool {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return false
	}
	switch s.Phase {
	case PhasePassing:
		return !s.PassSubmitted[seatIndex]
	case PhasePlaying:
		return s.ActiveSeatIndex == seatIndex
	case PhaseHandSummary:
		return s.Seats[seatIndex].Kind == cards.SeatHuman
	case PhaseFinished:
		return false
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

// PublicSeatSummary exposes non-secret player metadata, hand count, and scores.
type PublicSeatSummary struct {
	Index            int               `json:"index"`
	Kind             cards.SeatKind    `json:"kind"`
	UserID           string            `json:"userId,omitempty"`
	CharacterID      cards.CharacterID `json:"characterId,omitempty"`
	DisplayName      string            `json:"displayName"`
	Difficulty       cards.Difficulty  `json:"difficulty,omitempty"`
	Connected        bool              `json:"connected"`
	Expression       cards.Expression  `json:"expression"`
	HandCount        int               `json:"handCount"`
	HandPoints       int               `json:"handPoints"`
	TotalScore       int               `json:"totalScore"`
	HasSubmittedPass bool              `json:"hasSubmittedPass"`
}

// SeatSnapshot is the hidden-hand-safe view delivered strictly to ViewerSeat.
// Other seats' hands and unrevealed pass selections are never included.
type SeatSnapshot struct {
	Phase            Phase               `json:"phase"`
	HandNumber       int                 `json:"handNumber"`
	PassDirection    PassDirection       `json:"passDirection"`
	ViewerSeat       int                 `json:"viewerSeat"`
	ActiveSeat       int                 `json:"activeSeat"`
	MyHand           []cards.Card        `json:"myHand"`
	ReceivedPass     []cards.Card        `json:"receivedPass,omitempty"`
	HasSubmittedPass bool                `json:"hasSubmittedPass"`
	LegalCards       []cards.Card        `json:"legalCards"`
	CanNextHand      bool                `json:"canNextHand"`
	CurrentTrick     Trick               `json:"currentTrick"`
	LastTrick        *Trick              `json:"lastTrick,omitempty"`
	TrickNumber      int                 `json:"trickNumber"`
	HeartsBroken     bool                `json:"heartsBroken"`
	HandPoints       []int               `json:"handPoints"`
	TotalScores      []int               `json:"totalScores"`
	MoonShooterSeat  int                 `json:"moonShooterSeat"`
	JackWinnerSeat   int                 `json:"jackWinnerSeat"`
	TargetScore      int                 `json:"targetScore"`
	JackOfDiamonds   bool                `json:"jackOfDiamonds,omitempty"`
	MoonMode         MoonMode            `json:"moonMode,omitempty"`
	Seats            []PublicSeatSummary `json:"seats"`
	WinnerSeats      []int               `json:"winnerSeats"`
	IsTie            bool                `json:"isTie,omitempty"`
	TurnCount        int                 `json:"turnCount"`
}

// RoundSummary holds final Hearts match results once Phase == PhaseFinished.
type RoundSummary struct {
	WinnerSeats     []int               `json:"winnerSeats"`
	IsTie           bool                `json:"isTie,omitempty"`
	TotalScores     []int               `json:"totalScores"`
	HandNumber      int                 `json:"handNumber"`
	TargetScore     int                 `json:"targetScore"`
	MoonShooterSeat int                 `json:"moonShooterSeat"`
	MoonShots       []int               `json:"moonShots,omitempty"`
	Seats           []PublicSeatSummary `json:"seats"`
}

// PassDirectionForHand returns the pass rotation direction for a 1-based hand number.
func PassDirectionForHand(handNumber int) PassDirection {
	switch ((handNumber-1)%4 + 4) % 4 {
	case 0:
		return PassLeft
	case 1:
		return PassRight
	case 2:
		return PassAcross
	default:
		return PassHold
	}
}

// PassTargetSeat returns the recipient seat index for cards passed from fromSeat.
func PassTargetSeat(fromSeat int, dir PassDirection) int {
	switch dir {
	case PassLeft:
		return (fromSeat + 1) % numSeats
	case PassRight:
		return (fromSeat + numSeats - 1) % numSeats
	case PassAcross:
		return (fromSeat + 2) % numSeats
	default:
		return fromSeat
	}
}

// CardPoints returns the Hearts penalty point value of a card (1 for Hearts, 13 for Q♠, 0 else).
func CardPoints(c cards.Card) int {
	if c.Suit == cards.Hearts {
		return 1
	}
	if c == queenOfSpades {
		return 13
	}
	return 0
}

// IsPointCard reports whether c carries penalty points in Hearts.
func IsPointCard(c cards.Card) bool {
	return c.Suit == cards.Hearts || c == queenOfSpades
}

// NewGame initializes a deterministic 4-player Hearts match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) != numSeats {
		return nil, fmt.Errorf("hearts requires exactly %d seats (got %d)", numSeats, len(seats))
	}
	target := opts.TargetScore
	if target == 0 {
		target = DefaultTargetScore
	}
	if target < maxHandPoints || target > 500 {
		return nil, fmt.Errorf("invalid targetScore %d (must be between %d and 500)", target, maxHandPoints)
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

	moonMode := opts.MoonMode
	if moonMode == "" {
		moonMode = MoonAddOthers
	}
	if moonMode != MoonAddOthers && moonMode != MoonSubtractSelf {
		return nil, fmt.Errorf("invalid moonMode %q", opts.MoonMode)
	}

	st := &GameState{
		Seed:            seed,
		Seats:           clonedSeats,
		HandNumber:      1,
		PassDirection:   PassDirectionForHand(1),
		PendingPasses:   make([][]cards.Card, numSeats),
		PassSubmitted:   make([]bool, numSeats),
		ReceivedPasses:  make([][]cards.Card, numSeats),
		Hands:           make([][]cards.Card, numSeats),
		PlayedCards:     []cards.Card{},
		HandPoints:      make([]int, numSeats),
		TotalScores:     make([]int, numSeats),
		MoonShooterSeat: -1,
		TargetScore:     target,
		JackOfDiamonds:  opts.JackOfDiamonds,
		MoonMode:        moonMode,
		MoonShots:       make([]int, numSeats),
		JackWinnerSeat:  -1,
		ActiveSeatIndex: -1,
		WinnerSeats:     []int{},
		RNGState:        cards.MaskSafeRNGState(seed ^ 0x517cc1b727220a95),
	}
	st.dealHand()
	return st, nil
}

func (s *GameState) dealHand() {
	rng := cards.NewRNG(s.RNGState)
	dealSeed := rng.Uint64()
	s.RNGState = cards.MaskSafeRNGState(rng.Uint64())

	deck := cards.Shuffle(cards.StandardDeck(), dealSeed)
	hands, _, _ := cards.Deal(deck, numSeats, handSize)
	for i := range hands {
		sortCards(hands[i])
	}
	s.Hands = hands
	s.PassDirection = PassDirectionForHand(s.HandNumber)
	s.PendingPasses = make([][]cards.Card, numSeats)
	s.PassSubmitted = make([]bool, numSeats)
	s.ReceivedPasses = make([][]cards.Card, numSeats)
	s.PlayedCards = []cards.Card{}
	s.LastTrick = nil
	s.HeartsBroken = false
	s.HandPoints = make([]int, numSeats)
	s.MoonShooterSeat = -1
	s.JackWinnerSeat = -1
	s.CurrentTrick = Trick{LeadSeat: -1, Cards: []TrickPlay{}, WinnerSeat: -1}

	if s.PassDirection == PassHold {
		s.startPlaying()
	} else {
		s.Phase = PhasePassing
		s.ActiveSeatIndex = -1
		s.TrickNumber = 0
	}
}

func (s *GameState) startPlaying() {
	lead := findCardHolder(s.Hands, twoOfClubs)
	if lead < 0 {
		lead = 0
	}
	s.Phase = PhasePlaying
	s.TrickNumber = 1
	s.ActiveSeatIndex = lead
	s.CurrentTrick = Trick{LeadSeat: lead, Cards: []TrickPlay{}, WinnerSeat: -1}
}

func findCardHolder(hands [][]cards.Card, target cards.Card) int {
	for seat, hand := range hands {
		for _, c := range hand {
			if c == target {
				return seat
			}
		}
	}
	return -1
}

// LegalCards returns all legally playable cards for seatIndex during PhasePlaying.
func LegalCards(s *GameState, seatIndex int) []cards.Card {
	if s == nil || s.Phase != PhasePlaying || seatIndex != s.ActiveSeatIndex {
		return []cards.Card{}
	}
	if seatIndex < 0 || seatIndex >= len(s.Hands) {
		return []cards.Card{}
	}
	hand := s.Hands[seatIndex]
	if len(hand) == 0 {
		return []cards.Card{}
	}

	// Leading a trick.
	if len(s.CurrentTrick.Cards) == 0 {
		if s.TrickNumber == 1 {
			for _, c := range hand {
				if c == twoOfClubs {
					return []cards.Card{twoOfClubs}
				}
			}
		}
		if !s.HeartsBroken {
			nonHearts := make([]cards.Card, 0, len(hand))
			for _, c := range hand {
				if c.Suit != cards.Hearts {
					nonHearts = append(nonHearts, c)
				}
			}
			if len(nonHearts) > 0 {
				return nonHearts
			}
		}
		return cloneCards(hand)
	}

	// Following a trick.
	leadSuit := s.CurrentTrick.LeadSuit
	matching := make([]cards.Card, 0, len(hand))
	for _, c := range hand {
		if c.Suit == leadSuit {
			matching = append(matching, c)
		}
	}
	if len(matching) > 0 {
		if s.TrickNumber == 1 {
			safe := filterNonPoints(matching)
			if len(safe) > 0 {
				return safe
			}
		}
		return matching
	}

	// Void in lead suit.
	if s.TrickNumber == 1 {
		safe := filterNonPoints(hand)
		if len(safe) > 0 {
			return safe
		}
	}
	return cloneCards(hand)
}

func filterNonPoints(list []cards.Card) []cards.Card {
	out := make([]cards.Card, 0, len(list))
	for _, c := range list {
		if !IsPointCard(c) {
			out = append(out, c)
		}
	}
	return out
}

// ApplyAction validates and applies a Hearts action, returning a cloned next state and banter events.
func ApplyAction(s *GameState, seatIndex int, act Action) (*GameState, []cards.BanterEvent, error) {
	if s == nil {
		return nil, nil, errors.New("missing hearts state")
	}
	if seatIndex < 0 || seatIndex >= numSeats {
		return nil, nil, fmt.Errorf("invalid seat index %d", seatIndex)
	}

	next := s.Clone()
	switch act.Kind {
	case ActionSubmitPass:
		return applySubmitPass(next, seatIndex, act.Cards)
	case ActionPlayCard:
		if act.Card == nil {
			return nil, nil, errors.New("play_card requires card")
		}
		return applyPlayCard(next, seatIndex, *act.Card)
	case ActionNextHand:
		return applyNextHand(next)
	default:
		return nil, nil, fmt.Errorf("unknown hearts action %q", act.Kind)
	}
}

func applySubmitPass(next *GameState, seatIndex int, selected []cards.Card) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhasePassing {
		return nil, nil, errors.New("not in passing phase")
	}
	if next.PassSubmitted[seatIndex] {
		return nil, nil, errors.New("pass already submitted")
	}
	if len(selected) != passCardCount {
		return nil, nil, fmt.Errorf("must pass exactly %d cards (got %d)", passCardCount, len(selected))
	}

	// Ensure 3 distinct cards exist in hand.
	handCopy := cloneCards(next.Hands[seatIndex])
	for _, c := range selected {
		idx := indexOfCard(handCopy, c)
		if idx < 0 {
			return nil, nil, fmt.Errorf("card %s not in hand", c.String())
		}
		handCopy = append(handCopy[:idx], handCopy[idx+1:]...)
	}

	next.PendingPasses[seatIndex] = cloneCards(selected)
	next.PassSubmitted[seatIndex] = true
	next.TurnCount++

	allSubmitted := true
	for i := range numSeats {
		if !next.PassSubmitted[i] {
			allSubmitted = false
			break
		}
	}
	if !allSubmitted {
		return next, nil, nil
	}

	// Execute simultaneous exchange.
	received := make([][]cards.Card, numSeats)
	for from := range numSeats {
		to := PassTargetSeat(from, next.PassDirection)
		for _, c := range next.PendingPasses[from] {
			idx := indexOfCard(next.Hands[from], c)
			if idx >= 0 {
				next.Hands[from] = append(next.Hands[from][:idx], next.Hands[from][idx+1:]...)
			}
			received[to] = append(received[to], c)
		}
	}
	for seat := range numSeats {
		next.Hands[seat] = append(next.Hands[seat], received[seat]...)
		sortCards(next.Hands[seat])
		sortCards(received[seat])
		next.ReceivedPasses[seat] = received[seat]
		next.PendingPasses[seat] = nil
	}

	next.startPlaying()
	return next, []cards.BanterEvent{cards.EventGameStart}, nil
}

func applyPlayCard(next *GameState, seatIndex int, card cards.Card) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhasePlaying {
		return nil, nil, errors.New("not in playing phase")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}

	legal := LegalCards(next, seatIndex)
	if indexOfCard(legal, card) < 0 {
		return nil, nil, fmt.Errorf("illegal card %s", card.String())
	}

	handIdx := indexOfCard(next.Hands[seatIndex], card)
	next.Hands[seatIndex] = append(next.Hands[seatIndex][:handIdx], next.Hands[seatIndex][handIdx+1:]...)
	next.PlayedCards = append(next.PlayedCards, card)

	if len(next.CurrentTrick.Cards) == 0 {
		next.CurrentTrick.LeadSeat = seatIndex
		next.CurrentTrick.LeadSuit = card.Suit
	}
	next.CurrentTrick.Cards = append(next.CurrentTrick.Cards, TrickPlay{
		Seat: seatIndex,
		Card: card,
	})
	if card.Suit == cards.Hearts {
		next.HeartsBroken = true
	}
	next.TurnCount++

	if len(next.CurrentTrick.Cards) < numSeats {
		next.ActiveSeatIndex = (seatIndex + 1) % numSeats
		return next, nil, nil
	}

	// Trick complete.
	winner := next.CurrentTrick.Cards[0].Seat
	highRank := next.CurrentTrick.Cards[0].Card.Rank
	points := 0
	queenDropped := false
	queenPlayer := -1

	for _, tp := range next.CurrentTrick.Cards {
		pts := CardPoints(tp.Card)
		points += pts
		if tp.Card == queenOfSpades {
			queenDropped = true
			queenPlayer = tp.Seat
		}
		if tp.Card.Suit == next.CurrentTrick.LeadSuit && tp.Card.Rank > highRank {
			highRank = tp.Card.Rank
			winner = tp.Seat
		}
	}

	next.CurrentTrick.WinnerSeat = winner
	next.CurrentTrick.Points = points
	completedTrick := next.CurrentTrick.Clone()
	next.LastTrick = &completedTrick
	next.HandPoints[winner] += points
	if next.JackOfDiamonds {
		for _, tp := range next.CurrentTrick.Cards {
			if tp.Card == jackOfDiamonds {
				next.JackWinnerSeat = winner
				break
			}
		}
	}

	var events []cards.BanterEvent
	if queenDropped && queenPlayer != winner {
		events = append(events, cards.EventBigPlay)
	} else if queenDropped || points >= 3 {
		events = append(events, cards.EventGotBlocked)
	} else if points == 0 {
		events = append(events, cards.EventWinTrick)
	}

	// Reset current trick.
	next.CurrentTrick = Trick{LeadSeat: winner, Cards: []TrickPlay{}, WinnerSeat: -1}

	if next.TrickNumber < handSize {
		next.TrickNumber++
		next.ActiveSeatIndex = winner
		return next, events, nil
	}

	// Hand complete: check Shoot the Moon (all 13 Hearts + Queen of Spades).
	moonShooter := -1
	for i := range numSeats {
		if next.HandPoints[i] == maxHandPoints {
			moonShooter = i
			break
		}
	}
	if moonShooter >= 0 {
		next.MoonShooterSeat = moonShooter
		if len(next.MoonShots) != numSeats {
			next.MoonShots = make([]int, numSeats)
		}
		next.MoonShots[moonShooter]++
		if next.MoonMode == MoonSubtractSelf {
			next.TotalScores[moonShooter] -= maxHandPoints
		} else {
			for i := range numSeats {
				if i != moonShooter {
					next.TotalScores[i] += maxHandPoints
				}
			}
		}
		events = append(events, cards.EventBigPlay)
	} else {
		for i := range numSeats {
			next.TotalScores[i] += next.HandPoints[i]
		}
	}
	if next.JackOfDiamonds && next.JackWinnerSeat >= 0 && next.JackWinnerSeat < numSeats {
		next.HandPoints[next.JackWinnerSeat] -= 10
		next.TotalScores[next.JackWinnerSeat] -= 10
	}

	// Check match end condition.
	matchOver := false
	for i := range numSeats {
		if next.TotalScores[i] >= next.TargetScore {
			matchOver = true
			break
		}
	}
	if matchOver {
		next.Phase = PhaseFinished
		next.ActiveSeatIndex = -1
		minScore := next.TotalScores[0]
		for i := 1; i < numSeats; i++ {
			if next.TotalScores[i] < minScore {
				minScore = next.TotalScores[i]
			}
		}
		next.WinnerSeats = []int{}
		for i := range numSeats {
			if next.TotalScores[i] == minScore {
				next.WinnerSeats = append(next.WinnerSeats, i)
			}
		}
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
	next.dealHand()
	return next, []cards.BanterEvent{cards.EventGameStart}, nil
}

// SnapshotForSeat returns the hidden-hand-safe view strictly for viewerSeat.
func SnapshotForSeat(s *GameState, viewerSeat int) SeatSnapshot {
	if s == nil {
		return SeatSnapshot{MoonShooterSeat: -1, JackWinnerSeat: -1}
	}
	seats := make([]PublicSeatSummary, len(s.Seats))
	for i, seat := range s.Seats {
		seats[i] = PublicSeatSummary{
			Index:            seat.Index,
			Kind:             seat.Kind,
			UserID:           seat.UserID,
			CharacterID:      seat.CharacterID,
			DisplayName:      seat.DisplayName,
			Difficulty:       seat.Difficulty,
			Connected:        seat.Connected,
			Expression:       seat.Expression,
			HandCount:        len(s.Hands[i]),
			HandPoints:       s.HandPoints[i],
			TotalScore:       s.TotalScores[i],
			HasSubmittedPass: s.PassSubmitted[i],
		}
	}

	var myHand []cards.Card
	var received []cards.Card
	hasSubmitted := false
	var legal []cards.Card
	if viewerSeat >= 0 && viewerSeat < len(s.Seats) {
		myHand = cloneCards(s.Hands[viewerSeat])
		if s.Phase != PhasePassing && len(s.ReceivedPasses[viewerSeat]) > 0 {
			received = cloneCards(s.ReceivedPasses[viewerSeat])
		}
		hasSubmitted = s.PassSubmitted[viewerSeat]
		legal = LegalCards(s, viewerSeat)
	}
	if myHand == nil {
		myHand = []cards.Card{}
	}
	if legal == nil {
		legal = []cards.Card{}
	}

	var lastTrick *Trick
	if s.LastTrick != nil {
		lt := s.LastTrick.Clone()
		lastTrick = &lt
	}

	return SeatSnapshot{
		Phase:            s.Phase,
		HandNumber:       s.HandNumber,
		PassDirection:    s.PassDirection,
		ViewerSeat:       viewerSeat,
		ActiveSeat:       s.ActiveSeat(),
		MyHand:           myHand,
		ReceivedPass:     received,
		HasSubmittedPass: hasSubmitted,
		LegalCards:       legal,
		CanNextHand:      s.Phase == PhaseHandSummary,
		CurrentTrick:     s.CurrentTrick.Clone(),
		LastTrick:        lastTrick,
		TrickNumber:      s.TrickNumber,
		HeartsBroken:     s.HeartsBroken,
		HandPoints:       cloneInts(s.HandPoints),
		TotalScores:      cloneInts(s.TotalScores),
		MoonShooterSeat:  s.MoonShooterSeat,
		JackWinnerSeat:   s.JackWinnerSeat,
		TargetScore:      s.TargetScore,
		JackOfDiamonds:   s.JackOfDiamonds,
		MoonMode:         s.MoonMode,
		Seats:            seats,
		WinnerSeats:      cloneInts(s.WinnerSeats),
		IsTie:            len(s.WinnerSeats) > 1,
		TurnCount:        s.TurnCount,
	}
}

// Summary returns the final public match summary.
func Summary(s *GameState) RoundSummary {
	snap := SnapshotForSeat(s, -1)
	var moonShots []int
	if s != nil && len(s.MoonShots) > 0 {
		moonShots = cloneInts(s.MoonShots)
	}
	return RoundSummary{
		WinnerSeats:     snap.WinnerSeats,
		IsTie:           len(snap.WinnerSeats) > 1,
		TotalScores:     snap.TotalScores,
		HandNumber:      snap.HandNumber,
		TargetScore:     snap.TargetScore,
		MoonShooterSeat: snap.MoonShooterSeat,
		MoonShots:       moonShots,
		Seats:           snap.Seats,
	}
}

// Clone returns a deep copy of the Trick.
func (t Trick) Clone() Trick {
	out := Trick{
		LeadSeat:   t.LeadSeat,
		LeadSuit:   t.LeadSuit,
		WinnerSeat: t.WinnerSeat,
		Points:     t.Points,
		Cards:      make([]TrickPlay, len(t.Cards)),
	}
	copy(out.Cards, t.Cards)
	return out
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
	pending := make([][]cards.Card, len(s.PendingPasses))
	for i := range s.PendingPasses {
		pending[i] = cloneCards(s.PendingPasses[i])
	}
	received := make([][]cards.Card, len(s.ReceivedPasses))
	for i := range s.ReceivedPasses {
		received[i] = cloneCards(s.ReceivedPasses[i])
	}
	submitted := make([]bool, len(s.PassSubmitted))
	copy(submitted, s.PassSubmitted)

	var lastTrick *Trick
	if s.LastTrick != nil {
		lt := s.LastTrick.Clone()
		lastTrick = &lt
	}

	return &GameState{
		Seed:            s.Seed,
		Seats:           seats,
		Phase:           s.Phase,
		HandNumber:      s.HandNumber,
		PassDirection:   s.PassDirection,
		PendingPasses:   pending,
		PassSubmitted:   submitted,
		ReceivedPasses:  received,
		Hands:           hands,
		CurrentTrick:    s.CurrentTrick.Clone(),
		LastTrick:       lastTrick,
		TrickNumber:     s.TrickNumber,
		HeartsBroken:    s.HeartsBroken,
		PlayedCards:     cloneCards(s.PlayedCards),
		HandPoints:      cloneInts(s.HandPoints),
		TotalScores:     cloneInts(s.TotalScores),
		MoonShooterSeat: s.MoonShooterSeat,
		MoonShots:       cloneInts(s.MoonShots),
		JackWinnerSeat:  s.JackWinnerSeat,
		JackOfDiamonds:  s.JackOfDiamonds,
		MoonMode:        s.MoonMode,
		TargetScore:     s.TargetScore,
		ActiveSeatIndex: s.ActiveSeatIndex,
		WinnerSeats:     cloneInts(s.WinnerSeats),
		TurnCount:       s.TurnCount,
		RNGState:        s.RNGState,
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

func cloneInts(in []int) []int {
	if len(in) == 0 {
		return []int{}
	}
	out := make([]int, len(in))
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

var suitSortOrder = map[cards.Suit]int{
	cards.Clubs:    0,
	cards.Diamonds: 1,
	cards.Spades:   2,
	cards.Hearts:   3,
}

func sortCards(list []cards.Card) {
	sort.Slice(list, func(i, j int) bool {
		si := suitSortOrder[list[i].Suit]
		sj := suitSortOrder[list[j].Suit]
		if si != sj {
			return si < sj
		}
		return list[i].Rank < list[j].Rank
	})
}
