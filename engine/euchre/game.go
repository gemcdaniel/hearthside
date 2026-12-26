package euchre

import (
	"errors"
	"fmt"
	"sort"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	numSeats       = 4
	handSize       = 5
	tricksPerHand  = 5
	minTargetScore = 5
	maxTargetScore = 21
)

// Phase represents the lifecycle phase of a Euchre match.
type Phase string

// Euchre match phases.
const (
	PhaseBidRound1     Phase = "bid_round_1"
	PhaseDealerDiscard Phase = "dealer_discard"
	PhaseBidRound2     Phase = "bid_round_2"
	PhasePlaying       Phase = "playing"
	PhaseHandSummary   Phase = "hand_summary"
	PhaseFinished      Phase = "finished"
)

// ActionKind identifies the player action submitted to ApplyAction.
type ActionKind string

// Euchre action kinds.
const (
	ActionPass            ActionKind = "pass"
	ActionOrderUp         ActionKind = "order_up"
	ActionCallTrump       ActionKind = "call_trump"
	ActionCallFarmersHand ActionKind = "call_farmers_hand"
	ActionDiscard         ActionKind = "discard"
	ActionPlayCard        ActionKind = "play_card"
	ActionNextHand        ActionKind = "next_hand"
)

// Action represents a single Euchre move.
type Action struct {
	Kind  ActionKind  `json:"kind"`
	Suit  cards.Suit  `json:"suit,omitempty"`
	Alone bool        `json:"alone,omitempty"`
	Card  *cards.Card `json:"card,omitempty"`
}

// Options configures a Euchre match (D75).
type Options struct {
	TargetScore    int   `json:"targetScore,omitempty"`
	StickTheDealer *bool `json:"stickTheDealer,omitempty"`
	FarmersHand    bool  `json:"farmersHand,omitempty"`
}

// IsFarmersHand reports whether hand qualifies for a Farmer's Hand redeal
// (No Face, No Ace: all 5 cards are 9 or 10, i.e., >= 3 cards of 9/10 and zero Jacks/Queens/Kings/Aces).
func IsFarmersHand(hand []cards.Card) bool {
	if len(hand) == 0 {
		return false
	}
	lows := 0
	for _, c := range hand {
		if c.Rank == cards.Nine || c.Rank == cards.Ten {
			lows++
		} else if c.Rank >= cards.Jack {
			return false
		}
	}
	return lows >= 3
}

// TrickPlay records one card played in a trick by Seat.
type TrickPlay struct {
	Seat int        `json:"seat"`
	Card cards.Card `json:"card"`
}

// Trick stores the cards and outcome of a single trick.
type Trick struct {
	LeadSeat   int         `json:"leadSeat"`
	LeadSuit   cards.Suit  `json:"leadSuit,omitempty"`
	Cards      []TrickPlay `json:"cards"`
	WinnerSeat int         `json:"winnerSeat"`
}

// HandResult summarizes scoring at the end of a 5-trick hand.
type HandResult struct {
	MakerTeam     int    `json:"makerTeam"`
	GoingAlone    bool   `json:"goingAlone"`
	TricksWon     [2]int `json:"tricksWon"`
	ScoringTeam   int    `json:"scoringTeam"`
	PointsAwarded int    `json:"pointsAwarded"`
	Euchred       bool   `json:"euchred"`
	March         bool   `json:"march"`
}

