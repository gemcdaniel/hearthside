package rummy500

import (
	"encoding/json"
	"errors"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// Phase identifies the current state of a Rummy 500 match.
type Phase string

// Rummy 500 phases.
const (
	PhaseDraw          Phase = "draw"
	PhaseMeldAndLayoff Phase = "meld_and_layoff"
	PhaseHandSummary   Phase = "hand_summary"
	PhaseFinished      Phase = "finished"
)

// ActionType enumerates Rummy 500 moves.
type ActionType string

// Rummy 500 action types.
const (
	ActionDrawStock   ActionType = "draw_stock"
	ActionDrawDiscard ActionType = "draw_discard"
	ActionMeld        ActionType = "meld"
	ActionLayoff      ActionType = "layoff"
	ActionDiscard     ActionType = "discard"
	ActionNextHand    ActionType = "next_hand"
)

// Action describes a player move.
type Action struct {
	Type         ActionType   `json:"type"`
	DiscardIndex *int         `json:"discardIndex,omitempty"`
	Cards        []cards.Card `json:"cards,omitempty"`
	Card         *cards.Card  `json:"card,omitempty"`
	MeldID       string       `json:"meldId,omitempty"`
}

// Options configures house rules for Rummy 500.
type Options struct {
	TargetScore   int  `json:"targetScore,omitempty"`   // 250 or 500; default 500
	IncludeJokers bool `json:"includeJokers,omitempty"` // default false
	AceValue      int  `json:"aceValue,omitempty"`      // 15 or 10; default 15
	RummyBonus    bool `json:"rummyBonus"`              // double points for melding entire hand in one turn (default true via NewGame)
	rummySet      bool
}

// UnmarshalJSON preserves an explicit rummyBonus: false while defaulting omitted rummyBonus to true.
func (o *Options) UnmarshalJSON(data []byte) error {
	var raw struct {
		TargetScore   int   `json:"targetScore"`
		IncludeJokers bool  `json:"includeJokers"`
		AceValue      int   `json:"aceValue"`
		RummyBonus    *bool `json:"rummyBonus"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	o.TargetScore = raw.TargetScore
	o.IncludeJokers = raw.IncludeJokers
	o.AceValue = raw.AceValue
	o.rummySet = true
	if raw.RummyBonus != nil {
		o.RummyBonus = *raw.RummyBonus
	} else {
		o.RummyBonus = true
	}
	return nil
}

// RoundScoreRow stores one seat's scoring breakdown for a completed hand.
type RoundScoreRow struct {
	Seat         int  `json:"seat"`
	MeldedPoints int  `json:"meldedPoints"`
	Deadwood     int  `json:"deadwood"`
	RummyBonus   bool `json:"rummyBonus,omitempty"`
	RoundDelta   int  `json:"roundDelta"`
	TotalAfter   int  `json:"totalAfter"`
}

// RoundResult stores the summary of the most recently completed hand.
type RoundResult struct {
	HandNumber   int             `json:"handNumber"`
	OutSeat      int             `json:"outSeat"` // -1 if stock exhausted
	StockEmptied bool            `json:"stockEmptied,omitempty"`
	Rows         []RoundScoreRow `json:"rows"`
}

// GameState is the complete authoritative state of a Rummy 500 match.
type GameState struct {
	Seed            uint64         `json:"seed"`
	Options         Options        `json:"options"`
	Seats           []cards.Seat   `json:"seats"`
	Phase           Phase          `json:"phase"`
	HandNumber      int            `json:"handNumber"`
	Dealer          int            `json:"dealer"`
	Turn            int            `json:"turn"`
	Hands           [][]cards.Card `json:"hands"`
	Stock           []cards.Card   `json:"stock"`
	DiscardPile     []cards.Card   `json:"discardPile"`
	TableMelds      []Meld         `json:"tableMelds"`
	MeldedPoints    []int          `json:"meldedPoints"`
	HasMeldedHand   []bool         `json:"hasMeldedHand"`
	MeldedThisTurn  bool           `json:"meldedThisTurn"`
	StartTurnMelded bool           `json:"startTurnMelded"`
	MustMeldCard    *cards.Card    `json:"mustMeldCard,omitempty"`
	Scores          []int          `json:"scores"`
	NextMeldNum     int            `json:"nextMeldNum"`
	LastRound       *RoundResult   `json:"lastRound,omitempty"`
	WinnerSeat      int            `json:"winnerSeat"` // -1 if none or tie
	WinnerSeats     []int          `json:"winnerSeats,omitempty"`
	IsTie           bool           `json:"isTie,omitempty"`
	RummyBonuses    []int          `json:"rummyBonuses"`
	BigMelds        []int          `json:"bigMelds"`
	ActionSeq       int            `json:"actionSeq"`
	LastBanner      string         `json:"lastBanner,omitempty"`
	StockReshuffled bool           `json:"stockReshuffled,omitempty"`
}

func validateState(g *GameState) error {
	if g == nil {
		return errors.New("nil game state")
	}
	n := len(g.Seats)
	if n < 2 || n > 4 {
		return fmt.Errorf("invalid seat count %d", n)
	}
	if g.Options.TargetScore <= 0 {
		return errors.New("invalid targetScore")
	}
	if g.Dealer < 0 || g.Dealer >= n {
		return fmt.Errorf("invalid dealer %d", g.Dealer)
	}
	if g.Turn < 0 || g.Turn >= n {
		return fmt.Errorf("invalid turn %d", g.Turn)
	}
	if len(g.Hands) != n || len(g.HasMeldedHand) != n || len(g.MeldedPoints) != n ||
		len(g.Scores) != n || len(g.RummyBonuses) != n || len(g.BigMelds) != n {
		return errors.New("state seat slice length mismatch")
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

// NewGame initializes a new 2–4 player Rummy 500 match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) < 2 || len(seats) > 4 {
		return nil, fmt.Errorf("rummy500 requires 2 to 4 players, got %d", len(seats))
	}
	if opts.TargetScore == 0 {
		opts.TargetScore = 500
	}
	if opts.TargetScore != 250 && opts.TargetScore != 500 {
		return nil, fmt.Errorf("unsupported rummy500 targetScore %d (want 250 or 500)", opts.TargetScore)
	}
	if opts.AceValue == 0 {
		opts.AceValue = 15
	}
	if opts.AceValue != 10 && opts.AceValue != 15 {
		return nil, fmt.Errorf("unsupported rummy500 aceValue %d (want 10 or 15)", opts.AceValue)
	}
	if !opts.rummySet && !opts.RummyBonus {
		opts.RummyBonus = true
	}

	seatsCopy := make([]cards.Seat, len(seats))
	copy(seatsCopy, seats)

	g := &GameState{
		Seed:         seed,
		Options:      opts,
		Seats:        seatsCopy,
		Dealer:       int(seed % uint64(len(seats))),
		Scores:       make([]int, len(seats)),
		RummyBonuses: make([]int, len(seats)),
		BigMelds:     make([]int, len(seats)),
		WinnerSeat:   -1,
	}
	g.dealHand()
	return g, nil
}

func (g *GameState) dealHand() {
	g.HandNumber++
	n := len(g.Seats)
	dealSeed := g.Seed + uint64(g.HandNumber)*6151
	baseDeck := cards.StandardDeck()
	if g.Options.IncludeJokers {
		baseDeck = cards.StandardDeckWithJokers()
	}
	deck := cards.Shuffle(baseDeck, dealSeed)

	cardsEach := 7
	if n == 2 {
		cardsEach = 13
	}
	hands, stock, _ := cards.Deal(deck, n, cardsEach)
	for i := range hands {
		hands[i] = cards.SortedByRankSuit(hands[i])
	}

	g.Hands = hands
	g.DiscardPile = []cards.Card{stock[0]}
	g.Stock = stock[1:]
	g.TableMelds = nil
	g.MeldedPoints = make([]int, n)
	g.HasMeldedHand = make([]bool, n)
	g.MeldedThisTurn = false
	g.StartTurnMelded = false
	g.MustMeldCard = nil
	g.NextMeldNum = 1
	g.StockReshuffled = false
	g.Phase = PhaseDraw
	g.Turn = (g.Dealer + 1) % n
	g.LastBanner = fmt.Sprintf("Hand %d: %s's turn to draw.", g.HandNumber, g.Seats[g.Turn].DisplayName)
}

func (g *GameState) clone() *GameState {
	cp := *g
	cp.Seats = append([]cards.Seat(nil), g.Seats...)
	cp.Hands = make([][]cards.Card, len(g.Hands))
	for i, h := range g.Hands {
		cp.Hands[i] = cloneCards(h)
	}
	cp.Stock = cloneCards(g.Stock)
	cp.DiscardPile = cloneCards(g.DiscardPile)
	cp.TableMelds = make([]Meld, len(g.TableMelds))
	for i, m := range g.TableMelds {
		cp.TableMelds[i] = m
		cp.TableMelds[i].Cards = cloneCards(m.Cards)
	}
	cp.MeldedPoints = append([]int(nil), g.MeldedPoints...)
	cp.HasMeldedHand = append([]bool(nil), g.HasMeldedHand...)
	if g.MustMeldCard != nil {
		mc := *g.MustMeldCard
		cp.MustMeldCard = &mc
	}
	cp.Scores = append([]int(nil), g.Scores...)
	cp.WinnerSeats = append([]int(nil), g.WinnerSeats...)
	cp.RummyBonuses = append([]int(nil), g.RummyBonuses...)
	cp.BigMelds = append([]int(nil), g.BigMelds...)
	if g.LastRound != nil {
		lr := *g.LastRound
		lr.Rows = append([]RoundScoreRow(nil), g.LastRound.Rows...)
		cp.LastRound = &lr
	}
	return &cp
}

func (g *GameState) finishHand(outSeat int, rummyBonusTriggered bool, stockEmptied bool, events *[]cards.BanterEvent) {
	n := len(g.Seats)
	rows := make([]RoundScoreRow, n)
	for i := 0; i < n; i++ {
		melded := g.MeldedPoints[i]
		isRummy := rummyBonusTriggered && i == outSeat
		if isRummy {
			melded *= 2
			g.RummyBonuses[i]++
		}
		deadwood := SumCardPoints(g.Hands[i], g.Options.AceValue)
		delta := melded - deadwood
		g.Scores[i] += delta
		rows[i] = RoundScoreRow{
			Seat:         i,
			MeldedPoints: melded,
			Deadwood:     deadwood,
			RummyBonus:   isRummy,
			RoundDelta:   delta,
			TotalAfter:   g.Scores[i],
		}
	}
	g.LastRound = &RoundResult{
		HandNumber:   g.HandNumber,
		OutSeat:      outSeat,
		StockEmptied: stockEmptied,
		Rows:         rows,
	}
	g.MustMeldCard = nil
	g.MeldedThisTurn = false

	// Check target score reach and exact tie handling.
	bestScore := -1_000_000
	reached := false
	for _, sc := range g.Scores {
		if sc >= g.Options.TargetScore {
			reached = true
		}
		if sc > bestScore {
			bestScore = sc
		}
	}
	if reached {
		var winners []int
		for i, sc := range g.Scores {
			if sc == bestScore {
				winners = append(winners, i)
			}
		}
		g.WinnerSeats = winners
		if len(winners) == 1 {
			g.WinnerSeat = winners[0]
			g.IsTie = false
			g.LastBanner = fmt.Sprintf("%s wins with %d pts!", g.Seats[winners[0]].DisplayName, bestScore)
		} else {
			g.WinnerSeat = -1
			g.IsTie = true
			g.LastBanner = fmt.Sprintf("Match ends in a Tie at %d pts!", bestScore)
		}
		g.Phase = PhaseFinished
		if rummyBonusTriggered {
			*events = append(*events, cards.EventRummyOut)
		} else {
			*events = append(*events, cards.EventWinRound)
		}
		return
	}

	g.Phase = PhaseHandSummary
	if rummyBonusTriggered {
		*events = append(*events, cards.EventRummyOut)
		g.LastBanner = fmt.Sprintf("RUMMY! %s melded out in one turn (2× bonus)!", g.Seats[outSeat].DisplayName)
	} else if stockEmptied {
		g.LastBanner = fmt.Sprintf("Hand %d ended — stock exhausted.", g.HandNumber)
	} else {
		g.LastBanner = fmt.Sprintf("%s went out! Hand %d complete.", g.Seats[outSeat].DisplayName, g.HandNumber)
	}
}

// ApplyAction validates and applies a Rummy 500 action for seatIndex.
func ApplyAction(state *GameState, seatIndex int, act Action) (*GameState, []cards.BanterEvent, error) {
	if err := validateState(state); err != nil {
		return nil, nil, err
	}
	if seatIndex < 0 || seatIndex >= len(state.Seats) {
		return nil, nil, fmt.Errorf("invalid seat index %d", seatIndex)
	}
	g := state.clone()
	g.ActionSeq++
	events := make([]cards.BanterEvent, 0, 2)

	switch g.Phase {
	case PhaseDraw:
		if seatIndex != g.Turn {
			return nil, nil, errors.New("not your turn to draw")
		}
		g.StartTurnMelded = g.HasMeldedHand[seatIndex]
		g.MeldedThisTurn = false
		g.MustMeldCard = nil

		switch act.Type {
		case ActionDrawStock:
			if len(g.Stock) == 0 {
				if !g.StockReshuffled && len(g.DiscardPile) > 1 {
					top := g.DiscardPile[len(g.DiscardPile)-1]
					rest := cloneCards(g.DiscardPile[:len(g.DiscardPile)-1])
					g.Stock = cards.Shuffle(rest, g.Seed+uint64(g.ActionSeq)*17)
					g.DiscardPile = []cards.Card{top}
					g.StockReshuffled = true
				} else {
					// Cannot draw or reshuffle → end hand cleanly.
					g.finishHand(-1, false, true, &events)
					return g, events, nil
				}
			}
			drawn := g.Stock[0]
			g.Stock = g.Stock[1:]
			g.Hands[seatIndex] = cards.SortedByRankSuit(append(g.Hands[seatIndex], drawn))
			g.Phase = PhaseMeldAndLayoff
			g.LastBanner = fmt.Sprintf("%s drew from the stock.", g.Seats[seatIndex].DisplayName)
			return g, events, nil

		case ActionDrawDiscard:
			if act.DiscardIndex == nil {
				return nil, nil, errors.New("discardIndex required for draw_discard")
			}
			idx := *act.DiscardIndex
			if idx < 0 || idx >= len(g.DiscardPile) {
				return nil, nil, fmt.Errorf("discardIndex %d out of range", idx)
			}
			picked := g.DiscardPile[idx]
			taken := cloneCards(g.DiscardPile[idx:])
			isBuried := idx < len(g.DiscardPile)-1

			candidateHand := append(cloneCards(g.Hands[seatIndex]), taken...)
			if !canCardBeMeldedOrLaidOff(picked, candidateHand, g.TableMelds) {
				return nil, nil, fmt.Errorf("%s must be meldable or playable onto a table meld immediately", picked.String())
			}

			g.DiscardPile = cloneCards(g.DiscardPile[:idx])
			g.Hands[seatIndex] = cards.SortedByRankSuit(candidateHand)
			must := picked
			g.MustMeldCard = &must
			g.Phase = PhaseMeldAndLayoff
			if isBuried {
				events = append(events, cards.EventBuriedPickup)
				g.LastBanner = fmt.Sprintf("%s picked up %d cards starting at %s!", g.Seats[seatIndex].DisplayName, len(taken), picked.String())
			} else {
				g.LastBanner = fmt.Sprintf("%s picked up %s.", g.Seats[seatIndex].DisplayName, picked.String())
			}
			return g, events, nil

		default:
			return nil, nil, fmt.Errorf("expected draw_stock or draw_discard, got %s", act.Type)
		}

	case PhaseMeldAndLayoff:
		if seatIndex != g.Turn {
			return nil, nil, errors.New("not your turn")
		}
		switch act.Type {
		case ActionMeld:
			if !cards.ContainsAll(g.Hands[seatIndex], act.Cards) {
				return nil, nil, errors.New("meld cards not in hand")
			}
			kind, ordered, ok := ValidateMeld(act.Cards)
			if !ok {
				return nil, nil, errors.New("cards do not form a valid set (3–4) or run (3+)")
			}
			for _, c := range act.Cards {
				g.Hands[seatIndex], _ = cards.RemoveCard(g.Hands[seatIndex], c)
				if g.MustMeldCard != nil && c == *g.MustMeldCard {
					g.MustMeldCard = nil
				}
			}
			meldID := fmt.Sprintf("m%d", g.NextMeldNum)
			g.NextMeldNum++
			g.TableMelds = append(g.TableMelds, Meld{
				ID:        meldID,
				OwnerSeat: seatIndex,
				Kind:      kind,
				Cards:     ordered,
			})
			if g.MustMeldCard != nil && !canCardBeMeldedOrLaidOff(*g.MustMeldCard, g.Hands[seatIndex], g.TableMelds) {
				return nil, nil, fmt.Errorf("must meld or lay off %s before playing those cards", g.MustMeldCard.String())
			}
			pts := SumCardPoints(ordered, g.Options.AceValue)
			g.MeldedPoints[seatIndex] += pts
			g.HasMeldedHand[seatIndex] = true
			g.MeldedThisTurn = true
			if pts >= 30 {
				g.BigMelds[seatIndex]++
				events = append(events, cards.EventBigMeld)
			}
			g.LastBanner = fmt.Sprintf("%s melded %s (+%d pts).", g.Seats[seatIndex].DisplayName, meldLabel(g.TableMelds[len(g.TableMelds)-1]), pts)

			if len(g.Hands[seatIndex]) == 0 {
				isRummy := g.Options.RummyBonus && !g.StartTurnMelded && g.MeldedThisTurn
				g.finishHand(seatIndex, isRummy, false, &events)
			}
			return g, events, nil

		case ActionLayoff:
			if act.Card == nil || act.MeldID == "" {
				return nil, nil, errors.New("card and meldId required for layoff")
			}
			c := *act.Card
			if !cards.HasCard(g.Hands[seatIndex], c) {
				return nil, nil, errors.New("layoff card not in hand")
			}
			meldIdx := -1
			for i, m := range g.TableMelds {
				if m.ID == act.MeldID {
					meldIdx = i
					break
				}
			}
			if meldIdx < 0 {
				return nil, nil, fmt.Errorf("meld %q not found", act.MeldID)
			}
			updated, ok := CanLayoff(g.TableMelds[meldIdx], c)
			if !ok {
				return nil, nil, fmt.Errorf("%s cannot be laid off onto that meld", c.String())
			}
			g.TableMelds[meldIdx].Cards = updated
			g.Hands[seatIndex], _ = cards.RemoveCard(g.Hands[seatIndex], c)
			if g.MustMeldCard != nil && c == *g.MustMeldCard {
				g.MustMeldCard = nil
			}
			if g.MustMeldCard != nil && !canCardBeMeldedOrLaidOff(*g.MustMeldCard, g.Hands[seatIndex], g.TableMelds) {
				return nil, nil, fmt.Errorf("must meld or lay off %s before playing those cards", g.MustMeldCard.String())
			}
			pts := CardPoints(c, g.Options.AceValue)
			g.MeldedPoints[seatIndex] += pts
			g.HasMeldedHand[seatIndex] = true
			g.MeldedThisTurn = true
			g.LastBanner = fmt.Sprintf("%s laid off %s (+%d pts).", g.Seats[seatIndex].DisplayName, c.String(), pts)

			if len(g.Hands[seatIndex]) == 0 {
				isRummy := g.Options.RummyBonus && !g.StartTurnMelded && g.MeldedThisTurn
				g.finishHand(seatIndex, isRummy, false, &events)
			}
			return g, events, nil

		case ActionDiscard:
			if g.MustMeldCard != nil {
				return nil, nil, fmt.Errorf("you must meld or lay off %s before discarding", g.MustMeldCard.String())
			}
			if act.Card == nil {
				return nil, nil, errors.New("card required for discard")
			}
			c := *act.Card
			if !cards.HasCard(g.Hands[seatIndex], c) {
				return nil, nil, errors.New("discard card not in hand")
			}
			g.Hands[seatIndex], _ = cards.RemoveCard(g.Hands[seatIndex], c)
			g.DiscardPile = append(g.DiscardPile, c)
			if len(g.Hands[seatIndex]) == 0 {
				isRummy := g.Options.RummyBonus && !g.StartTurnMelded && g.MeldedThisTurn
				g.finishHand(seatIndex, isRummy, false, &events)
				return g, events, nil
			}
			g.MeldedThisTurn = false
			g.Turn = (g.Turn + 1) % len(g.Seats)
			g.Phase = PhaseDraw
			g.LastBanner = fmt.Sprintf("%s discarded %s. %s's turn.", g.Seats[seatIndex].DisplayName, c.String(), g.Seats[g.Turn].DisplayName)
			return g, events, nil

		default:
			return nil, nil, fmt.Errorf("expected meld, layoff, or discard, got %s", act.Type)
		}

	case PhaseHandSummary:
		if act.Type != ActionNextHand {
			return nil, nil, fmt.Errorf("expected next_hand, got %s", act.Type)
		}
		if seatIndex != g.Turn && g.Seats[g.Turn].Kind != cards.SeatCPU {
			return nil, nil, errors.New("not your turn")
		}
		g.Dealer = (g.Dealer + 1) % len(g.Seats)
		g.dealHand()
		return g, events, nil

	default:
		return nil, nil, fmt.Errorf("cannot act in phase %s", g.Phase)
	}
}

// SeatSnapshot is the hidden-hand-safe snapshot for ViewerSeat.
type SeatSnapshot struct {
	Phase          Phase        `json:"phase"`
	Options        Options      `json:"options"`
	HandNumber     int          `json:"handNumber"`
	Dealer         int          `json:"dealer"`
	Turn           int          `json:"turn"`
	ViewerSeat     int          `json:"viewerSeat"`
	MyHand         []cards.Card `json:"myHand"`
	OpponentCounts []int        `json:"opponentCounts"`
	StockCount     int          `json:"stockCount"`
	DiscardPile    []cards.Card `json:"discardPile"`
	TableMelds     []Meld       `json:"tableMelds"`
	MeldedPoints   []int        `json:"meldedPoints"`
	Scores         []int        `json:"scores"`
	MustMeldCard   *cards.Card  `json:"mustMeldCard,omitempty"`
	LastRound      *RoundResult `json:"lastRound,omitempty"`
	WinnerSeat     int          `json:"winnerSeat"`
	WinnerSeats    []int        `json:"winnerSeats,omitempty"`
	IsTie          bool         `json:"isTie,omitempty"`
	LastBanner     string       `json:"lastBanner,omitempty"`
	Seats          []cards.Seat `json:"seats"`
}

// SnapshotForSeat returns the private-hand-isolated view for viewerSeat.
func SnapshotForSeat(g *GameState, viewerSeat int) SeatSnapshot {
	if err := validateState(g); err != nil {
		return SeatSnapshot{ViewerSeat: viewerSeat, WinnerSeat: -1}
	}
	oppCounts := make([]int, len(g.Seats))
	for i := range g.Seats {
		oppCounts[i] = len(g.Hands[i])
	}
	var myHand []cards.Card
	if viewerSeat >= 0 && viewerSeat < len(g.Seats) {
		myHand = cloneCards(g.Hands[viewerSeat])
	}
	var must *cards.Card
	if g.MustMeldCard != nil && viewerSeat == g.Turn {
		tmp := *g.MustMeldCard
		must = &tmp
	}
	melds := make([]Meld, len(g.TableMelds))
	copy(melds, g.TableMelds)
	return SeatSnapshot{
		Phase:          g.Phase,
		Options:        g.Options,
		HandNumber:     g.HandNumber,
		Dealer:         g.Dealer,
		Turn:           g.Turn,
		ViewerSeat:     viewerSeat,
		MyHand:         myHand,
		OpponentCounts: oppCounts,
		StockCount:     len(g.Stock),
		DiscardPile:    cloneCards(g.DiscardPile),
		TableMelds:     melds,
		MeldedPoints:   append([]int(nil), g.MeldedPoints...),
		Scores:         append([]int(nil), g.Scores...),
		MustMeldCard:   must,
		LastRound:      g.LastRound,
		WinnerSeat:     g.WinnerSeat,
		WinnerSeats:    append([]int(nil), g.WinnerSeats...),
		IsTie:          g.IsTie,
		LastBanner:     g.LastBanner,
		Seats:          append([]cards.Seat(nil), g.Seats...),
	}
}

// MatchSummary is emitted once a Rummy 500 match finishes.
type MatchSummary struct {
	WinnerSeat   int   `json:"winnerSeat"`
	WinnerSeats  []int `json:"winnerSeats"`
	IsTie        bool  `json:"isTie"`
	Scores       []int `json:"scores"`
	TargetScore  int   `json:"targetScore"`
	HandsPlayed  int   `json:"handsPlayed"`
	RummyBonuses []int `json:"rummyBonuses"`
	BigMelds     []int `json:"bigMelds"`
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
		Scores:       append([]int(nil), g.Scores...),
		TargetScore:  g.Options.TargetScore,
		HandsPlayed:  g.HandNumber,
		RummyBonuses: append([]int(nil), g.RummyBonuses...),
		BigMelds:     append([]int(nil), g.BigMelds...),
	}
}
