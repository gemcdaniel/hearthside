package gofish

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestAuditRegressionsTieEmptyPondAndRefillOrder(t *testing.T) {
	// 1. RNGState safe for JS JSON round-trip.
	st, err := NewGame(202, makeSeats(3))
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.RNGState > cards.MaxSafeJSRNGState {
		t.Fatalf("RNGState exceeds JS safe int: %d", st.RNGState)
	}

	// 2. Empty pond miss -> WentFishing must be false.
	ep := &GameState{
		Seats:           makeSeats(2),
		Hands:           [][]cards.Card{{{Rank: cards.Three, Suit: cards.Clubs}}, {{Rank: cards.Nine, Suit: cards.Hearts}}},
		Books:           [][]cards.Rank{{}, {}},
		Pond:            []cards.Card{},
		ActiveSeatIndex: 0,
		WinnerSeats:     []int{},
		Status:          StatusPlaying,
		GoAgainOnWish:   true,
		AskHistory:      []AskRecord{},
	}
	afterMiss, _, err := ApplyAction(ep, 0, AskAction{TargetSeat: 1, Rank: cards.Three})
	if err != nil {
		t.Fatalf("empty pond ApplyAction: %v", err)
	}
	if afterMiss.LastEvent == nil || afterMiss.LastEvent.WentFishing {
		t.Fatalf("expected WentFishing=false on empty pond, got %+v", afterMiss.LastEvent)
	}

	// 3. 3-way tie sets IsTie=true and all 3 WinnerSeats.
	tieSt := &GameState{
		Seats: makeSeats(3),
		Hands: [][]cards.Card{
			{{Rank: cards.Ace, Suit: cards.Clubs}, {Rank: cards.Ace, Suit: cards.Diamonds}, {Rank: cards.Ace, Suit: cards.Hearts}},
			{{Rank: cards.Ace, Suit: cards.Spades}},
			{},
		},
		Books:           [][]cards.Rank{{cards.Two, cards.Three, cards.Four}, {cards.Five, cards.Six, cards.Seven, cards.Eight}, {cards.Nine, cards.Ten, cards.Jack, cards.Queen}},
		Pond:            []cards.Card{},
		ActiveSeatIndex: 0,
		WinnerSeats:     []int{},
		Status:          StatusPlaying,
		AskHistory:      []AskRecord{},
	}
	finished, _, err := ApplyAction(tieSt, 0, AskAction{TargetSeat: 1, Rank: cards.Ace})
	if err != nil {
		t.Fatalf("tie finish ApplyAction: %v", err)
	}
	if finished.Status != StatusFinished || len(finished.WinnerSeats) != 3 {
		t.Fatalf("expected 3-way tie, got status=%s winners=%v", finished.Status, finished.WinnerSeats)
	}
	if !Summary(finished).IsTie || !SnapshotForSeat(finished, 0).IsTie {
		t.Fatalf("expected IsTie=true in Summary and SnapshotForSeat")
	}

	// 4. Empty-hand refill prioritizes active seat when pond is short.
	short := &GameState{
		Seats: makeSeats(3),
		Hands: [][]cards.Card{
			{{Rank: cards.Five, Suit: cards.Spades}}, // seat 0 empties after surrender
			{
				{Rank: cards.Five, Suit: cards.Clubs},
				{Rank: cards.Five, Suit: cards.Diamonds},
				{Rank: cards.Five, Suit: cards.Hearts},
			}, // seat 1 (active) empties after completing book of 5s
			{{Rank: cards.King, Suit: cards.Clubs}},
		},
		Books: [][]cards.Rank{{}, {}, {}},
		Pond: []cards.Card{
			{Rank: cards.Seven, Suit: cards.Clubs},
			{Rank: cards.Eight, Suit: cards.Diamonds},
		},
		ActiveSeatIndex:    1,
		WinnerSeats:        []int{},
		Status:             StatusPlaying,
		GoAgainOnWish:      true,
		EmptyHandDrawCount: 3,
		AskHistory:         []AskRecord{},
	}
	afterShort, _, err := ApplyAction(short, 1, AskAction{TargetSeat: 0, Rank: cards.Five})
	if err != nil {
		t.Fatalf("short refill ApplyAction: %v", err)
	}
	if len(afterShort.Hands[1]) != 2 || len(afterShort.Hands[0]) != 0 {
		t.Fatalf("expected active seat 1 to refill first with remaining 2 cards, got hand1=%d hand0=%d", len(afterShort.Hands[1]), len(afterShort.Hands[0]))
	}
	if afterShort.ActiveSeatIndex != 1 {
		t.Fatalf("expected active seat 1 to keep turn after book + refill, got %d", afterShort.ActiveSeatIndex)
	}
}