// GameState stores the complete, serializable authoritative state of a Euchre match.
type GameState struct {
	Seed            uint64         `json:"seed"`
	Seats           []cards.Seat   `json:"seats"`
	Phase           Phase          `json:"phase"`
	HandNumber      int            `json:"handNumber"`
	DealerSeat      int            `json:"dealerSeat"`
	TurnedCard      cards.Card     `json:"turnedCard"`
	Kitty           []cards.Card   `json:"kitty"`
	TrumpSuit       cards.Suit     `json:"trumpSuit,omitempty"`
	MakerSeat       int            `json:"makerSeat"`
	MakerTeam       int            `json:"makerTeam"`
	GoingAlone      bool           `json:"goingAlone"`
	SittingOutSeat  int            `json:"sittingOutSeat"`
	Hands           [][]cards.Card `json:"hands"`
	CurrentTrick    Trick          `json:"currentTrick"`
	LastTrick       *Trick         `json:"lastTrick,omitempty"`
	TrickNumber     int            `json:"trickNumber"`
	PlayedCards     []cards.Card   `json:"playedCards"`
	TricksWon       [2]int         `json:"tricksWon"`
	TeamScores      [2]int         `json:"teamScores"`
	Euchres         [2]int         `json:"euchres,omitempty"`
	LoneMarches     [2]int         `json:"loneMarches,omitempty"`
	LastHandResult  *HandResult    `json:"lastHandResult,omitempty"`
	TargetScore     int            `json:"targetScore"`
	StickTheDealer  bool           `json:"stickTheDealer"`
	FarmersHand     bool           `json:"farmersHand,omitempty"`
	FarmersHandUsed bool           `json:"farmersHandUsed,omitempty"`
	BidPasses       int            `json:"bidPasses"`
	ActiveSeatIndex int            `json:"activeSeat"`
	WinnerTeam      int            `json:"winnerTeam"`
	TurnCount       int            `json:"turnCount"`
	RNGState        uint64         `json:"rngState"`
}

// TeamOf returns 0 for seats 0 & 2, 1 for seats 1 & 3.
func TeamOf(seat int) int {
	return ((seat % 2) + 2) % 2
}

// PartnerOf returns the teammate seat index across the table.
func PartnerOf(seat int) int {
	return (seat + 2) % numSeats
}

// SameColorSuit returns the suit matching the color of s (Spades↔Clubs, Hearts↔Diamonds).
func SameColorSuit(s cards.Suit) cards.Suit {
	switch s {
	case cards.Spades:
		return cards.Clubs
	case cards.Clubs:
		return cards.Spades
	case cards.Hearts:
		return cards.Diamonds
	case cards.Diamonds:
		return cards.Hearts
	default:
		return s
	}
}

// IsRightBower reports whether c is the Jack of the trump suit.
func IsRightBower(c cards.Card, trump cards.Suit) bool {
	return trump != "" && c.Rank == cards.Jack && c.Suit == trump
}

// IsLeftBower reports whether c is the Jack of the same-color suit as trump.
func IsLeftBower(c cards.Card, trump cards.Suit) bool {
	return trump != "" && c.Rank == cards.Jack && c.Suit == SameColorSuit(trump)
}

// EffectiveSuit returns trump for the Left Bower, and the printed suit otherwise.
func EffectiveSuit(c cards.Card, trump cards.Suit) cards.Suit {
	if IsLeftBower(c, trump) {
		return trump
	}
	return c.Suit
}

// CardStrength returns a comparable integer ranking for c given leadSuit and trump.
// Right Bower (100) > Left Bower (99) > trump A..9 (64..59) > lead A..9 (34..29) > off-suit (0).
func CardStrength(c cards.Card, leadSuit, trump cards.Suit) int {
	if IsRightBower(c, trump) {
		return 100
	}
	if IsLeftBower(c, trump) {
		return 99
	}
	eff := EffectiveSuit(c, trump)
	if trump != "" && eff == trump {
		return 50 + int(c.Rank)
	}
	if leadSuit != "" && eff == leadSuit {
		return 20 + int(c.Rank)
	}
	return 0
}

