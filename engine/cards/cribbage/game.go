package cribbage

import (
	"errors"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// Phase identifies the current state of a Cribbage match.
type Phase string

// Cribbage phases.
const (
	PhaseCribDiscard Phase = "crib_discard"
	PhaseCutStarter  Phase = "cut_starter"
	PhasePegging     Phase = "pegging"
	PhaseShowNonDeal Phase = "show_non_dealer"
	PhaseShowDealer  Phase = "show_dealer"
	PhaseShowCrib    Phase = "show_crib"
	PhaseHandSummary Phase = "hand_summary"
	PhaseFinished    Phase = "finished"
)

// ActionType enumerates player moves in Cribbage.
type ActionType string

// Cribbage action types.
const (
	ActionDiscardCrib ActionType = "discard_crib"
	ActionCutStarter  ActionType = "cut_starter"
	ActionPlayCard    ActionType = "play_card"
	ActionGo          ActionType = "go"
	ActionAckShow     ActionType = "ack_show"
	ActionClaimScore  ActionType = "claim_score"
	ActionNextHand    ActionType = "next_hand"
)

// Action describes a validated player action.
type Action struct {
	Type        ActionType   `json:"type"`
	Cards       []cards.Card `json:"cards,omitempty"`
	Card        *cards.Card  `json:"card,omitempty"`
	ClaimPoints *int         `json:"claimPoints,omitempty"`
}

// Options configures house rules for a Cribbage match.
type Options struct {
	TargetScore int  `json:"targetScore,omitempty"` // 61 (short) or 121 (standard); default 121
	Muggins     bool `json:"muggins,omitempty"`     // Optional manual scoring; default false (auto-score)
}

// PeggingEntry records one card played during the pegging phase.
type PeggingEntry struct {
	Seat   int         `json:"seat"`
	Card   cards.Card  `json:"card"`
	Count  int         `json:"count"`
	Items  []ScoreItem `json:"items,omitempty"`
	Points int         `json:"points,omitempty"`
}

// ShowReveal stores the currently revealed Show hand/crib breakdown.
type ShowReveal struct {
	OwnerSeat     int          `json:"ownerSeat"`
	OwnerLane     int          `json:"ownerLane"`
	IsCrib        bool         `json:"isCrib"`
	Hand          []cards.Card `json:"hand"`
	Starter       cards.Card   `json:"starter"`
	Score         HandScore    `json:"score"`
	ClaimedPoints *int         `json:"claimedPoints,omitempty"`
	MugginsPoints int          `json:"mugginsPoints,omitempty"`
	Label         string       `json:"label"`
}

// GameState is the complete authoritative state of a Cribbage match.
type GameState struct {
	Seed            uint64         `json:"seed"`
	Options         Options        `json:"options"`
	Seats           []cards.Seat   `json:"seats"`
	LaneCount       int            `json:"laneCount"` // 2 for 2p & 4p(2v2), 3 for 3p
	Phase           Phase          `json:"phase"`
	HandNumber      int            `json:"handNumber"`
	Dealer          int            `json:"dealer"`
	Turn            int            `json:"turn"`
	Scores          []int          `json:"scores"`
	PrevScores      []int          `json:"prevScores"`
	Hands           [][]cards.Card `json:"hands"`
	PegHands        [][]cards.Card `json:"pegHands"`
	Crib            []cards.Card   `json:"crib"`
	DiscardDone     []bool         `json:"discardDone"`
	Stock           []cards.Card   `json:"stock"`
	Starter         *cards.Card    `json:"starter,omitempty"`
	HisHeelsAwarded bool           `json:"hisHeelsAwarded,omitempty"`
	PegCount        int            `json:"pegCount"`
	PegSeq          []cards.Card   `json:"pegSeq"`
	PegHistory      []PeggingEntry `json:"pegHistory"`
	Passed          []bool         `json:"passed"`
	LastPegSeat     int            `json:"lastPegSeat"`
	ShowOrder       []int          `json:"showOrder"`
	ShowCursor      int            `json:"showCursor"`
	CurrentShow     *ShowReveal    `json:"currentShow,omitempty"`
	HandShows       []ShowReveal   `json:"handShows"`
	WinnerLane      int            `json:"winnerLane"` // -1 until finished
	WinnerSeats     []int          `json:"winnerSeats,omitempty"`
	Skunk           bool           `json:"skunk,omitempty"`
	DoubleSkunk     bool           `json:"doubleSkunk,omitempty"`
	SkunkLanes      []int          `json:"skunkLanes,omitempty"`
	DoubleSkunkLane []int          `json:"doubleSkunkLanes,omitempty"`
	ActionSeq       int            `json:"actionSeq"`
	LastBanner      string         `json:"lastBanner,omitempty"`
	LastScoreDelta  int            `json:"lastScoreDelta,omitempty"`
	LastScoreLane   int            `json:"lastScoreLane"`
}

func validateState(g *GameState) error {
	if g == nil {
		return errors.New("nil game state")
	}
	n := len(g.Seats)
	if n < 2 || n > 4 {
		return fmt.Errorf("invalid seat count %d", n)
	}
	if g.LaneCount <= 0 {
		return fmt.Errorf("invalid lane count %d", g.LaneCount)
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
	if len(g.Hands) != n || len(g.PegHands) != n || len(g.DiscardDone) != n || len(g.Passed) != n {
		return errors.New("state seat slice length mismatch")
	}
	if len(g.Scores) != g.LaneCount || len(g.PrevScores) != g.LaneCount {
		return errors.New("state lane slice length mismatch")
	}
	if len(g.ShowOrder) > 0 {
		if len(g.ShowOrder) != n {
			return errors.New("invalid showOrder length")
		}
		for _, s := range g.ShowOrder {
			if s < 0 || s >= n {
				return fmt.Errorf("invalid showOrder seat %d", s)
			}
		}
	}
	return nil
}

// ActiveSeat implements cardrooms.GameState.
func (g *GameState) ActiveSeat() int {
	return g.Turn
}

// CanSeatAct implements cardrooms.MultiSeatGameState (concurrent crib discard).
func (g *GameState) CanSeatAct(seatIndex int) bool {
	if seatIndex < 0 || seatIndex >= len(g.Seats) {
		return false
	}
	if g.Phase == PhaseCribDiscard {
		return !g.DiscardDone[seatIndex]
	}
	return g.Turn == seatIndex && g.Phase != PhaseFinished
}

// SyncSeat implements cardrooms.SeatSyncGameState.
func (g *GameState) SyncSeat(seatIndex int, seat cards.Seat) {
	if seatIndex >= 0 && seatIndex < len(g.Seats) {
		g.Seats[seatIndex] = seat
	}
}

// LaneForSeat returns the pegboard lane index for seatIndex.
func (g *GameState) LaneForSeat(seatIndex int) int {
	if len(g.Seats) == 4 {
		return seatIndex % 2
	}
	return seatIndex
}

// DiscardCount returns how many cards each player discards to the crib.
func (g *GameState) DiscardCount() int {
	if len(g.Seats) == 2 {
		return 2
	}
	return 1
}

// SkunkThreshold returns the skunk score boundary (< 91 for 121pt, < 46 for 61pt).
func (g *GameState) SkunkThreshold() int {
	if g.Options.TargetScore == 61 {
		return 46
	}
	return 91
}

// DoubleSkunkThreshold returns the double-skunk boundary (< 61 for 121pt, < 31 for 61pt).
func (g *GameState) DoubleSkunkThreshold() int {
	if g.Options.TargetScore == 61 {
		return 31
	}
	return 61
}

// NewGame initializes a new 2-, 3-, or 4-player (2v2) Cribbage match.
func NewGame(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) < 2 || len(seats) > 4 {
		return nil, fmt.Errorf("cribbage requires 2 to 4 players, got %d", len(seats))
	}
	target := opts.TargetScore
	if target == 0 {
		target = 121
	}
	if target != 61 && target != 121 {
		return nil, fmt.Errorf("unsupported cribbage targetScore %d (want 61 or 121)", target)
	}
	opts.TargetScore = target

	laneCount := len(seats)
	if len(seats) == 4 {
		laneCount = 2
	}
	seatsCopy := make([]cards.Seat, len(seats))
	copy(seatsCopy, seats)

	g := &GameState{
		Seed:          seed,
		Options:       opts,
		Seats:         seatsCopy,
		LaneCount:     laneCount,
		HandNumber:    0,
		Dealer:        int(seed % uint64(len(seats))),
		Scores:        make([]int, laneCount),
		PrevScores:    make([]int, laneCount),
		WinnerLane:    -1,
		LastPegSeat:   -1,
		LastScoreLane: -1,
	}
	g.dealHand()
	return g, nil
}

func (g *GameState) dealHand() {
	g.HandNumber++
	n := len(g.Seats)
	dealSeed := g.Seed + uint64(g.HandNumber)*7919
	deck := cards.Shuffle(cards.StandardDeck(), dealSeed)

	cardsPerPlayer := 5
	if n == 2 {
		cardsPerPlayer = 6
	}
	hands, stock, _ := cards.Deal(deck, n, cardsPerPlayer)
	for i := range hands {
		hands[i] = cards.SortedByRankSuit(hands[i])
	}

	g.Hands = hands
	g.PegHands = make([][]cards.Card, n)
	g.Crib = make([]cards.Card, 0, 4)
	if n == 3 {
		// In 3-player Cribbage, 1 extra card is dealt straight to the crib.
		g.Crib = append(g.Crib, stock[0])
		stock = stock[1:]
	}
	g.Stock = stock
	g.DiscardDone = make([]bool, n)
	g.Starter = nil
	g.HisHeelsAwarded = false
	g.PegCount = 0
	g.PegSeq = nil
	g.PegHistory = nil
	g.Passed = make([]bool, n)
	g.LastPegSeat = -1
	g.CurrentShow = nil
	g.HandShows = nil
	g.ShowOrder = make([]int, 0, n)
	for i := 1; i <= n; i++ {
		g.ShowOrder = append(g.ShowOrder, (g.Dealer+i)%n)
	}
	g.ShowCursor = 0
	g.Phase = PhaseCribDiscard
	g.Turn = (g.Dealer + 1) % n
	g.LastBanner = fmt.Sprintf("Hand %d: discard %d to %s's crib.", g.HandNumber, g.DiscardCount(), g.Seats[g.Dealer].DisplayName)
}

func (g *GameState) clone() *GameState {
	cp := *g
	cp.Seats = append([]cards.Seat(nil), g.Seats...)
	cp.Scores = append([]int(nil), g.Scores...)
	cp.PrevScores = append([]int(nil), g.PrevScores...)
	cp.Hands = make([][]cards.Card, len(g.Hands))
	for i, h := range g.Hands {
		cp.Hands[i] = cloneCards(h)
	}
	cp.PegHands = make([][]cards.Card, len(g.PegHands))
	for i, h := range g.PegHands {
		cp.PegHands[i] = cloneCards(h)
	}
	cp.Crib = cloneCards(g.Crib)
	cp.DiscardDone = append([]bool(nil), g.DiscardDone...)
	cp.Stock = cloneCards(g.Stock)
	if g.Starter != nil {
		s := *g.Starter
		cp.Starter = &s
	}
	cp.PegSeq = cloneCards(g.PegSeq)
	cp.PegHistory = make([]PeggingEntry, len(g.PegHistory))
	for i, e := range g.PegHistory {
		cp.PegHistory[i] = e
		cp.PegHistory[i].Items = append([]ScoreItem(nil), e.Items...)
	}
	cp.Passed = append([]bool(nil), g.Passed...)
	cp.ShowOrder = append([]int(nil), g.ShowOrder...)
	if g.CurrentShow != nil {
		cs := *g.CurrentShow
		cs.Hand = cloneCards(cs.Hand)
		cs.Score.Breakdown = append([]ScoreItem(nil), cs.Score.Breakdown...)
		cp.CurrentShow = &cs
	}
	cp.HandShows = make([]ShowReveal, len(g.HandShows))
	for i, hs := range g.HandShows {
		cp.HandShows[i] = hs
		cp.HandShows[i].Hand = cloneCards(hs.Hand)
		cp.HandShows[i].Score.Breakdown = append([]ScoreItem(nil), hs.Score.Breakdown...)
	}
	cp.WinnerSeats = append([]int(nil), g.WinnerSeats...)
	cp.SkunkLanes = append([]int(nil), g.SkunkLanes...)
	cp.DoubleSkunkLane = append([]int(nil), g.DoubleSkunkLane...)
	return &cp
}

func (g *GameState) addPoints(lane, pts int, events *[]cards.BanterEvent) bool {
	if pts <= 0 {
		return false
	}
	g.PrevScores[lane] = g.Scores[lane]
	g.Scores[lane] += pts
	if g.Scores[lane] > g.Options.TargetScore {
		g.Scores[lane] = g.Options.TargetScore
	}
	g.LastScoreDelta = pts
	g.LastScoreLane = lane
	if g.Scores[lane] >= g.Options.TargetScore {
		g.finishGame(lane, events)
		return true
	}
	return false
}

func (g *GameState) finishGame(winLane int, events *[]cards.BanterEvent) {
	g.Phase = PhaseFinished
	g.WinnerLane = winLane
	g.WinnerSeats = nil
	for i := range g.Seats {
		if g.LaneForSeat(i) == winLane {
			g.WinnerSeats = append(g.WinnerSeats, i)
		}
	}
	skunkT := g.SkunkThreshold()
	dblT := g.DoubleSkunkThreshold()
	g.SkunkLanes = nil
	g.DoubleSkunkLane = nil
	for lane := 0; lane < g.LaneCount; lane++ {
		if lane == winLane {
			continue
		}
		if g.Scores[lane] < dblT {
			g.DoubleSkunk = true
			g.Skunk = true
			g.DoubleSkunkLane = append(g.DoubleSkunkLane, lane)
			g.SkunkLanes = append(g.SkunkLanes, lane)
		} else if g.Scores[lane] < skunkT {
			g.Skunk = true
			g.SkunkLanes = append(g.SkunkLanes, lane)
		}
	}
	if g.Skunk {
		*events = append(*events, cards.EventCribSkunk)
		if g.DoubleSkunk {
			g.LastBanner = "Game Over! Double Skunk!"
		} else {
			g.LastBanner = "Game Over! Skunk victory!"
		}
	} else {
		*events = append(*events, cards.EventWinRound)
		g.LastBanner = fmt.Sprintf("Game Over! Lane %d wins with %d pts!", winLane+1, g.Scores[winLane])
	}
}

func (g *GameState) allPegHandsEmpty() bool {
	for _, h := range g.PegHands {
		if len(h) > 0 {
			return false
		}
	}
	return true
}

func (g *GameState) seatHasPlayableCard(seat int) bool {
	for _, c := range g.PegHands[seat] {
		if g.PegCount+PipValue(c) <= 31 {
			return true
		}
	}
	return false
}

func (g *GameState) advancePeggingTurn(events *[]cards.BanterEvent) {
	if g.Phase == PhaseFinished {
		return
	}
	if g.allPegHandsEmpty() {
		// Award +1 for last card if not already 31.
		if g.PegCount > 0 && g.PegCount < 31 && g.LastPegSeat >= 0 {
			lane := g.LaneForSeat(g.LastPegSeat)
			g.LastBanner = fmt.Sprintf("%s scores Last Card (+1).", g.Seats[g.LastPegSeat].DisplayName)
			if g.addPoints(lane, 1, events) {
				return
			}
		}
		g.enterShowPhase(events)
		return
	}

	n := len(g.Seats)
	for step := 1; step <= n; step++ {
		next := (g.Turn + step) % n
		if len(g.PegHands[next]) == 0 || g.Passed[next] {
			continue
		}
		if next == g.LastPegSeat && !g.seatHasPlayableCard(next) {
			break
		}
		g.Turn = next
		return
	}

	// Everyone passed or empty → award +1 Go / Last Card to LastPegSeat and reset count to 0.
	if g.PegCount > 0 && g.PegCount < 31 && g.LastPegSeat >= 0 {
		lane := g.LaneForSeat(g.LastPegSeat)
		g.LastBanner = fmt.Sprintf("Go! %s scores +1.", g.Seats[g.LastPegSeat].DisplayName)
		if g.addPoints(lane, 1, events) {
			return
		}
	}
	g.PegCount = 0
	g.PegSeq = nil
	g.Passed = make([]bool, n)
	startFrom := g.LastPegSeat
	if startFrom < 0 {
		startFrom = g.Dealer
	}
	for step := 1; step <= n; step++ {
		next := (startFrom + step) % n
		if len(g.PegHands[next]) > 0 {
			g.Turn = next
			return
		}
	}
	g.enterShowPhase(events)
}

func (g *GameState) enterShowPhase(events *[]cards.BanterEvent) {
	if g.Phase == PhaseFinished {
		return
	}
	g.ShowCursor = 0
	g.prepareCurrentShow(events)
}

func (g *GameState) prepareCurrentShow(events *[]cards.BanterEvent) {
	if g.Starter == nil {
		return
	}
	n := len(g.Seats)
	if g.ShowCursor < n {
		seat := g.ShowOrder[g.ShowCursor]
		score := ScoreHand(g.Hands[seat], *g.Starter, false)
		isDealer := seat == g.Dealer
		label := fmt.Sprintf("%s's Hand", g.Seats[seat].DisplayName)
		if isDealer {
			g.Phase = PhaseShowDealer
		} else {
			g.Phase = PhaseShowNonDeal
		}
		g.Turn = seat
		g.CurrentShow = &ShowReveal{
			OwnerSeat: seat,
			OwnerLane: g.LaneForSeat(seat),
			IsCrib:    false,
			Hand:      cloneCards(g.Hands[seat]),
			Starter:   *g.Starter,
			Score:     score,
			Label:     label,
		}
		if g.Options.Muggins {
			g.LastBanner = fmt.Sprintf("%s counts their hand.", g.Seats[seat].DisplayName)
		} else if score.Total == 0 {
			*events = append(*events, cards.EventZeroHand)
			g.LastBanner = fmt.Sprintf("%s shows a 19-point (0) hand!", g.Seats[seat].DisplayName)
		} else {
			g.LastBanner = fmt.Sprintf("%s shows %d pts.", g.Seats[seat].DisplayName, score.Total)
		}
		if !g.Options.Muggins {
			g.HandShows = append(g.HandShows, *g.CurrentShow)
			if g.addPoints(g.LaneForSeat(seat), score.Total, events) {
				return
			}
		}
		return
	}
	if g.ShowCursor == n {
		score := ScoreHand(g.Crib, *g.Starter, true)
		g.Phase = PhaseShowCrib
		g.Turn = g.Dealer
		g.CurrentShow = &ShowReveal{
			OwnerSeat: g.Dealer,
			OwnerLane: g.LaneForSeat(g.Dealer),
			IsCrib:    true,
			Hand:      cloneCards(g.Crib),
			Starter:   *g.Starter,
			Score:     score,
			Label:     fmt.Sprintf("%s's Crib", g.Seats[g.Dealer].DisplayName),
		}
		if g.Options.Muggins {
			g.LastBanner = fmt.Sprintf("%s counts the crib.", g.Seats[g.Dealer].DisplayName)
		} else if score.Total == 0 {
			*events = append(*events, cards.EventZeroHand)
			g.LastBanner = fmt.Sprintf("%s's crib scores 0!", g.Seats[g.Dealer].DisplayName)
		} else {
			g.LastBanner = fmt.Sprintf("%s's crib scores %d pts.", g.Seats[g.Dealer].DisplayName, score.Total)
		}
		if !g.Options.Muggins {
			g.HandShows = append(g.HandShows, *g.CurrentShow)
			if g.addPoints(g.LaneForSeat(g.Dealer), score.Total, events) {
				return
			}
		}
		return
	}
	g.Phase = PhaseHandSummary
	g.CurrentShow = nil
	g.Turn = g.Dealer
	g.LastBanner = fmt.Sprintf("End of Hand %d.", g.HandNumber)
}

// ApplyAction validates and applies a player action to state, returning the new state and banter events.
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
	case PhaseCribDiscard:
		if act.Type != ActionDiscardCrib {
			return nil, nil, fmt.Errorf("expected discard_crib during crib_discard, got %s", act.Type)
		}
		if g.DiscardDone[seatIndex] {
			return nil, nil, errors.New("already discarded to crib")
		}
		need := g.DiscardCount()
		if len(act.Cards) != need {
			return nil, nil, fmt.Errorf("must discard exactly %d card(s) to crib", need)
		}
		if !cards.ContainsAll(g.Hands[seatIndex], act.Cards) {
			return nil, nil, errors.New("discarded card not in hand")
		}
		for _, c := range act.Cards {
			g.Hands[seatIndex], _ = cards.RemoveCard(g.Hands[seatIndex], c)
			g.Crib = append(g.Crib, c)
		}
		g.PegHands[seatIndex] = cloneCards(g.Hands[seatIndex])
		g.DiscardDone[seatIndex] = true

		allDone := true
		for _, d := range g.DiscardDone {
			if !d {
				allDone = false
				break
			}
		}
		if allDone {
			g.Phase = PhaseCutStarter
			g.Turn = (g.Dealer + 1) % len(g.Seats)
			g.LastBanner = fmt.Sprintf("%s cuts the starter card.", g.Seats[g.Turn].DisplayName)
		} else {
			for i := 1; i <= len(g.Seats); i++ {
				cand := (seatIndex + i) % len(g.Seats)
				if !g.DiscardDone[cand] {
					g.Turn = cand
					break
				}
			}
		}
		return g, events, nil

	case PhaseCutStarter:
		if act.Type != ActionCutStarter {
			return nil, nil, fmt.Errorf("expected cut_starter, got %s", act.Type)
		}
		if seatIndex != g.Turn {
			return nil, nil, errors.New("not your turn to cut starter")
		}
		if len(g.Stock) == 0 {
			return nil, nil, errors.New("stock empty")
		}
		rng := cards.NewRNG(g.Seed + uint64(g.HandNumber)*31 + uint64(g.ActionSeq))
		cutIdx := int(rng.Uint64() % uint64(len(g.Stock)))
		starter := g.Stock[cutIdx]
		g.Starter = &starter
		g.Stock = append(g.Stock[:cutIdx], g.Stock[cutIdx+1:]...)

		if starter.Rank == cards.Jack {
			g.HisHeelsAwarded = true
			events = append(events, cards.EventHisHeels)
			g.LastBanner = fmt.Sprintf("His Heels! Jack cut — %s scores +2!", g.Seats[g.Dealer].DisplayName)
			if g.addPoints(g.LaneForSeat(g.Dealer), 2, &events) {
				return g, events, nil
			}
		} else {
			g.LastBanner = fmt.Sprintf("Starter cut: %s.", starter.String())
		}
		g.Phase = PhasePegging
		g.Turn = (g.Dealer + 1) % len(g.Seats)
		g.PegCount = 0
		g.PegSeq = nil
		g.Passed = make([]bool, len(g.Seats))
		return g, events, nil

	case PhasePegging:
		if seatIndex != g.Turn {
			return nil, nil, errors.New("not your turn to peg")
		}
		if act.Type == ActionGo {
			if g.seatHasPlayableCard(seatIndex) {
				return nil, nil, errors.New("cannot say Go while holding a playable card")
			}
			g.Passed[seatIndex] = true
			g.LastBanner = fmt.Sprintf("%s says Go.", g.Seats[seatIndex].DisplayName)
			g.advancePeggingTurn(&events)
			return g, events, nil
		}
		if act.Type != ActionPlayCard || act.Card == nil {
			return nil, nil, errors.New("expected play_card with card")
		}
		c := *act.Card
		if !cards.HasCard(g.PegHands[seatIndex], c) {
			return nil, nil, errors.New("card not available in pegging hand")
		}
		newCount := g.PegCount + PipValue(c)
		if newCount > 31 {
			return nil, nil, fmt.Errorf("playing %s exceeds 31 (%d)", c.String(), newCount)
		}
		g.PegHands[seatIndex], _ = cards.RemoveCard(g.PegHands[seatIndex], c)
		g.PegCount = newCount
		g.PegSeq = append(g.PegSeq, c)
		g.LastPegSeat = seatIndex

		items := ScorePeggingPlay(g.PegSeq, newCount)
		pts := 0
		for _, it := range items {
			pts += it.Points
		}
		g.PegHistory = append(g.PegHistory, PeggingEntry{
			Seat:   seatIndex,
			Card:   c,
			Count:  newCount,
			Items:  items,
			Points: pts,
		})
		if newCount == 31 {
			events = append(events, cards.EventPegging31)
		}
		if pts > 0 {
			g.LastBanner = fmt.Sprintf("%s pegs +%d (count %d).", g.Seats[seatIndex].DisplayName, pts, newCount)
			if g.addPoints(g.LaneForSeat(seatIndex), pts, &events) {
				return g, events, nil
			}
		} else {
			g.LastBanner = fmt.Sprintf("%s plays %s (count %d).", g.Seats[seatIndex].DisplayName, c.String(), newCount)
		}

		if newCount == 31 {
			g.PegCount = 0
			g.PegSeq = nil
			g.Passed = make([]bool, len(g.Seats))
		}
		g.advancePeggingTurn(&events)
		return g, events, nil

	case PhaseShowNonDeal, PhaseShowDealer, PhaseShowCrib:
		if g.CurrentShow == nil {
			return nil, nil, errors.New("no active show")
		}
		if g.Options.Muggins && g.CurrentShow.ClaimedPoints == nil {
			if g.Seats[g.Turn].Kind == cards.SeatHuman {
				if seatIndex != g.Turn {
					return nil, nil, errors.New("not your turn to claim score")
				}
				if act.Type != ActionClaimScore {
					return nil, nil, errors.New("expected claim_score in muggins mode")
				}
			}
			if act.Type == ActionClaimScore {
				if seatIndex != g.Turn {
					return nil, nil, errors.New("not your turn to claim score")
				}
				if act.ClaimPoints == nil {
					return nil, nil, errors.New("claimPoints required")
				}
				actual := g.CurrentShow.Score.Total
				claimed := *act.ClaimPoints
				if claimed < 0 || claimed > actual {
					// Overclaiming scores 0 (strict family-friendly muggins rule).
					claimed = 0
				}
				g.CurrentShow.ClaimedPoints = &claimed
				g.CurrentShow.MugginsPoints = actual - claimed
				g.HandShows = append(g.HandShows, *g.CurrentShow)
				if g.addPoints(g.CurrentShow.OwnerLane, claimed, &events) {
					return g, events, nil
				}
				if g.CurrentShow.MugginsPoints > 0 {
					oppLane := (g.CurrentShow.OwnerLane + 1) % g.LaneCount
					g.LastBanner = fmt.Sprintf("Muggins! +%d missed pts to opponent.", g.CurrentShow.MugginsPoints)
					if g.addPoints(oppLane, g.CurrentShow.MugginsPoints, &events) {
						return g, events, nil
					}
				}
				g.ShowCursor++
				g.prepareCurrentShow(&events)
				return g, events, nil
			}
			if act.Type != ActionAckShow {
				return nil, nil, fmt.Errorf("expected ack_show, got %s", act.Type)
			}
			if seatIndex != g.Turn && g.Seats[g.Turn].Kind != cards.SeatCPU {
				return nil, nil, errors.New("not your turn")
			}
			actual := g.CurrentShow.Score.Total
			g.CurrentShow.ClaimedPoints = &actual
			g.HandShows = append(g.HandShows, *g.CurrentShow)
			if g.addPoints(g.CurrentShow.OwnerLane, actual, &events) {
				return g, events, nil
			}
			g.ShowCursor++
			g.prepareCurrentShow(&events)
			return g, events, nil
		}
		if act.Type != ActionAckShow {
			return nil, nil, fmt.Errorf("expected ack_show, got %s", act.Type)
		}
		if seatIndex != g.Turn && g.Seats[g.Turn].Kind != cards.SeatCPU {
			return nil, nil, errors.New("not your turn")
		}
		g.ShowCursor++
		g.prepareCurrentShow(&events)
		return g, events, nil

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

// SeatSnapshot is the hidden-hand-safe view delivered strictly to ViewerSeat.
type SeatSnapshot struct {
	Phase          Phase          `json:"phase"`
	Options        Options        `json:"options"`
	HandNumber     int            `json:"handNumber"`
	Dealer         int            `json:"dealer"`
	Turn           int            `json:"turn"`
	ViewerSeat     int            `json:"viewerSeat"`
	ViewerLane     int            `json:"viewerLane"`
	LaneCount      int            `json:"laneCount"`
	TargetScore    int            `json:"targetScore"`
	Scores         []int          `json:"scores"`
	PrevScores     []int          `json:"prevScores"`
	MyHand         []cards.Card   `json:"myHand"`
	MyPegHand      []cards.Card   `json:"myPegHand"`
	MyDiscardDone  bool           `json:"myDiscardDone"`
	OpponentCounts []int          `json:"opponentCounts"`
	DiscardDone    []bool         `json:"discardDone"`
	DiscardCount   int            `json:"discardCount"`
	CribCount      int            `json:"cribCount"`
	CribCards      []cards.Card   `json:"cribCards,omitempty"` // Only revealed during show_crib/hand_summary/finished
	Starter        *cards.Card    `json:"starter,omitempty"`
	PegCount       int            `json:"pegCount"`
	PegSeq         []cards.Card   `json:"pegSeq"`
	PegHistory     []PeggingEntry `json:"pegHistory"`
	Passed         []bool         `json:"passed"`
	CanSayGo       bool           `json:"canSayGo"`
	CurrentShow    *ShowReveal    `json:"currentShow,omitempty"`
	HandShows      []ShowReveal   `json:"handShows,omitempty"`
	WinnerLane     int            `json:"winnerLane"`
	WinnerSeats    []int          `json:"winnerSeats,omitempty"`
	Skunk          bool           `json:"skunk,omitempty"`
	DoubleSkunk    bool           `json:"doubleSkunk,omitempty"`
	LastBanner     string         `json:"lastBanner,omitempty"`
	LastScoreDelta int            `json:"lastScoreDelta,omitempty"`
	LastScoreLane  int            `json:"lastScoreLane"`
	Seats          []cards.Seat   `json:"seats"`
}

// SnapshotForSeat returns the hidden-hand-safe view strictly for viewerSeat.
func SnapshotForSeat(g *GameState, viewerSeat int) SeatSnapshot {
	if err := validateState(g); err != nil {
		return SeatSnapshot{ViewerSeat: viewerSeat, WinnerLane: -1, LastScoreLane: -1}
	}
	oppCounts := make([]int, len(g.Seats))
	for i := range g.Seats {
		if g.Phase == PhasePegging {
			oppCounts[i] = len(g.PegHands[i])
		} else {
			oppCounts[i] = len(g.Hands[i])
		}
	}
	var myHand, myPegHand []cards.Card
	myDone := false
	canGo := false
	if viewerSeat >= 0 && viewerSeat < len(g.Seats) {
		myHand = cloneCards(g.Hands[viewerSeat])
		myPegHand = cloneCards(g.PegHands[viewerSeat])
		myDone = g.DiscardDone[viewerSeat]
		canGo = g.Phase == PhasePegging && g.Turn == viewerSeat && !g.seatHasPlayableCard(viewerSeat)
	}
	var cribCards []cards.Card
	if g.Phase == PhaseShowCrib || g.Phase == PhaseHandSummary || g.Phase == PhaseFinished {
		cribCards = cloneCards(g.Crib)
	}
	var starter *cards.Card
	if g.Starter != nil {
		s := *g.Starter
		starter = &s
	}
	var cs *ShowReveal
	if g.CurrentShow != nil {
		tmp := *g.CurrentShow
		tmp.Hand = cloneCards(tmp.Hand)
		if g.Options.Muggins && tmp.ClaimedPoints == nil {
			tmp.Score = HandScore{}
		} else {
			tmp.Score.Breakdown = append([]ScoreItem(nil), tmp.Score.Breakdown...)
		}
		cs = &tmp
	}
	hist := g.PegHistory
	if len(hist) > 12 {
		hist = hist[len(hist)-12:]
	}
	pegSeq := cloneCards(g.PegSeq)
	pegHist := make([]PeggingEntry, len(hist))
	copy(pegHist, hist)
	handShows := make([]ShowReveal, len(g.HandShows))
	copy(handShows, g.HandShows)
	return SeatSnapshot{
		Phase:          g.Phase,
		Options:        g.Options,
		HandNumber:     g.HandNumber,
		Dealer:         g.Dealer,
		Turn:           g.Turn,
		ViewerSeat:     viewerSeat,
		ViewerLane:     g.LaneForSeat(viewerSeat),
		LaneCount:      g.LaneCount,
		TargetScore:    g.Options.TargetScore,
		Scores:         append([]int(nil), g.Scores...),
		PrevScores:     append([]int(nil), g.PrevScores...),
		MyHand:         myHand,
		MyPegHand:      myPegHand,
		MyDiscardDone:  myDone,
		OpponentCounts: oppCounts,
		DiscardDone:    append([]bool(nil), g.DiscardDone...),
		DiscardCount:   g.DiscardCount(),
		CribCount:      len(g.Crib),
		CribCards:      cribCards,
		Starter:        starter,
		PegCount:       g.PegCount,
		PegSeq:         pegSeq,
		PegHistory:     pegHist,
		Passed:         append([]bool(nil), g.Passed...),
		CanSayGo:       canGo,
		CurrentShow:    cs,
		HandShows:      handShows,
		WinnerLane:     g.WinnerLane,
		WinnerSeats:    append([]int(nil), g.WinnerSeats...),
		Skunk:          g.Skunk,
		DoubleSkunk:    g.DoubleSkunk,
		LastBanner:     g.LastBanner,
		LastScoreDelta: g.LastScoreDelta,
		LastScoreLane:  g.LastScoreLane,
		Seats:          append([]cards.Seat(nil), g.Seats...),
	}
}

// MatchSummary is emitted once a Cribbage match finishes.
type MatchSummary struct {
	WinnerLane   int   `json:"winnerLane"`
	WinnerSeats  []int `json:"winnerSeats"`
	Scores       []int `json:"scores"`
	TargetScore  int   `json:"targetScore"`
	HandsPlayed  int   `json:"handsPlayed"`
	Skunk        bool  `json:"skunk"`
	DoubleSkunk  bool  `json:"doubleSkunk"`
	Skunks       []int `json:"skunks,omitempty"`
	DoubleSkunks []int `json:"doubleSkunks,omitempty"`
}

// Summary returns the final public summary for g.
func Summary(g *GameState) MatchSummary {
	if g == nil || g.LaneCount <= 0 {
		return MatchSummary{WinnerLane: -1}
	}
	skunks := make([]int, g.LaneCount)
	dblSkunks := make([]int, g.LaneCount)
	if g.Phase == PhaseFinished && g.WinnerLane >= 0 && g.WinnerLane < g.LaneCount {
		if g.Skunk {
			skunks[g.WinnerLane] = 1
		}
		if g.DoubleSkunk {
			dblSkunks[g.WinnerLane] = 1
		}
	}
	return MatchSummary{
		WinnerLane:   g.WinnerLane,
		WinnerSeats:  append([]int(nil), g.WinnerSeats...),
		Scores:       append([]int(nil), g.Scores...),
		TargetScore:  g.Options.TargetScore,
		HandsPlayed:  g.HandNumber,
		Skunk:        g.Skunk,
		DoubleSkunk:  g.DoubleSkunk,
		Skunks:       skunks,
		DoubleSkunks: dblSkunks,
	}
}
