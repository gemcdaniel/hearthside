package hearts

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestHeartsJackOfDiamondsAndMoonModes(t *testing.T) {
	// Default options preserve add_others and jackOfDiamonds=false.
	defSt, err := NewGame(5, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if defSt.MoonMode != MoonAddOthers || defSt.JackOfDiamonds {
		t.Fatalf("unexpected defaults: moonMode=%s jackOfDiamonds=%v", defSt.MoonMode, defSt.JackOfDiamonds)
	}

	// Jack of Diamonds awards -10 to the winner of the trick containing J♦.
	st, err := NewGame(5, testSeats(), Options{JackOfDiamonds: true, MoonMode: MoonSubtractSelf})
	if err != nil {
		t.Fatalf("NewGame custom: %v", err)
	}
	st.Phase = PhasePlaying
	st.TrickNumber = handSize
	st.HeartsBroken = true
	st.HandPoints = []int{0, 0, 0, 0}
	st.TotalScores = []int{20, 20, 20, 20}
	st.CurrentTrick = Trick{
		LeadSeat: 0,
		LeadSuit: cards.Diamonds,
		Cards: []TrickPlay{
			{Seat: 0, Card: cards.Card{Rank: cards.Ace, Suit: cards.Diamonds}},
			{Seat: 1, Card: cards.Card{Rank: cards.Jack, Suit: cards.Diamonds}},
			{Seat: 2, Card: cards.Card{Rank: cards.Two, Suit: cards.Diamonds}},
		},
		WinnerSeat: -1,
	}
	st.Hands = [][]cards.Card{
		{},
		{},
		{},
		{{Rank: cards.Three, Suit: cards.Diamonds}},
	}
	st.ActiveSeatIndex = 3

	after, _, err := ApplyAction(st, 3, Action{Kind: ActionPlayCard, Card: &cards.Card{Rank: cards.Three, Suit: cards.Diamonds}})
	if err != nil {
		t.Fatalf("ApplyAction J♦ trick: %v", err)
	}
	if after.JackWinnerSeat != 0 {
		t.Fatalf("expected JackWinnerSeat=0, got %d", after.JackWinnerSeat)
	}
	if after.TotalScores[0] != 10 {
		t.Fatalf("expected seat 0 score 20 - 10 = 10, got %d", after.TotalScores[0])
	}

	// Shoot the Moon with MoonSubtractSelf subtracts 26 from shooter instead of adding to opponents.
	moon, err := NewGame(6, testSeats(), Options{MoonMode: MoonSubtractSelf})
	if err != nil {
		t.Fatalf("NewGame moon: %v", err)
	}
	moon.Phase = PhasePlaying
	moon.TrickNumber = handSize
	moon.HeartsBroken = true
	moon.HandPoints = []int{22, 0, 0, 0}
	moon.TotalScores = []int{30, 10, 10, 10}
	moon.CurrentTrick = Trick{
		LeadSeat: 0,
		LeadSuit: cards.Hearts,
		Cards: []TrickPlay{
			{Seat: 0, Card: cards.Card{Rank: cards.Ace, Suit: cards.Hearts}},
			{Seat: 1, Card: cards.Card{Rank: cards.Two, Suit: cards.Hearts}},
			{Seat: 2, Card: cards.Card{Rank: cards.Three, Suit: cards.Hearts}},
		},
		WinnerSeat: -1,
	}
	moon.Hands = [][]cards.Card{{}, {}, {}, {{Rank: cards.Four, Suit: cards.Hearts}}}
	moon.ActiveSeatIndex = 3

	afterMoon, _, err := ApplyAction(moon, 3, Action{Kind: ActionPlayCard, Card: &cards.Card{Rank: cards.Four, Suit: cards.Hearts}})
	if err != nil {
		t.Fatalf("ApplyAction moon: %v", err)
	}
	if afterMoon.MoonShooterSeat != 0 || afterMoon.TotalScores[0] != 4 || afterMoon.TotalScores[1] != 10 {
		t.Fatalf("expected subtract_self moon score [4 10 10 10], got shooter=%d scores=%v", afterMoon.MoonShooterSeat, afterMoon.TotalScores)
	}
}