// ActiveSeat implements cardrooms.GameState. Returns -1 during hand_summary/finished.
func (s *GameState) ActiveSeat() int {
	if s == nil {
		return -1
	}
	switch s.Phase {
	case PhaseBidRound1, PhaseDealerDiscard, PhaseBidRound2, PhasePlaying:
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
	case PhaseBidRound1, PhaseDealerDiscard, PhaseBidRound2, PhasePlaying:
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

// PublicSeatSummary exposes non-secret seat metadata, team, and hand count.
type PublicSeatSummary struct {
	Index       int               `json:"index"`
	Team        int               `json:"team"`
	Kind        cards.SeatKind    `json:"kind"`
	UserID      string            `json:"userId,omitempty"`
	CharacterID cards.CharacterID `json:"characterId,omitempty"`
	DisplayName string            `json:"displayName"`
	Difficulty  cards.Difficulty  `json:"difficulty,omitempty"`
	Connected   bool              `json:"connected"`
	Expression  cards.Expression  `json:"expression"`
	HandCount   int               `json:"handCount"`
	SittingOut  bool              `json:"sittingOut"`
}

// SeatSnapshot is the hidden-hand-safe view delivered strictly to ViewerSeat.
// Other seats' hands and hidden kitty cards are never included.
type SeatSnapshot struct {
	Phase              Phase               `json:"phase"`
	HandNumber         int                 `json:"handNumber"`
	DealerSeat         int                 `json:"dealerSeat"`
	ViewerSeat         int                 `json:"viewerSeat"`
	ActiveSeat         int                 `json:"activeSeat"`
	TurnedCard         cards.Card          `json:"turnedCard"`
	TrumpSuit          cards.Suit          `json:"trumpSuit,omitempty"`
	MakerSeat          int                 `json:"makerSeat"`
	MakerTeam          int                 `json:"makerTeam"`
	GoingAlone         bool                `json:"goingAlone"`
	SittingOutSeat     int                 `json:"sittingOutSeat"`
	MyHand             []cards.Card        `json:"myHand"`
	LegalCards         []cards.Card        `json:"legalCards"`
	LegalCallSuits     []cards.Suit        `json:"legalCallSuits"`
	CanPass            bool                `json:"canPass"`
	CanOrderUp         bool                `json:"canOrderUp"`
	CanCallFarmersHand bool                `json:"canCallFarmersHand,omitempty"`
	FarmersHand        bool                `json:"farmersHand,omitempty"`
	CanNextHand        bool                `json:"canNextHand"`
	CurrentTrick       Trick               `json:"currentTrick"`
	LastTrick          *Trick              `json:"lastTrick,omitempty"`
	TrickNumber        int                 `json:"trickNumber"`
	TricksWon          [2]int              `json:"tricksWon"`
	TeamScores         [2]int              `json:"teamScores"`
	LastHandResult     *HandResult         `json:"lastHandResult,omitempty"`
	TargetScore        int                 `json:"targetScore"`
	StickTheDealer     bool                `json:"stickTheDealer"`
	Seats              []PublicSeatSummary `json:"seats"`
	WinnerTeam         int                 `json:"winnerTeam"`
	TurnCount          int                 `json:"turnCount"`
}

// RoundSummary holds final Euchre match results once Phase == PhaseFinished.
type RoundSummary struct {
	WinnerTeam  int                 `json:"winnerTeam"`
	TeamScores  [2]int              `json:"teamScores"`
	Euchres     [2]int              `json:"euchres,omitempty"`
	LoneMarches [2]int              `json:"loneMarches,omitempty"`
	HandNumber  int                 `json:"handNumber"`
	TargetScore int                 `json:"targetScore"`
	Seats       []PublicSeatSummary `json:"seats"`
}

// NewGame initializes a deterministic 4-player 2v2 Euchre match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) != numSeats {
		return nil, fmt.Errorf("euchre requires exactly %d seats (got %d)", numSeats, len(seats))
	}
	target := opts.TargetScore
	if target == 0 {
		target = DefaultTargetScore
	}
	if target < minTargetScore || target > maxTargetScore {
		return nil, fmt.Errorf("invalid targetScore %d (must be between %d and %d)", target, minTargetScore, maxTargetScore)
	}
	stick := true
	if opts.StickTheDealer != nil {
		stick = *opts.StickTheDealer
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

	st := &GameState{
		Seed:            seed,
		Seats:           clonedSeats,
		HandNumber:      1,
		DealerSeat:      0,
		MakerSeat:       -1,
		MakerTeam:       -1,
		SittingOutSeat:  -1,
		TargetScore:     target,
		StickTheDealer:  stick,
		FarmersHand:     opts.FarmersHand,
		ActiveSeatIndex: -1,
		WinnerTeam:      -1,
		RNGState:        cards.MaskSafeRNGState(seed ^ 0xa0761d6478bd642f),
	}
	st.dealHand()
	return st, nil
}

func (s *GameState) dealHand() {
	rng := cards.NewRNG(s.RNGState)
	dealSeed := rng.Uint64()
	s.RNGState = cards.MaskSafeRNGState(rng.Uint64())

	deck := cards.Shuffle(cards.EuchreDeck(), dealSeed)
	hands, rem, _ := cards.Deal(deck, numSeats, handSize)
	for i := range hands {
		sortCards(hands[i], "")
	}
	s.Hands = hands
	s.TurnedCard = rem[0]
	s.Kitty = cloneCards(rem[1:])
	s.TrumpSuit = ""
	s.MakerSeat = -1
	s.MakerTeam = -1
	s.GoingAlone = false
	s.SittingOutSeat = -1
	s.Phase = PhaseBidRound1
	s.BidPasses = 0
	s.FarmersHandUsed = false
	s.TrickNumber = 0
	s.TricksWon = [2]int{0, 0}
	s.PlayedCards = []cards.Card{}
	s.LastTrick = nil
	s.LastHandResult = nil
	s.CurrentTrick = Trick{LeadSeat: -1, Cards: []TrickPlay{}, WinnerSeat: -1}
	s.ActiveSeatIndex = (s.DealerSeat + 1) % numSeats
}

// LegalCallSuits returns the 3 suits eligible to be called during bid_round_2.
func LegalCallSuits(s *GameState, seatIndex int) []cards.Suit {
	if s == nil || s.Phase != PhaseBidRound2 || s.ActiveSeatIndex != seatIndex {
		return []cards.Suit{}
	}
	out := make([]cards.Suit, 0, 3)
	for _, suit := range []cards.Suit{cards.Clubs, cards.Diamonds, cards.Hearts, cards.Spades} {
		if suit != s.TurnedCard.Suit {
			out = append(out, suit)
		}
	}
	return out
}

// CanPassBid reports whether seatIndex may pass in the current bidding round.
func CanPassBid(s *GameState, seatIndex int) bool {
	if s == nil || s.ActiveSeatIndex != seatIndex {
		return false
	}
	if s.Phase == PhaseBidRound1 {
		return true
	}
	if s.Phase == PhaseBidRound2 {
		if s.StickTheDealer && seatIndex == s.DealerSeat && s.BidPasses == numSeats-1 {
			return false
		}
		return true
	}
	return false
}

// LegalCards returns legally playable/discardable cards for seatIndex.
func LegalCards(s *GameState, seatIndex int) []cards.Card {
	if s == nil || s.ActiveSeatIndex != seatIndex {
		return []cards.Card{}
	}
	if seatIndex < 0 || seatIndex >= len(s.Hands) {
		return []cards.Card{}
	}
	hand := s.Hands[seatIndex]
	if len(hand) == 0 {
		return []cards.Card{}
	}
	if s.Phase == PhaseDealerDiscard {
		return cloneCards(hand)
	}
	if s.Phase != PhasePlaying {
		return []cards.Card{}
	}
	// Leading a trick: any card is legal.
	if len(s.CurrentTrick.Cards) == 0 {
		return cloneCards(hand)
	}
	// Following trick: must follow lead suit using EffectiveSuit (Left Bower is trump!).
	leadSuit := s.CurrentTrick.LeadSuit
	matching := make([]cards.Card, 0, len(hand))
	for _, c := range hand {
		if EffectiveSuit(c, s.TrumpSuit) == leadSuit {
			matching = append(matching, c)
		}
	}
	if len(matching) > 0 {
		return matching
	}
	return cloneCards(hand)
}

// ApplyAction validates and applies a Euchre action, returning a cloned next state and banter events.
func ApplyAction(s *GameState, seatIndex int, act Action) (*GameState, []cards.BanterEvent, error) {
	if s == nil {
		return nil, nil, errors.New("missing euchre state")
	}
	if seatIndex < 0 || seatIndex >= numSeats {
		return nil, nil, fmt.Errorf("invalid seat index %d", seatIndex)
	}

	next := s.Clone()
	switch act.Kind {
	case ActionPass:
		return applyPass(next, seatIndex)
	case ActionOrderUp:
		return applyOrderUp(next, seatIndex, act.Alone)
	case ActionCallTrump:
		return applyCallTrump(next, seatIndex, act.Suit, act.Alone)
	case ActionCallFarmersHand:
		return applyCallFarmersHand(next, seatIndex)
	case ActionDiscard:
		if act.Card == nil {
			return nil, nil, errors.New("discard requires card")
		}
		return applyDiscard(next, seatIndex, *act.Card)
	case ActionPlayCard:
		if act.Card == nil {
			return nil, nil, errors.New("play_card requires card")
		}
		return applyPlayCard(next, seatIndex, *act.Card)
	case ActionNextHand:
		return applyNextHand(next)
	default:
		return nil, nil, fmt.Errorf("unknown euchre action %q", act.Kind)
	}
}

func applyPass(next *GameState, seatIndex int) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhaseBidRound1 && next.Phase != PhaseBidRound2 {
		return nil, nil, errors.New("cannot pass outside bidding phase")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}
	if !CanPassBid(next, seatIndex) {
		return nil, nil, errors.New("dealer is stuck and must call trump")
	}

	next.TurnCount++
	next.BidPasses++

	if next.Phase == PhaseBidRound1 {
		if next.BidPasses >= numSeats {
			next.Phase = PhaseBidRound2
			next.BidPasses = 0
			next.ActiveSeatIndex = (next.DealerSeat + 1) % numSeats
			return next, nil, nil
		}
		next.ActiveSeatIndex = (seatIndex + 1) % numSeats
		return next, nil, nil
	}

	// Bid Round 2: if dealer passes (only allowed when StickTheDealer == false), redeal with next dealer.
	if next.BidPasses >= numSeats {
		next.HandNumber++
		next.DealerSeat = (next.DealerSeat + 1) % numSeats
		next.dealHand()
		return next, []cards.BanterEvent{cards.EventGameStart}, nil
	}
	next.ActiveSeatIndex = (seatIndex + 1) % numSeats
	return next, nil, nil
}

