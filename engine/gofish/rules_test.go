package gofish

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestGoFishHouseRules(t *testing.T) {
	// Default options preserve GoAgainOnWish=true and EmptyHandDrawCount=1.
	defSt, err := NewGame(11, makeSeats(2))
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if !defSt.GoAgainOnWish || defSt.EmptyHandDrawCount != 1 {
		t.Fatalf("unexpected defaults: goAgainOnWish=%v emptyHandDrawCount=%d", defSt.GoAgainOnWish, defSt.EmptyHandDrawCount)
	}

	// GoAgainOnWish=false ends turn even after fishing your requested rank.
	goAgainFalse := false
	st, err := NewGameWithOptions(11, makeSeats(2), Options{GoAgainOnWish: &goAgainFalse, EmptyHandDrawCount: 3})
	if err != nil {
		t.Fatalf("NewGameWithOptions: %v", err)
	}
	if st.GoAgainOnWish || st.EmptyHandDrawCount != 3 {
		t.Fatalf("unexpected custom opts: goAgainOnWish=%v emptyHandDrawCount=%d", st.GoAgainOnWish, st.EmptyHandDrawCount)
	}

	st.Hands[0] = []cards.Card{{Rank: cards.Queen, Suit: cards.Clubs}}
	st.Hands[1] = []cards.Card{{Rank: cards.Two, Suit: cards.Hearts}}
	st.Pond = []cards.Card{{Rank: cards.Queen, Suit: cards.Spades}}
	st.ActiveSeatIndex = 0

	after, _, err := ApplyAction(st, 0, AskAction{TargetSeat: 1, Rank: cards.Queen})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	if after.LastEvent == nil || !after.LastEvent.FishedWish {
		t.Fatalf("expected FishedWish=true, got %+v", after.LastEvent)
	}
	if after.ActiveSeatIndex != 1 {
		t.Fatalf("expected turn to pass to seat 1 when GoAgainOnWish=false, got %d", after.ActiveSeatIndex)
	}

	// EmptyHandDrawCount=3 refills 3 cards when hand empties after completing a book.
	refill := &GameState{
		Seats: makeSeats(2),
		Hands: [][]cards.Card{
			{
				{Rank: cards.Four, Suit: cards.Clubs},
				{Rank: cards.Four, Suit: cards.Diamonds},
				{Rank: cards.Four, Suit: cards.Hearts},
			},
			{{Rank: cards.Four, Suit: cards.Spades}},
		},
		Books:              [][]cards.Rank{{}, {}},
		Pond:               []cards.Card{{Rank: cards.Nine, Suit: cards.Clubs}, {Rank: cards.Ten, Suit: cards.Hearts}, {Rank: cards.Jack, Suit: cards.Spades}, {Rank: cards.King, Suit: cards.Diamonds}},
		ActiveSeatIndex:    0,
		WinnerSeats:        []int{},
		Status:             StatusPlaying,
		GoAgainOnWish:      true,
		EmptyHandDrawCount: 3,
		AskHistory:         []AskRecord{},
	}
	afterRefill, _, err := ApplyAction(refill, 0, AskAction{TargetSeat: 1, Rank: cards.Four})
	if err != nil {
		t.Fatalf("refill ApplyAction: %v", err)
	}
	if len(afterRefill.Hands[0]) != 3 {
		t.Fatalf("expected 3-card refill for seat 0, got %d", len(afterRefill.Hands[0]))
	}
	if len(afterRefill.Hands[1]) != 1 {
		t.Fatalf("expected pond capped refill of remaining 1 card for seat 1, got %d", len(afterRefill.Hands[1]))
	}
}
