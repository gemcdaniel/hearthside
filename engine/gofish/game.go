package gofish

import (
	"errors"
	"fmt"
	"sort"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const totalBooks = 13

// Status reports the lifecycle phase of a Go Fish game.
type Status string

// Go Fish game statuses.
const (
	StatusPlaying  Status = "playing"
	StatusFinished Status = "finished"
)

// AskAction requests all cards of Rank held by TargetSeat.
type AskAction struct {
	TargetSeat int        `json:"targetSeat"`
	Rank       cards.Rank `json:"rank"`
}

// AskRecord stores a public ask event for bot ask-history memory.
type AskRecord struct {
	Turn             int        `json:"turn"`
	AskerSeat        int        `json:"askerSeat"`
	TargetSeat       int        `json:"targetSeat"`
	Rank             cards.Rank `json:"rank"`
	Hit              bool       `json:"hit"`
	CardsTransferred int        `json:"cardsTransferred"`
}

// TurnEvent describes the outcome of the most recent Go Fish turn for narration/animation.
type TurnEvent struct {
	AskerSeat        int          `json:"askerSeat"`
	TargetSeat       int          `json:"targetSeat"`
	Rank             cards.Rank   `json:"rank"`
	CardsTransferred int          `json:"cardsTransferred"`
	WentFishing      bool         `json:"wentFishing"`
	FishedWish       bool         `json:"fishedWish"`
	BooksCompleted   []cards.Rank `json:"booksCompleted,omitempty"`
}

// LegalMoves lists valid targets, ranks, and exact (targetSeat, rank) pairs for a seat.
type LegalMoves struct {
	TargetSeats []int        `json:"targetSeats"`
	Ranks       []cards.Rank `json:"ranks"`
	Actions     []AskAction  `json:"actions"`
}

// Options configures optional Go Fish house rules (D75).
type Options struct {
	GoAgainOnWish      *bool `json:"goAgainOnWish,omitempty"`
	EmptyHandDrawCount int   `json:"emptyHandDrawCount,omitempty"`
}

// GameState stores the complete, serializable authoritative state of a Go Fish game.
type GameState struct {
	Seed               uint64         `json:"seed"`
	Seats              []cards.Seat   `json:"seats"`
	Hands              [][]cards.Card `json:"hands"`
	Books              [][]cards.Rank `json:"books"`
	Pond               []cards.Card   `json:"pond"`
	ActiveSeatIndex    int            `json:"activeSeat"`
	TurnCount          int            `json:"turnCount"`
	WinnerSeats        []int          `json:"winnerSeats"`
	Status             Status         `json:"status"`
	GoAgainOnWish      bool           `json:"goAgainOnWish"`
	EmptyHandDrawCount int            `json:"emptyHandDrawCount"`
	AskHistory         []AskRecord    `json:"askHistory"`
	LastEvent          *TurnEvent     `json:"lastEvent,omitempty"`
	RNGState           uint64         `json:"rngState"`
}

// ActiveSeat implements cardrooms.GameState and returns the seat whose turn it is (-1 when finished).
func (s *GameState) ActiveSeat() int {
	if s == nil || s.Status != StatusPlaying {
		return -1
	}
	return s.ActiveSeatIndex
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

// PublicSeatSummary exposes non-secret player metadata, hand count, and completed books.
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
	Books       []cards.Rank      `json:"books"`
}

// SeatSnapshot is the hidden-hand-safe view delivered to a single seat.
// Only ViewerSeat's own hand is ever included.
type SeatSnapshot struct {
	Status             Status              `json:"status"`
	ViewerSeat         int                 `json:"viewerSeat"`
	ActiveSeat         int                 `json:"activeSeat"`
	PondCount          int                 `json:"pondCount"`
	MyHand             []cards.Card        `json:"myHand"`
	LegalMoves         LegalMoves          `json:"legalMoves"`
	Seats              []PublicSeatSummary `json:"seats"`
	WinnerSeats        []int               `json:"winnerSeats"`
	IsTie              bool                `json:"isTie,omitempty"`
	TurnCount          int                 `json:"turnCount"`
	GoAgainOnWish      bool                `json:"goAgainOnWish"`
	EmptyHandDrawCount int                 `json:"emptyHandDrawCount"`
	LastEvent          *TurnEvent          `json:"lastEvent,omitempty"`
}

// RoundSummary holds final Go Fish results once Status == StatusFinished.
type RoundSummary struct {
	WinnerSeats []int               `json:"winnerSeats"`
	IsTie       bool                `json:"isTie,omitempty"`
	TurnCount   int                 `json:"turnCount"`
	Seats       []PublicSeatSummary `json:"seats"`
}

// NewGame initializes a deterministic 2-to-4 player Go Fish game with standard rules.
func NewGame(seed uint64, seats []cards.Seat) (*GameState, error) {
	return NewGameWithOptions(seed, seats, Options{})
}

// NewGameWithOptions initializes a deterministic 2-to-4 player Go Fish game with optional rules (D75).
func NewGameWithOptions(seed uint64, seats []cards.Seat, opts Options) (*GameState, error) {
	if len(seats) < 2 || len(seats) > 4 {
		return nil, fmt.Errorf("gofish requires 2 to 4 seats (got %d)", len(seats))
	}
	goAgain := true
	if opts.GoAgainOnWish != nil {
		goAgain = *opts.GoAgainOnWish
	}
	drawCount := opts.EmptyHandDrawCount
	if drawCount == 0 {
		drawCount = 1
	}
	if drawCount != 1 && drawCount != 3 {
		return nil, fmt.Errorf("invalid emptyHandDrawCount %d (must be 1 or 3)", drawCount)
	}

	handSize := 5
	if len(seats) == 2 {
		handSize = 7
	}

	deck := cards.Shuffle(cards.StandardDeck(), seed)
	hands, pond, err := cards.Deal(deck, len(seats), handSize)
	if err != nil {
		return nil, err
	}

	clonedSeats := make([]cards.Seat, len(seats))
	books := make([][]cards.Rank, len(seats))
	for i, s := range seats {
		s.Index = i
		s.Hand = nil
		if s.Expression == "" {
			s.Expression = cards.ExprIdle
		}
		clonedSeats[i] = s
		books[i] = []cards.Rank{}
	}

	st := &GameState{
		Seed:               seed,
		Seats:              clonedSeats,
		Hands:              hands,
		Books:              books,
		Pond:               pond,
		ActiveSeatIndex:    0,
		WinnerSeats:        []int{},
		Status:             StatusPlaying,
		GoAgainOnWish:      goAgain,
		EmptyHandDrawCount: drawCount,
		AskHistory:         []AskRecord{},
		RNGState:           cards.MaskSafeRNGState(cards.NewRNG(seed ^ 0x9e3779b97f4a7c15).Uint64()),
	}

	// Score any initially dealt 4-of-a-kind books and refill empty hands.
	for i := range st.Hands {
		st.scoreCompletedBooks(i)
		st.refillIfEmpty(i)
	}
	st.checkFinishedOrAdvance(true)
	return st, nil
}

// LegalActions returns every valid (targetSeat, rank) ask available to seatIndex.
func LegalActions(state *GameState, seatIndex int) LegalMoves {
	empty := LegalMoves{
		TargetSeats: []int{},
		Ranks:       []cards.Rank{},
		Actions:     []AskAction{},
	}
	if state == nil || state.Status != StatusPlaying || seatIndex != state.ActiveSeatIndex {
		return empty
	}
	if seatIndex < 0 || seatIndex >= len(state.Hands) {
		return empty
	}

	targets := make([]int, 0, len(state.Seats)-1)
	for i := range state.Hands {
		if i != seatIndex && len(state.Hands[i]) > 0 {
			targets = append(targets, i)
		}
	}

	seenRanks := make(map[cards.Rank]bool)
	ranks := make([]cards.Rank, 0)
	for _, c := range state.Hands[seatIndex] {
		if !seenRanks[c.Rank] {
			seenRanks[c.Rank] = true
			ranks = append(ranks, c.Rank)
		}
	}
	sort.Slice(ranks, func(i, j int) bool { return ranks[i] < ranks[j] })

	actions := make([]AskAction, 0, len(targets)*len(ranks))
	for _, t := range targets {
		for _, r := range ranks {
			actions = append(actions, AskAction{TargetSeat: t, Rank: r})
		}
	}

	return LegalMoves{
		TargetSeats: targets,
		Ranks:       ranks,
		Actions:     actions,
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
	booksCopy := make([][]cards.Rank, len(s.Books))
	for i, b := range s.Books {
		bc := make([]cards.Rank, len(b))
		copy(bc, b)
		booksCopy[i] = bc
	}
	pondCopy := make([]cards.Card, len(s.Pond))
	copy(pondCopy, s.Pond)
	winnersCopy := make([]int, len(s.WinnerSeats))
	copy(winnersCopy, s.WinnerSeats)
	histCopy := make([]AskRecord, len(s.AskHistory))
	copy(histCopy, s.AskHistory)
	var lastCopy *TurnEvent
	if s.LastEvent != nil {
		ev := *s.LastEvent
		if len(ev.BooksCompleted) > 0 {
			ev.BooksCompleted = append([]cards.Rank(nil), ev.BooksCompleted...)
		}
		lastCopy = &ev
	}
	return &GameState{
		Seed:               s.Seed,
		Seats:              seatsCopy,
		Hands:              handsCopy,
		Books:              booksCopy,
		Pond:               pondCopy,
		ActiveSeatIndex:    s.ActiveSeatIndex,
		TurnCount:          s.TurnCount,
		WinnerSeats:        winnersCopy,
		Status:             s.Status,
		GoAgainOnWish:      s.GoAgainOnWish,
		EmptyHandDrawCount: s.EmptyHandDrawCount,
		AskHistory:         histCopy,
		LastEvent:          lastCopy,
		RNGState:           s.RNGState,
	}
}

func (s *GameState) scoreCompletedBooks(seatIndex int) []cards.Rank {
	counts := cards.CountByRank(s.Hands[seatIndex])
	var completed []cards.Rank
	for rank, cnt := range counts {
		if cnt < 4 {
			continue
		}
		completed = append(completed, rank)
		filtered := make([]cards.Card, 0, len(s.Hands[seatIndex])-cnt)
		for _, c := range s.Hands[seatIndex] {
			if c.Rank != rank {
				filtered = append(filtered, c)
			}
		}
		s.Hands[seatIndex] = filtered
		s.Books[seatIndex] = append(s.Books[seatIndex], rank)
	}
	sort.Slice(completed, func(i, j int) bool { return completed[i] < completed[j] })
	return completed
}

func (s *GameState) refillIfEmpty(seatIndex int) {
	if len(s.Hands[seatIndex]) > 0 || len(s.Pond) == 0 {
		return
	}
	n := s.EmptyHandDrawCount
	if n <= 0 {
		n = 1
	}
	if n > len(s.Pond) {
		n = len(s.Pond)
	}
	s.Hands[seatIndex] = append(s.Hands[seatIndex], s.Pond[:n]...)
	s.Pond = s.Pond[n:]
	s.scoreCompletedBooks(seatIndex)
}

func (s *GameState) totalCompletedBooks() int {
	total := 0
	for _, b := range s.Books {
		total += len(b)
	}
	return total
}

func (s *GameState) computeWinners() {
	maxBooks := -1
	var winners []int
	for i, b := range s.Books {
		if len(b) > maxBooks {
			maxBooks = len(b)
			winners = []int{i}
		} else if len(b) == maxBooks {
			winners = append(winners, i)
		}
	}
	s.WinnerSeats = winners
	s.Status = StatusFinished
}

func (s *GameState) hasAnyOpponentWithCards(seatIndex int) bool {
	for i, h := range s.Hands {
		if i != seatIndex && len(h) > 0 {
			return true
		}
	}
	return false
}

func (s *GameState) checkFinishedOrAdvance(keepTurn bool) {
	// Refill any empty hand that can still draw from the pond, prioritizing the active seat.
	nHands := len(s.Hands)
	start := s.ActiveSeatIndex
	if start < 0 || start >= nHands {
		start = 0
	}
	for offset := 0; offset < nHands; offset++ {
		s.refillIfEmpty((start + offset) % nHands)
	}
	if s.totalCompletedBooks() >= totalBooks {
		s.computeWinners()
		return
	}

	nonEmptySeats := 0
	for _, h := range s.Hands {
		if len(h) > 0 {
			nonEmptySeats++
		}
	}
	if nonEmptySeats < 2 && len(s.Pond) == 0 {
		s.computeWinners()
		return
	}

	if keepTurn && len(s.Hands[s.ActiveSeatIndex]) > 0 && s.hasAnyOpponentWithCards(s.ActiveSeatIndex) {
		return
	}

	n := len(s.Seats)
	for offset := 1; offset <= n; offset++ {
		cand := (s.ActiveSeatIndex + offset) % n
		if len(s.Hands[cand]) > 0 && s.hasAnyOpponentWithCards(cand) {
			s.ActiveSeatIndex = cand
			return
		}
	}
	s.computeWinners()
}

// ApplyAction validates and executes an AskAction for seatIndex.
func ApplyAction(state *GameState, seatIndex int, action AskAction) (*GameState, []cards.BanterEvent, error) {
	if state == nil || state.Status != StatusPlaying {
		return nil, nil, errors.New("game is not in playing state")
	}
	if seatIndex != state.ActiveSeatIndex {
		return nil, nil, fmt.Errorf("not seat %d's turn (active seat is %d)", seatIndex, state.ActiveSeatIndex)
	}
	if action.TargetSeat == seatIndex || action.TargetSeat < 0 || action.TargetSeat >= len(state.Hands) {
		return nil, nil, fmt.Errorf("invalid targetSeat %d", action.TargetSeat)
	}
	if len(state.Hands[action.TargetSeat]) == 0 {
		return nil, nil, fmt.Errorf("targetSeat %d has no cards", action.TargetSeat)
	}
	if !action.Rank.Valid() {
		return nil, nil, fmt.Errorf("invalid rank %d", action.Rank)
	}
	if cards.CountByRank(state.Hands[seatIndex])[action.Rank] == 0 {
		return nil, nil, fmt.Errorf("seat %d does not hold rank %s", seatIndex, action.Rank)
	}

	next := state.clone()
	next.TurnCount++

	// Partition target seat's hand into matching and remaining cards.
	matched := make([]cards.Card, 0)
	remaining := make([]cards.Card, 0, len(next.Hands[action.TargetSeat]))
	for _, c := range next.Hands[action.TargetSeat] {
		if c.Rank == action.Rank {
			matched = append(matched, c)
		} else {
			remaining = append(remaining, c)
		}
	}

	ev := &TurnEvent{
		AskerSeat:  seatIndex,
		TargetSeat: action.TargetSeat,
		Rank:       action.Rank,
	}
	var banter []cards.BanterEvent
	keepTurn := false

	if len(matched) > 0 {
		next.Hands[action.TargetSeat] = remaining
		next.Hands[seatIndex] = append(next.Hands[seatIndex], matched...)
		ev.CardsTransferred = len(matched)
		keepTurn = true
		banter = append(banter, cards.EventGotBlocked)
		if len(matched) >= 2 {
			banter = append(banter, cards.EventBigPlay)
		}
	} else {
		if len(next.Pond) > 0 {
			ev.WentFishing = true
			drawn := next.Pond[0]
			next.Pond = next.Pond[1:]
			next.Hands[seatIndex] = append(next.Hands[seatIndex], drawn)
			if drawn.Rank == action.Rank {
				ev.FishedWish = true
				keepTurn = next.GoAgainOnWish
				banter = append(banter, cards.EventBigPlay)
			} else {
				banter = append(banter, cards.EventBadDraw)
			}
		} else {
			banter = append(banter, cards.EventBadDraw)
		}
	}

	completed := next.scoreCompletedBooks(seatIndex)
	if len(completed) > 0 {
		ev.BooksCompleted = completed
		banter = append(banter, cards.EventBigPlay)
	}

	next.AskHistory = append(next.AskHistory, AskRecord{
		Turn:             next.TurnCount,
		AskerSeat:        seatIndex,
		TargetSeat:       action.TargetSeat,
		Rank:             action.Rank,
		Hit:              len(matched) > 0,
		CardsTransferred: len(matched),
	})
	next.LastEvent = ev

	next.checkFinishedOrAdvance(keepTurn)
	if next.Status == StatusFinished {
		isWinner := false
		for _, w := range next.WinnerSeats {
			if w == seatIndex {
				isWinner = true
				break
			}
		}
		if isWinner {
			banter = append(banter, cards.EventWinRound)
		} else {
			banter = append(banter, cards.EventLoseRound)
		}
	}

	return next, banter, nil
}

// SnapshotForSeat returns a strictly redacted view containing ONLY viewerSeat's private hand.
func SnapshotForSeat(state *GameState, viewerSeat int) SeatSnapshot {
	publicSeats := make([]PublicSeatSummary, len(state.Seats))
	for i, s := range state.Seats {
		expr := s.Expression
		if expr == "" {
			expr = cards.ExprIdle
		}
		booksCopy := make([]cards.Rank, 0)
		if i < len(state.Books) {
			booksCopy = append(booksCopy, state.Books[i]...)
		}
		handCount := 0
		if i < len(state.Hands) {
			handCount = len(state.Hands[i])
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
			Books:       booksCopy,
		}
	}

	myHand := []cards.Card{}
	if viewerSeat >= 0 && viewerSeat < len(state.Hands) {
		myHand = make([]cards.Card, len(state.Hands[viewerSeat]))
		copy(myHand, state.Hands[viewerSeat])
	}

	winnersCopy := make([]int, len(state.WinnerSeats))
	copy(winnersCopy, state.WinnerSeats)

	var lastCopy *TurnEvent
	if state.LastEvent != nil {
		ev := *state.LastEvent
		if len(ev.BooksCompleted) > 0 {
			ev.BooksCompleted = append([]cards.Rank(nil), ev.BooksCompleted...)
		}
		lastCopy = &ev
	}

	return SeatSnapshot{
		Status:             state.Status,
		ViewerSeat:         viewerSeat,
		ActiveSeat:         state.ActiveSeat(),
		PondCount:          len(state.Pond),
		MyHand:             myHand,
		LegalMoves:         LegalActions(state, viewerSeat),
		Seats:              publicSeats,
		WinnerSeats:        winnersCopy,
		IsTie:              len(winnersCopy) > 1,
		TurnCount:          state.TurnCount,
		GoAgainOnWish:      state.GoAgainOnWish,
		EmptyHandDrawCount: state.EmptyHandDrawCount,
		LastEvent:          lastCopy,
	}
}

// Summary builds the public RoundSummary for a finished (or in-progress) game.
func Summary(state *GameState) RoundSummary {
	snap := SnapshotForSeat(state, -1)
	return RoundSummary{
		WinnerSeats: snap.WinnerSeats,
		IsTie:       len(snap.WinnerSeats) > 1,
		TurnCount:   snap.TurnCount,
		Seats:       snap.Seats,
	}
}