func applyOrderUp(next *GameState, seatIndex int, alone bool) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhaseBidRound1 {
		return nil, nil, errors.New("order_up only allowed in bid_round_1")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}
	next.TrumpSuit = next.TurnedCard.Suit
	next.MakerSeat = seatIndex
	next.MakerTeam = TeamOf(seatIndex)
	next.GoingAlone = alone
	if alone {
		next.SittingOutSeat = PartnerOf(seatIndex)
	} else {
		next.SittingOutSeat = -1
	}

	// Dealer picks up turned card (6 cards) and must discard 1.
	next.Hands[next.DealerSeat] = append(next.Hands[next.DealerSeat], next.TurnedCard)
	sortCards(next.Hands[next.DealerSeat], next.TrumpSuit)
	next.Phase = PhaseDealerDiscard
	next.ActiveSeatIndex = next.DealerSeat
	next.TurnCount++

	var events []cards.BanterEvent
	if alone {
		events = append(events, cards.EventBigPlay)
	}
	return next, events, nil
}

func applyCallFarmersHand(next *GameState, seatIndex int) (*GameState, []cards.BanterEvent, error) {
	if !next.FarmersHand {
		return nil, nil, errors.New("farmers hand is not enabled")
	}
	if next.Phase != PhaseBidRound1 {
		return nil, nil, errors.New("farmers hand only allowed in bid_round_1")
	}
	if next.FarmersHandUsed {
		return nil, nil, errors.New("farmers hand already used this hand")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}
	if !IsFarmersHand(next.Hands[seatIndex]) {
		return nil, nil, errors.New("hand does not qualify for farmers hand")
	}
	next.TurnCount++
	next.dealHand()
	next.FarmersHandUsed = true
	return next, []cards.BanterEvent{cards.EventGameStart}, nil
}

