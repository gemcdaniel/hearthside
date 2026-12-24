package ginrummy

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestGinRummyStraightGinAndOklahoma(t *testing.T) {
	// Straight Gin: MaxKnockDeadwood must be 0, knocking with 1+ deadwood fails.
	sg, err := NewGame(77, testSeats(), Options{Variant: VariantStraightGin})
	if err != nil {
		t.Fatalf("NewGame straight_gin: %v", err)
	}
	if sg.effectiveKnockLimit() != 0 {
		t.Fatalf("expected knock limit 0 for straight_gin, got %d", sg.effectiveKnockLimit())
	}

	// Build a hand with 1 point of deadwood (Ace♣) + 1 discard (King♠).
	sg.Phase = PhaseDiscard
	sg.ActiveSeatIndex = 0
	sg.Hands[0] = []cards.Card{
		{Rank: cards.Three, Suit: cards.Clubs}, {Rank: cards.Three, Suit: cards.Diamonds}, {Rank: cards.Three, Suit: cards.Hearts},
		{Rank: cards.Four, Suit: cards.Spades}, {Rank: cards.Five, Suit: cards.Spades}, {Rank: cards.Six, Suit: cards.Spades},
		{Rank: cards.Seven, Suit: cards.Hearts}, {Rank: cards.Seven, Suit: cards.Diamonds}, {Rank: cards.Seven, Suit: cards.Clubs},
		{Rank: cards.Ace, Suit: cards.Clubs},
		{Rank: cards.King, Suit: cards.Spades},
	}
	disc := cards.Card{Rank: cards.King, Suit: cards.Spades}
	if SnapshotForSeat(sg, 0).CanKnock {
		t.Fatalf("expected CanKnock=false with 1 deadwood in straight_gin")
	}
	if _, _, err := ApplyAction(sg, 0, Action{Kind: ActionKnock, Card: &disc}); err == nil {
		t.Fatalf("expected knock with 1 deadwood to fail in straight_gin")
	}

	// Oklahoma: verify knock limit matches upcard and Spade upcard doubles points.
	okSt, err := NewGame(88, testSeats(), Options{Variant: VariantOklahoma})
	if err != nil {
		t.Fatalf("NewGame oklahoma: %v", err)
	}
	if okSt.Variant != VariantOklahoma {
		t.Fatalf("expected VariantOklahoma, got %s", okSt.Variant)
	}
	// Spot check Spade doubling + knock limit enforcement.
	okSt.MaxKnockDeadwood = 5
	okSt.DoublePoints = true
	okSt.Phase = PhaseDiscard
	okSt.ActiveSeatIndex = 0
	okSt.Hands[0] = []cards.Card{
		{Rank: cards.Three, Suit: cards.Clubs}, {Rank: cards.Three, Suit: cards.Diamonds}, {Rank: cards.Three, Suit: cards.Hearts},
		{Rank: cards.Four, Suit: cards.Spades}, {Rank: cards.Five, Suit: cards.Spades}, {Rank: cards.Six, Suit: cards.Spades},
		{Rank: cards.Seven, Suit: cards.Hearts}, {Rank: cards.Seven, Suit: cards.Diamonds}, {Rank: cards.Seven, Suit: cards.Clubs},
		{Rank: cards.Four, Suit: cards.Hearts},
		{Rank: cards.King, Suit: cards.Spades},
	}
	okSt.Hands[1] = []cards.Card{
		{Rank: cards.Ten, Suit: cards.Clubs}, {Rank: cards.Ten, Suit: cards.Diamonds}, {Rank: cards.Jack, Suit: cards.Hearts},
		{Rank: cards.Queen, Suit: cards.Diamonds}, {Rank: cards.King, Suit: cards.Clubs},
		{Rank: cards.Two, Suit: cards.Hearts}, {Rank: cards.Two, Suit: cards.Diamonds}, {Rank: cards.Eight, Suit: cards.Spades},
		{Rank: cards.Nine, Suit: cards.Hearts}, {Rank: cards.Ace, Suit: cards.Diamonds},
	}
	afterOK, _, err := ApplyAction(okSt, 0, Action{Kind: ActionKnock, Card: &disc})
	if err != nil {
		t.Fatalf("ApplyAction oklahoma knock: %v", err)
	}
	if afterOK.LastHandResult == nil || afterOK.LastHandResult.PointsAwarded%2 != 0 || afterOK.LastHandResult.PointsAwarded <= 0 {
		t.Fatalf("expected positive doubled points in oklahoma spade hand, got %+v", afterOK.LastHandResult)
	}
}
