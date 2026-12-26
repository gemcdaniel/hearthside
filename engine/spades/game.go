package spades

import (
	"errors"
	"fmt"
	"sort"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	numSeats       = 4
	handSize       = 13
	minTargetScore = 100
	maxTargetScore = 1000
	bagPenaltyAt   = 10
	bagPenaltyPts  = 100
	nilBonusPts    = 100
	blindNilPts    = 200
)

var aceOfSpades = cards.Card{Rank: cards.Ace, Suit: cards.Spades}

// Phase represents the lifecycle phase of a Spades match.
type Phase string

// Spades match phases.
const (
	PhaseBidding     Phase = "bidding"
	PhasePlaying     Phase = "playing"
	PhaseHandSummary Phase = "hand_summary"
	PhaseFinished    Phase = "finished"
)

// ActionKind identifies the player action submitted to ApplyAction.
type ActionKind string

// Spades action kinds.
const (
	ActionBid         ActionKind = "bid"
	ActionBidBlindNil ActionKind = "bid_blind_nil"
	ActionPlayCard    ActionKind = "play_card"
	ActionNextHand    ActionKind = "next_hand"
)

// Action represents a single Spades move.
type Action struct {
	Kind     ActionKind  `json:"kind"`
	Bid      *int        `json:"bid,omitempty"`
	BlindNil bool        `json:"blindNil,omitempty"`
	Card     *cards.Card `json:"card,omitempty"`
}

// Options configures a Spades match (D75).
type Options struct {
	TargetScore       int   `json:"targetScore,omitempty"`
	BagPenaltyEnabled *bool `json:"bagPenaltyEnabled,omitempty"`
	BlindNilEnabled   bool  `json:"blindNilEnabled,omitempty"`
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
}

// TeamHandBreakdown summarizes one team's scoring outcome for a completed hand.
type TeamHandBreakdown struct {
	Team           int  `json:"team"`
	ContractBid    int  `json:"contractBid"`
	ContractTricks int  `json:"contractTricks"`
	ContractPoints int  `json:"contractPoints"`
	NilBonus       int  `json:"nilBonus"`
	BagsGained     int  `json:"bagsGained"`
	BagPenalty     int  `json:"bagPenalty"`
	TotalDelta     int  `json:"totalDelta"`
	Set            bool `json:"set"`
}

// GameState stores the complete, serializable authoritative state of a Spades match.
type GameState struct {
	Seed              uint64              `json:"seed"`
	Seats             []cards.Seat        `json:"seats"`
	Phase             Phase               `json:"phase"`
	HandNumber        int                 `json:"handNumber"`
	DealerSeat        int                 `json:"dealerSeat"`
	Bids              [4]int              `json:"bids"`
	Hands             [][]cards.Card      `json:"hands"`
	CurrentTrick      Trick               `json:"currentTrick"`
	LastTrick         *Trick              `json:"lastTrick,omitempty"`
	TrickNumber       int                 `json:"trickNumber"`
	SpadesBroken      bool                `json:"spadesBroken"`
	PlayedCards       []cards.Card        `json:"playedCards"`
	TricksWon         [4]int              `json:"tricksWon"`
	TeamScores        [2]int              `json:"teamScores"`
	TeamBags          [2]int              `json:"teamBags"`
	NilsMade          [4]int              `json:"nilsMade,omitempty"`
	BagPenaltyEnabled bool                `json:"bagPenaltyEnabled"`
	BlindNilEnabled   bool                `json:"blindNilEnabled,omitempty"`
	BlindNilSeats     [4]bool             `json:"blindNilSeats,omitempty"`
	LastHandBreakdown []TeamHandBreakdown `json:"lastHandBreakdown,omitempty"`
	TargetScore       int                 `json:"targetScore"`
	ActiveSeatIndex   int                 `json:"activeSeat"`
	WinnerTeam        int                 `json:"winnerTeam"`
	TurnCount         int                 `json:"turnCount"`
	RNGState          uint64              `json:"rngState"`
}

// TeamOf returns 0 for seats 0 & 2, 1 for seats 1 & 3.
func TeamOf(seat int) int {
	return ((seat % 2) + 2) % 2
}

// PartnerOf returns the teammate seat index across the table.
func PartnerOf(seat int) int {
	return (seat + 2) % numSeats
}