func applyDiscard(next *GameState, seatIndex int, card cards.Card) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhaseDealerDiscard {
		return nil, nil, errors.New("not in dealer_discard phase")
	}
	if seatIndex != next.DealerSeat {
		return nil, nil, errors.New("only the dealer may discard")
	}
	idx := indexOfCard(next.Hands[seatIndex], card)
	if idx < 0 {
		return nil, nil, fmt.Errorf("card %s not in hand", card.String())
	}
	next.Hands[seatIndex] = append(next.Hands[seatIndex][:idx], next.Hands[seatIndex][idx+1:]...)
	sortCards(next.Hands[seatIndex], next.TrumpSuit)
	next.TurnCount++
	next.startTrickPlay()
	return next, nil, nil
}

func applyCallTrump(next *GameState, seatIndex int, suit cards.Suit, alone bool) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhaseBidRound2 {
		return nil, nil, errors.New("call_trump only allowed in bid_round_2")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}
	if !suit.Valid() || suit == next.TurnedCard.Suit {
		return nil, nil, fmt.Errorf("invalid trump suit %q", suit)
	}
	next.TrumpSuit = suit
	next.MakerSeat = seatIndex
	next.MakerTeam = TeamOf(seatIndex)
	next.GoingAlone = alone
	if alone {
		next.SittingOutSeat = PartnerOf(seatIndex)
	} else {
		next.SittingOutSeat = -1
	}
	next.TurnCount++
	next.startTrickPlay()

	var events []cards.BanterEvent
	if alone {
		events = append(events, cards.EventBigPlay)
	}
	return next, events, nil
}

