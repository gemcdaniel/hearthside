package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	mockHandSize = 5
	mockMaxPlays = 4
)

type mockState struct {
	seats       []cards.Seat
	turnOrder   cards.TurnOrder
	discardPile []cards.Card
	plays       int
	finished    bool
	winnerSeat  int
}

func (s *mockState) ActiveSeat() int {
	if s.finished {
		return -1
	}
	return s.turnOrder.Current
}

func (s *mockState) clone() *mockState {
	seatsCopy := make([]cards.Seat, len(s.seats))
	for i, seat := range s.seats {
		handCopy := make([]cards.Card, len(seat.Hand))
		copy(handCopy, seat.Hand)
		seat.Hand = handCopy
		seatsCopy[i] = seat
	}
	discardCopy := make([]cards.Card, len(s.discardPile))
	copy(discardCopy, s.discardPile)
	return &mockState{
		seats:       seatsCopy,
		turnOrder:   s.turnOrder,
		discardPile: discardCopy,
		plays:       s.plays,
		finished:    s.finished,
		winnerSeat:  s.winnerSeat,
	}
}

type mockAction struct {
	Card cards.Card `json:"card"`
}

type mockSnapshot struct {
	ActiveSeat  int                    `json:"activeSeat"`
	ViewerSeat  int                    `json:"viewerSeat"`
	MyHand      []cards.Card           `json:"myHand"`
	Seats       []cards.PublicSeatView `json:"seats"`
	DiscardPile []cards.Card           `json:"discardPile"`
	Plays       int                    `json:"plays"`
	Finished    bool                   `json:"finished"`
}

type mockSummary struct {
	WinnerSeat int `json:"winnerSeat"`
	Plays      int `json:"plays"`
}

// MockDriver is a lightweight in-memory CardGameDriver strictly for Phase 17
// unit and WebSocket integration tests.
type MockDriver struct{}

// NewMockDriver creates a new test-only MockDriver.
func NewMockDriver() *MockDriver {
	return &MockDriver{}
}

// Init deals 5 cards per seat from a deterministically shuffled 52-card deck.
func (d *MockDriver) Init(seed uint64, seats []cards.Seat, _ json.RawMessage) (GameState, error) {
	if len(seats) < 2 || len(seats) > 4 {
		return nil, fmt.Errorf("%w: mock driver requires 2-4 seats", ErrInvalidInput)
	}
	deck := cards.Shuffle(cards.StandardDeck(), seed)
	hands, remaining, err := cards.Deal(deck, len(seats), mockHandSize)
	if err != nil {
		return nil, err
	}
	turnOrder, err := cards.NewTurnOrder(len(seats), 0)
	if err != nil {
		return nil, err
	}
	clonedSeats := make([]cards.Seat, len(seats))
	for i, seat := range seats {
		seat.Hand = hands[i]
		clonedSeats[i] = seat
	}
	discard := []cards.Card{}
	if len(remaining) > 0 {
		discard = append(discard, remaining[0])
	}
	return &mockState{
		seats:       clonedSeats,
		turnOrder:   turnOrder,
		discardPile: discard,
		winnerSeat:  -1,
	}, nil
}

// ApplyAction plays a card from the active seat's hand onto the discard pile.
func (d *MockDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	ms, ok := state.(*mockState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	if ms.finished {
		return nil, nil, ErrInvalidState
	}
	if seatIndex != ms.turnOrder.Current {
		return nil, nil, fmt.Errorf("%w: not seat %d's turn", ErrInvalidAction, seatIndex)
	}
	var act mockAction
	if err := json.Unmarshal(rawAction, &act); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed mock action", ErrInvalidAction)
	}

	next := ms.clone()
	remaining, found := cards.RemoveCard(next.seats[seatIndex].Hand, act.Card)
	if !found {
		return nil, nil, fmt.Errorf("%w: card %s not in hand", ErrInvalidAction, act.Card.String())
	}
	next.seats[seatIndex].Hand = remaining
	next.discardPile = append(next.discardPile, act.Card)
	next.plays++

	events := []cards.BanterEvent{cards.EventBigPlay}
	if len(remaining) <= 2 || next.plays >= mockMaxPlays {
		next.finished = true
		next.winnerSeat = seatIndex
		events = append(events, cards.EventWinRound)
	} else {
		next.turnOrder.Advance()
	}
	return next, events, nil
}

// ComputeBotAction chooses the first card in the bot's hand.
func (d *MockDriver) ComputeBotAction(state GameState, seatIndex int, _ cards.BotConfig) (json.RawMessage, error) {
	ms, ok := state.(*mockState)
	if !ok || seatIndex < 0 || seatIndex >= len(ms.seats) {
		return nil, ErrInvalidState
	}
	hand := ms.seats[seatIndex].Hand
	if len(hand) == 0 {
		return nil, ErrInvalidAction
	}
	return json.Marshal(mockAction{Card: hand[0]})
}

// SnapshotForSeat returns ONLY seatIndex's private hand plus public seat metadata.
func (d *MockDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	ms, ok := state.(*mockState)
	if !ok {
		return nil, ErrInvalidState
	}
	view := cards.ViewForSeat(ms.seats, seatIndex)
	discardCopy := make([]cards.Card, len(ms.discardPile))
	copy(discardCopy, ms.discardPile)
	return json.Marshal(mockSnapshot{
		ActiveSeat:  ms.ActiveSeat(),
		ViewerSeat:  view.ViewerSeat,
		MyHand:      view.MyHand,
		Seats:       view.Seats,
		DiscardPile: discardCopy,
		Plays:       ms.plays,
		Finished:    ms.finished,
	})
}

// IsFinished reports whether the mock game has ended.
func (d *MockDriver) IsFinished(state GameState) bool {
	ms, ok := state.(*mockState)
	return ok && ms.finished
}

// Summary returns the mock game's final summary.
func (d *MockDriver) Summary(state GameState) (json.RawMessage, error) {
	ms, ok := state.(*mockState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(mockSummary{
		WinnerSeat: ms.winnerSeat,
		Plays:      ms.plays,
	})
}