// CardStrength ranks c relative to leadSuit with Spades always trump.
func CardStrength(c cards.Card, leadSuit cards.Suit) int {
	if c.Suit == cards.Spades {
		return 50 + int(c.Rank)
	}
	if leadSuit != "" && c.Suit == leadSuit {
		return 20 + int(c.Rank)
	}
	return 0
}

// ActiveSeat implements cardrooms.GameState. Returns -1 outside bidding/playing.
func (s *GameState) ActiveSeat() int {
	if s == nil {
		return -1
	}
	if s.Phase == PhaseBidding || s.Phase == PhasePlaying {
		return s.ActiveSeatIndex
	}
	return -1
}

// CanSeatAct implements cardrooms.MultiSeatGameState.
func (s *GameState) CanSeatAct(seatIndex int) bool {
	if s == nil || seatIndex < 0 || seatIndex >= len(s.Seats) {
		return false
	}
	switch s.Phase {
	case PhaseBidding, PhasePlaying:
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

// PublicSeatSummary exposes non-secret player metadata, team, bid, and tricks won.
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
	Bid         int               `json:"bid"`
	TricksWon   int               `json:"tricksWon"`
}

// SeatSnapshot is the hidden-hand-safe view delivered strictly to ViewerSeat.
type SeatSnapshot struct {
	Phase             Phase               `json:"phase"`
	HandNumber        int                 `json:"handNumber"`
	DealerSeat        int                 `json:"dealerSeat"`
	ViewerSeat        int                 `json:"viewerSeat"`
	ActiveSeat        int                 `json:"activeSeat"`
	Bids              [4]int              `json:"bids"`
	MyHand            []cards.Card        `json:"myHand"`
	LegalCards        []cards.Card        `json:"legalCards"`
	CanBid            bool                `json:"canBid"`
	CanBidBlindNil    bool                `json:"canBidBlindNil,omitempty"`
	BagPenaltyEnabled bool                `json:"bagPenaltyEnabled"`
	BlindNilEnabled   bool                `json:"blindNilEnabled,omitempty"`
	BlindNilSeats     [4]bool             `json:"blindNilSeats,omitempty"`
	CanNextHand       bool                `json:"canNextHand"`
	CurrentTrick      Trick               `json:"currentTrick"`
	LastTrick         *Trick              `json:"lastTrick,omitempty"`
	TrickNumber       int                 `json:"trickNumber"`
	SpadesBroken      bool                `json:"spadesBroken"`
	TricksWon         [4]int              `json:"tricksWon"`
	TeamScores        [2]int              `json:"teamScores"`
	TeamBags          [2]int              `json:"teamBags"`
	LastHandBreakdown []TeamHandBreakdown `json:"lastHandBreakdown,omitempty"`
	TargetScore       int                 `json:"targetScore"`
	Seats             []PublicSeatSummary `json:"seats"`
	WinnerTeam        int                 `json:"winnerTeam"`
	TurnCount         int                 `json:"turnCount"`
}

// RoundSummary holds final Spades match results once Phase == PhaseFinished.
type RoundSummary struct {
	WinnerTeam  int                 `json:"winnerTeam"`
	TeamScores  [2]int              `json:"teamScores"`
	TeamBags    [2]int              `json:"teamBags"`
	NilsMade    [4]int              `json:"nilsMade,omitempty"`
	HandNumber  int                 `json:"handNumber"`
	TargetScore int                 `json:"targetScore"`
	Seats       []PublicSeatSummary `json:"seats"`
}

// NewGame initializes a deterministic 4-player 2v2 Spades match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) != numSeats {
		return nil, fmt.Errorf("spades requires exactly %d seats (got %d)", numSeats, len(seats))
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

	bagPenalty := true
	if opts.BagPenaltyEnabled != nil {
		bagPenalty = *opts.BagPenaltyEnabled
	}

	st := &GameState{
		Seed:              seed,
		Seats:             clonedSeats,
		HandNumber:        1,
		DealerSeat:        0,
		Bids:              [4]int{-1, -1, -1, -1},
		TargetScore:       target,
		BagPenaltyEnabled: bagPenalty,
		BlindNilEnabled:   opts.BlindNilEnabled,
		ActiveSeatIndex:   -1,
		WinnerTeam:        -1,
		RNGState:          cards.MaskSafeRNGState(seed ^ 0x6a09e667f3bcc909),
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
	s.Bids = [4]int{-1, -1, -1, -1}
	s.BlindNilSeats = [4]bool{}
	s.TricksWon = [4]int{0, 0, 0, 0}
	s.PlayedCards = []cards.Card{}
	s.SpadesBroken = false
	s.LastTrick = nil
	s.LastHandBreakdown = nil
	s.TrickNumber = 0
	s.CurrentTrick = Trick{LeadSeat: -1, Cards: []TrickPlay{}, WinnerSeat: -1}
	s.Phase = PhaseBidding
	s.ActiveSeatIndex = (s.DealerSeat + 1) % numSeats
}

// LegalCards returns legally playable cards for seatIndex during PhasePlaying.
func LegalCards(s *GameState, seatIndex int) []cards.Card {
	if s == nil || s.Phase != PhasePlaying || s.ActiveSeatIndex != seatIndex {
		return []cards.Card{}
	}
	if seatIndex < 0 || seatIndex >= len(s.Hands) {
		return []cards.Card{}
	}
	hand := s.Hands[seatIndex]
	if len(hand) == 0 {
		return []cards.Card{}
	}

	// Leading a trick: cannot lead Spades until broken unless holding only Spades.
	if len(s.CurrentTrick.Cards) == 0 {
		if !s.SpadesBroken {
			nonSpades := make([]cards.Card, 0, len(hand))
			for _, c := range hand {
				if c.Suit != cards.Spades {
					nonSpades = append(nonSpades, c)
				}
			}
			if len(nonSpades) > 0 {
				return nonSpades
			}
		}
		return cloneCards(hand)
	}

	// Following a trick: must follow lead suit if able.
	leadSuit := s.CurrentTrick.LeadSuit
	matching := make([]cards.Card, 0, len(hand))
	for _, c := range hand {
		if c.Suit == leadSuit {
			matching = append(matching, c)
		}
	}
	if len(matching) > 0 {
		return matching
	}
	return cloneCards(hand)
}

// ApplyAction validates and applies a Spades action, returning a cloned next state and banter events.
func ApplyAction(s *GameState, seatIndex int, act Action) (*GameState, []cards.BanterEvent, error) {
	if s == nil {
		return nil, nil, errors.New("missing spades state")
	}
	if seatIndex < 0 || seatIndex >= numSeats {
		return nil, nil, fmt.Errorf("invalid seat index %d", seatIndex)
	}

	next := s.Clone()
	switch act.Kind {
	case ActionBid:
		if act.BlindNil {
			return applyBidBlindNil(next, seatIndex)
		}
		if act.Bid == nil {
			return nil, nil, errors.New("bid action requires bid value")
		}
		return applyBid(next, seatIndex, *act.Bid)
	case ActionBidBlindNil:
		return applyBidBlindNil(next, seatIndex)
	case ActionPlayCard:
		if act.Card == nil {
			return nil, nil, errors.New("play_card requires card")
		}
		return applyPlayCard(next, seatIndex, *act.Card)
	case ActionNextHand:
		return applyNextHand(next)
	default:
		return nil, nil, fmt.Errorf("unknown spades action %q", act.Kind)
	}
}

func applyBidBlindNil(next *GameState, seatIndex int) (*GameState, []cards.BanterEvent, error) {
	if !next.BlindNilEnabled {
		return nil, nil, errors.New("blind nil is not enabled")
	}
	if next.Phase != PhaseBidding {
		return nil, nil, errors.New("not in bidding phase")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}
	if next.TeamScores[TeamOf(seatIndex)] > next.TeamScores[1-TeamOf(seatIndex)]-100 {
		return nil, nil, errors.New("blind nil only allowed when trailing by at least 100 points")
	}
	next.BlindNilSeats[seatIndex] = true
	return applyBid(next, seatIndex, 0)
}

func applyBid(next *GameState, seatIndex, bid int) (*GameState, []cards.BanterEvent, error) {
	if next.Phase != PhaseBidding {
		return nil, nil, errors.New("not in bidding phase")
	}
	if seatIndex != next.ActiveSeatIndex {
		return nil, nil, errors.New("not your turn")
	}
	if bid < 0 || bid > handSize {
		return nil, nil, fmt.Errorf("bid %d out of range (0..%d)", bid, handSize)
	}

	next.Bids[seatIndex] = bid
	next.TurnCount++

	var events []cards.BanterEvent
	if bid == 0 {
		events = append(events, cards.EventBigPlay)
	}

	allBid := true
	for i := range numSeats {
		if next.Bids[i] < 0 {
			allBid = false
			break
		}
	}
	if !allBid {
		next.ActiveSeatIndex = (seatIndex + 1) % numSeats
		return next, events, nil
	}

	lead := (next.DealerSeat + 1) % numSeats
	next.Phase = PhasePlaying
	next.TrickNumber = 1
	next.ActiveSeatIndex = lead
	next.CurrentTrick = Trick{LeadSeat: lead, Cards: []TrickPlay{}, WinnerSeat: -1}
	events = append(events, cards.EventGameStart)
	return next, events, nil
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
	if card.Suit == cards.Spades {
		next.SpadesBroken = true
	}
	next.TurnCount++

	if len(next.CurrentTrick.Cards) < numSeats {
		next.ActiveSeatIndex = (seatIndex + 1) % numSeats
		return next, nil, nil
	}

	// Trick complete.
	winner := next.CurrentTrick.Cards[0].Seat
	bestStr := CardStrength(next.CurrentTrick.Cards[0].Card, next.CurrentTrick.LeadSuit)
	winningCard := next.CurrentTrick.Cards[0].Card
	for _, tp := range next.CurrentTrick.Cards[1:] {
		str := CardStrength(tp.Card, next.CurrentTrick.LeadSuit)
		if str > bestStr {
			bestStr = str
			winner = tp.Seat
			winningCard = tp.Card
		}
	}

	next.CurrentTrick.WinnerSeat = winner
	completed := next.CurrentTrick.Clone()
	next.LastTrick = &completed
	next.TricksWon[winner]++

	var events []cards.BanterEvent
	if winningCard == aceOfSpades {
		events = append(events, cards.EventBigPlay)
	} else {
		events = append(events, cards.EventWinTrick)
	}

	next.CurrentTrick = Trick{LeadSeat: winner, Cards: []TrickPlay{}, WinnerSeat: -1}

	if next.TrickNumber < handSize {
		next.TrickNumber++
		next.ActiveSeatIndex = winner
		return next, events, nil
	}

	// Hand complete: score both teams.
	breakdown := make([]TeamHandBreakdown, 2)
	for team := range 2 {
		sA := team
		sB := team + 2
		b := TeamHandBreakdown{Team: team}
		contractBid := 0
		contractTricks := 0
		failedNilTricks := 0

		for _, seat := range []int{sA, sB} {
			if next.Bids[seat] == 0 {
				bonus := nilBonusPts
				if next.BlindNilSeats[seat] {
					bonus = blindNilPts
				}
				if next.TricksWon[seat] == 0 {
					b.NilBonus += bonus
					next.NilsMade[seat]++
					events = append(events, cards.EventBigPlay)
				} else {
					b.NilBonus -= bonus
					failedNilTricks += next.TricksWon[seat]
					events = append(events, cards.EventGotBlocked)
				}
			} else {
				contractBid += next.Bids[seat]
				contractTricks += next.TricksWon[seat]
			}
		}

		b.ContractBid = contractBid
		b.ContractTricks = contractTricks
		if contractBid > 0 {
			if contractTricks >= contractBid {
				overtricks := contractTricks - contractBid
				b.ContractPoints = contractBid*10 + overtricks
				b.BagsGained += overtricks
			} else {
				b.ContractPoints = -contractBid * 10
				b.Set = true
				events = append(events, cards.EventGotBlocked)
			}
		}
		// Failed Nil tricks count only as bags (not toward partner's bid or contract points).
		if failedNilTricks > 0 {
			b.BagsGained += failedNilTricks
		}

		next.TeamBags[team] += b.BagsGained
		if next.BagPenaltyEnabled {
			for next.TeamBags[team] >= bagPenaltyAt {
				next.TeamBags[team] -= bagPenaltyAt
				b.BagPenalty -= bagPenaltyPts
				events = append(events, cards.EventGotBlocked)
			}
		}

		b.TotalDelta = b.ContractPoints + b.NilBonus + b.BagPenalty
		next.TeamScores[team] += b.TotalDelta
		breakdown[team] = b
	}
	next.LastHandBreakdown = breakdown

	// Check match end: at least one team >= targetScore and scores not tied.
	if (next.TeamScores[0] >= next.TargetScore || next.TeamScores[1] >= next.TargetScore) &&
		next.TeamScores[0] != next.TeamScores[1] {
		next.Phase = PhaseFinished
		next.ActiveSeatIndex = -1
		if next.TeamScores[0] > next.TeamScores[1] {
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
		return SeatSnapshot{Bids: [4]int{-1, -1, -1, -1}, WinnerTeam: -1}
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
			Bid:         s.Bids[i],
			TricksWon:   s.TricksWon[i],
		}
	}

	myHand := []cards.Card{}
	if viewerSeat >= 0 && viewerSeat < len(s.Hands) {
		myHand = cloneCards(s.Hands[viewerSeat])
	}

	var lastTrick *Trick
	if s.LastTrick != nil {
		lt := s.LastTrick.Clone()
		lastTrick = &lt
	}
	var breakdown []TeamHandBreakdown
	if len(s.LastHandBreakdown) > 0 {
		breakdown = make([]TeamHandBreakdown, len(s.LastHandBreakdown))
		copy(breakdown, s.LastHandBreakdown)
	}

	return SeatSnapshot{
		Phase:             s.Phase,
		HandNumber:        s.HandNumber,
		DealerSeat:        s.DealerSeat,
		ViewerSeat:        viewerSeat,
		ActiveSeat:        s.ActiveSeat(),
		Bids:              s.Bids,
		MyHand:            myHand,
		LegalCards:        LegalCards(s, viewerSeat),
		CanBid:            s.Phase == PhaseBidding && s.ActiveSeatIndex == viewerSeat,
		CanBidBlindNil:    s.BlindNilEnabled && s.Phase == PhaseBidding && s.ActiveSeatIndex == viewerSeat && s.TeamScores[TeamOf(viewerSeat)] <= s.TeamScores[1-TeamOf(viewerSeat)]-100,
		BagPenaltyEnabled: s.BagPenaltyEnabled,
		BlindNilEnabled:   s.BlindNilEnabled,
		BlindNilSeats:     s.BlindNilSeats,
		CanNextHand:       s.Phase == PhaseHandSummary,
		CurrentTrick:      s.CurrentTrick.Clone(),
		LastTrick:         lastTrick,
		TrickNumber:       s.TrickNumber,
		SpadesBroken:      s.SpadesBroken,
		TricksWon:         s.TricksWon,
		TeamScores:        s.TeamScores,
		TeamBags:          s.TeamBags,
		LastHandBreakdown: breakdown,
		TargetScore:       s.TargetScore,
		Seats:             seats,
		WinnerTeam:        s.WinnerTeam,
		TurnCount:         s.TurnCount,
	}
}

// Summary returns the final public match summary.
func Summary(s *GameState) RoundSummary {
	snap := SnapshotForSeat(s, -1)
	var nilsMade [4]int
	if s != nil {
		nilsMade = s.NilsMade
	}
	return RoundSummary{
		WinnerTeam:  snap.WinnerTeam,
		TeamScores:  snap.TeamScores,
		TeamBags:    snap.TeamBags,
		NilsMade:    nilsMade,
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
	var breakdown []TeamHandBreakdown
	if len(s.LastHandBreakdown) > 0 {
		breakdown = make([]TeamHandBreakdown, len(s.LastHandBreakdown))
		copy(breakdown, s.LastHandBreakdown)
	}
	return &GameState{
		Seed:              s.Seed,
		Seats:             seats,
		Phase:             s.Phase,
		HandNumber:        s.HandNumber,
		DealerSeat:        s.DealerSeat,
		Bids:              s.Bids,
		Hands:             hands,
		CurrentTrick:      s.CurrentTrick.Clone(),
		LastTrick:         lastTrick,
		TrickNumber:       s.TrickNumber,
		SpadesBroken:      s.SpadesBroken,
		PlayedCards:       cloneCards(s.PlayedCards),
		TricksWon:         s.TricksWon,
		TeamScores:        s.TeamScores,
		TeamBags:          s.TeamBags,
		NilsMade:          s.NilsMade,
		BagPenaltyEnabled: s.BagPenaltyEnabled,
		BlindNilEnabled:   s.BlindNilEnabled,
		BlindNilSeats:     s.BlindNilSeats,
		LastHandBreakdown: breakdown,
		TargetScore:       s.TargetScore,
		ActiveSeatIndex:   s.ActiveSeatIndex,
		WinnerTeam:        s.WinnerTeam,
		TurnCount:         s.TurnCount,
		RNGState:          s.RNGState,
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
	cards.Hearts:   2,
	cards.Spades:   3,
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