func (s *GameState) startTrickPlay() {
	for i := range numSeats {
		sortCards(s.Hands[i], s.TrumpSuit)
	}
	lead := s.nextActiveSeat((s.DealerSeat + 1) % numSeats)
	s.Phase = PhasePlaying
	s.TrickNumber = 1
	s.ActiveSeatIndex = lead
	s.CurrentTrick = Trick{LeadSeat: lead, Cards: []TrickPlay{}, WinnerSeat: -1}
}

func (s *GameState) nextActiveSeat(from int) int {
	seat := from % numSeats
	for range numSeats {
		if seat != s.SittingOutSeat {
			return seat
		}
		seat = (seat + 1) % numSeats
	}
	return seat
}

func applyPlayCard(next *GameState, seatIndex int, card cards.Card) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhasePlaying {
		return nil, nil, errors.New("not in playing phase")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}
	if seatIndex == next.SittingOutSeat {
		return nil, nil, errors.New("seat is sitting out this hand")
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
		next.CurrentTrick.LeadSuit = EffectiveSuit(card, next.TrumpSuit)
	}
	next.CurrentTrick.Cards = append(next.CurrentTrick.Cards, TrickPlay{
		Seat: seatIndex,
		Card: card,
	})
	next.TurnCount++

	expectedCards := numSeats
	if next.GoingAlone {
		expectedCards = numSeats - 1
	}
	if len(next.CurrentTrick.Cards) < expectedCards {
		next.ActiveSeatIndex = next.nextActiveSeat((seatIndex + 1) % numSeats)
		return next, nil, nil
	}

	// Trick complete.
	winner := next.CurrentTrick.Cards[0].Seat
	bestStr := CardStrength(next.CurrentTrick.Cards[0].Card, next.CurrentTrick.LeadSuit, next.TrumpSuit)
	winningCard := next.CurrentTrick.Cards[0].Card
	aceTrumped := false

	for _, tp := range next.CurrentTrick.Cards[1:] {
		str := CardStrength(tp.Card, next.CurrentTrick.LeadSuit, next.TrumpSuit)
		if str > bestStr {
			if winningCard.Rank == cards.Ace && EffectiveSuit(winningCard, next.TrumpSuit) != next.TrumpSuit && EffectiveSuit(tp.Card, next.TrumpSuit) == next.TrumpSuit {
				aceTrumped = true
			}
			bestStr = str
			winner = tp.Seat
			winningCard = tp.Card
		}
	}

	next.CurrentTrick.WinnerSeat = winner
	completed := next.CurrentTrick.Clone()
	next.LastTrick = &completed
	next.TricksWon[TeamOf(winner)]++

	var events []cards.BanterEvent
	if IsRightBower(winningCard, next.TrumpSuit) || IsLeftBower(winningCard, next.TrumpSuit) {
		events = append(events, cards.EventBigPlay)
	} else if aceTrumped {
		events = append(events, cards.EventGotBlocked)
	} else {
		events = append(events, cards.EventWinTrick)
	}

	next.CurrentTrick = Trick{LeadSeat: winner, Cards: []TrickPlay{}, WinnerSeat: -1}

	if next.TrickNumber < tricksPerHand {
		next.TrickNumber++
		next.ActiveSeatIndex = winner
		return next, events, nil
	}

	// Hand complete: score it.
	makerTricks := next.TricksWon[next.MakerTeam]
	res := &HandResult{
		MakerTeam:  next.MakerTeam,
		GoingAlone: next.GoingAlone,
		TricksWon:  next.TricksWon,
	}
	if makerTricks == 5 {
		res.ScoringTeam = next.MakerTeam
		res.March = true
		if next.GoingAlone {
			res.PointsAwarded = 4
			next.LoneMarches[res.ScoringTeam]++
		} else {
			res.PointsAwarded = 2
		}
		events = append(events, cards.EventBigPlay)
	} else if makerTricks >= 3 {
		res.ScoringTeam = next.MakerTeam
		res.PointsAwarded = 1
	} else {
		res.ScoringTeam = 1 - next.MakerTeam
		res.PointsAwarded = 2
		res.Euchred = true
		next.Euchres[res.ScoringTeam]++
		events = append(events, cards.EventGotBlocked)
	}
	next.TeamScores[res.ScoringTeam] += res.PointsAwarded
	next.LastHandResult = res

	if next.TeamScores[0] >= next.TargetScore || next.TeamScores[1] >= next.TargetScore {
		next.Phase = PhaseFinished
		next.ActiveSeatIndex = -1
		if next.TeamScores[0] >= next.TeamScores[1] {
			next.WinnerTeam = 0
		} else {
			next.WinnerTeam = 1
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
	next.DealerSeat = (next.DealerSeat + 1) % numSeats
	next.dealHand()
	return next, []cards.BanterEvent{cards.EventGameStart}, nil
}

// SnapshotForSeat returns the hidden-hand-safe view strictly for viewerSeat.
func SnapshotForSeat(s *GameState, viewerSeat int) SeatSnapshot {
	if s == nil {
		return SeatSnapshot{MakerSeat: -1, MakerTeam: -1, SittingOutSeat: -1, WinnerTeam: -1}
	}
	seats := make([]PublicSeatSummary, len(s.Seats))
	for i, seat := range s.Seats {
		seats[i] = PublicSeatSummary{
			Index:       seat.Index,
			Team:        TeamOf(seat.Index),
			Kind:        seat.Kind,
			UserID:      seat.UserID,
			CharacterID: seat.CharacterID,
			DisplayName: seat.DisplayName,
			Difficulty:  seat.Difficulty,
			Connected:   seat.Connected,
			Expression:  seat.Expression,
			HandCount:   len(s.Hands[i]),
			SittingOut:  i == s.SittingOutSeat,
		}
	}

	var myHand []cards.Card
	if viewerSeat >= 0 && viewerSeat < len(s.Hands) {
		myHand = cloneCards(s.Hands[viewerSeat])
	} else {
		myHand = []cards.Card{}
	}

	var lastTrick *Trick
	if s.LastTrick != nil {
		lt := s.LastTrick.Clone()
		lastTrick = &lt
	}
	var lastRes *HandResult
	if s.LastHandResult != nil {
		lr := *s.LastHandResult
		lastRes = &lr
	}

	return SeatSnapshot{
		Phase:              s.Phase,
		HandNumber:         s.HandNumber,
		DealerSeat:         s.DealerSeat,
		ViewerSeat:         viewerSeat,
		ActiveSeat:         s.ActiveSeat(),
		TurnedCard:         s.TurnedCard,
		TrumpSuit:          s.TrumpSuit,
		MakerSeat:          s.MakerSeat,
		MakerTeam:          s.MakerTeam,
		GoingAlone:         s.GoingAlone,
		SittingOutSeat:     s.SittingOutSeat,
		MyHand:             myHand,
		LegalCards:         LegalCards(s, viewerSeat),
		LegalCallSuits:     LegalCallSuits(s, viewerSeat),
		CanPass:            CanPassBid(s, viewerSeat),
		CanOrderUp:         s.Phase == PhaseBidRound1 && s.ActiveSeatIndex == viewerSeat,
		CanCallFarmersHand: s.FarmersHand && !s.FarmersHandUsed && s.Phase == PhaseBidRound1 && s.ActiveSeatIndex == viewerSeat && viewerSeat >= 0 && viewerSeat < len(s.Hands) && IsFarmersHand(s.Hands[viewerSeat]),
		FarmersHand:        s.FarmersHand,
		CanNextHand:        s.Phase == PhaseHandSummary,
		CurrentTrick:       s.CurrentTrick.Clone(),
		LastTrick:          lastTrick,
		TrickNumber:        s.TrickNumber,
		TricksWon:          s.TricksWon,
		TeamScores:         s.TeamScores,
		LastHandResult:     lastRes,
		TargetScore:        s.TargetScore,
		StickTheDealer:     s.StickTheDealer,
		Seats:              seats,
		WinnerTeam:         s.WinnerTeam,
		TurnCount:          s.TurnCount,
	}
}

// Summary returns the final public match summary.
func Summary(s *GameState) RoundSummary {
	snap := SnapshotForSeat(s, -1)
	var euchres, loneMarches [2]int
	if s != nil {
		euchres = s.Euchres
		loneMarches = s.LoneMarches
	}
	return RoundSummary{
		WinnerTeam:  snap.WinnerTeam,
		TeamScores:  snap.TeamScores,
		Euchres:     euchres,
		LoneMarches: loneMarches,
		HandNumber:  snap.HandNumber,
		TargetScore: snap.TargetScore,
		Seats:       snap.Seats,
	}
}

// Clone returns a deep copy of the Trick.
func (t Trick) Clone() Trick {
	out := Trick{
		LeadSeat:   t.LeadSeat,
		LeadSuit:   t.LeadSuit,
		WinnerSeat: t.WinnerSeat,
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
	var lastTrick *Trick
	if s.LastTrick != nil {
		lt := s.LastTrick.Clone()
		lastTrick = &lt
	}
	var lastRes *HandResult
	if s.LastHandResult != nil {
		lr := *s.LastHandResult
		lastRes = &lr
	}
	return &GameState{
		Seed:            s.Seed,
		Seats:           seats,
		Phase:           s.Phase,
		HandNumber:      s.HandNumber,
		DealerSeat:      s.DealerSeat,
		TurnedCard:      s.TurnedCard,
		Kitty:           cloneCards(s.Kitty),
		TrumpSuit:       s.TrumpSuit,
		MakerSeat:       s.MakerSeat,
		MakerTeam:       s.MakerTeam,
		GoingAlone:      s.GoingAlone,
		SittingOutSeat:  s.SittingOutSeat,
		Hands:           hands,
		CurrentTrick:    s.CurrentTrick.Clone(),
		LastTrick:       lastTrick,
		TrickNumber:     s.TrickNumber,
		PlayedCards:     cloneCards(s.PlayedCards),
		TricksWon:       s.TricksWon,
		TeamScores:      s.TeamScores,
		Euchres:         s.Euchres,
		LoneMarches:     s.LoneMarches,
		LastHandResult:  lastRes,
		TargetScore:     s.TargetScore,
		StickTheDealer:  s.StickTheDealer,
		FarmersHand:     s.FarmersHand,
		FarmersHandUsed: s.FarmersHandUsed,
		BidPasses:       s.BidPasses,
		ActiveSeatIndex: s.ActiveSeatIndex,
		WinnerTeam:      s.WinnerTeam,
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

func sortCards(list []cards.Card, trump cards.Suit) {
	sort.Slice(list, func(i, j int) bool {
		si := EffectiveSuit(list[i], trump)
		sj := EffectiveSuit(list[j], trump)
		if si != sj {
			if si == trump {
				return true
			}
			if sj == trump {
				return false
			}
			return suitSortOrder[si] < suitSortOrder[sj]
		}
		if si == trump {
			return CardStrength(list[i], trump, trump) > CardStrength(list[j], trump, trump)
		}
		return list[i].Rank < list[j].Rank
	})
}
