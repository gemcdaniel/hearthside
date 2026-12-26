package spades

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestAuditRegressionsFailedNilScoringNilsMadeAndBot(t *testing.T) {
	st, err := NewGame(505, testSeats(), Options{TargetScore: 500})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.RNGState > cards.MaxSafeJSRNGState {
		t.Fatalf("RNGState exceeds JS safe int: %d", st.RNGState)
	}

	// Wrong-seat bot call during bidding must error.
	cfg, _ := cards.NewBotConfig(cards.CharZorp, cards.DifficultyMedium)
	if _, err := ComputeBotAction(st, (st.ActiveSeatIndex+1)%4, cfg); err == nil {
		t.Fatalf("expected bot error for non-active seat during bidding")
	}

	// Failed Nil tricks must NOT add +failedNilTricks to ContractPoints when partner is Set.
	st.Phase = PhasePlaying
	st.TrickNumber = handSize
	st.SpadesBroken = true
	st.Bids = [4]int{0, 2, 5, 2}
	st.TricksWon = [4]int{2, 4, 3, 3}
	st.TeamBags = [2]int{0, 0}
	st.TeamScores = [2]int{0, 0}
	st.CurrentTrick = Trick{
		LeadSeat: 1,
		LeadSuit: cards.Clubs,
		Cards: []TrickPlay{
			{Seat: 1, Card: cards.Card{Rank: cards.Ace, Suit: cards.Clubs}},
			{Seat: 2, Card: cards.Card{Rank: cards.Two, Suit: cards.Clubs}},
			{Seat: 3, Card: cards.Card{Rank: cards.Three, Suit: cards.Clubs}},
		},
		WinnerSeat: -1,
	}
	st.Hands = [][]cards.Card{{{Rank: cards.Four, Suit: cards.Clubs}}, {}, {}, {}}
	st.ActiveSeatIndex = 0
	after, _, err := ApplyAction(st, 0, Action{Kind: ActionPlayCard, Card: &cards.Card{Rank: cards.Four, Suit: cards.Clubs}})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	b0 := after.LastHandBreakdown[0]
	if !b0.Set || b0.ContractPoints != -50 || b0.NilBonus != -100 || b0.BagsGained != 2 || b0.TotalDelta != -150 {
		t.Fatalf("expected Set (-50) + failed Nil (-100) + 2 bags = -150 total, got %+v", b0)
	}

	// Successful Nil increments cumulative NilsMade in Summary.
	nm := st.Clone()
	nm.Bids = [4]int{0, 2, 4, 2}
	nm.TricksWon = [4]int{0, 4, 4, 4}
	nm.CurrentTrick = Trick{
		LeadSeat: 1,
		LeadSuit: cards.Clubs,
		Cards: []TrickPlay{
			{Seat: 1, Card: cards.Card{Rank: cards.Ace, Suit: cards.Clubs}},
			{Seat: 2, Card: cards.Card{Rank: cards.Two, Suit: cards.Clubs}},
			{Seat: 3, Card: cards.Card{Rank: cards.Three, Suit: cards.Clubs}},
		},
		WinnerSeat: -1,
	}
	nm.Hands = [][]cards.Card{{{Rank: cards.Four, Suit: cards.Clubs}}, {}, {}, {}}
	nm.ActiveSeatIndex = 0
	afterNM, _, err := ApplyAction(nm, 0, Action{Kind: ActionPlayCard, Card: &cards.Card{Rank: cards.Four, Suit: cards.Clubs}})
	if err != nil {
		t.Fatalf("ApplyAction nil made: %v", err)
	}
	if Summary(afterNM).NilsMade[0] != 1 {
		t.Fatalf("expected NilsMade[0]=1, got %v", Summary(afterNM).NilsMade)
	}

	// highestCardUnder sloughs highest off-suit card when void.
	slough := highestCardUnder([]cards.Card{
		{Rank: cards.Two, Suit: cards.Diamonds},
		{Rank: cards.Ace, Suit: cards.Hearts},
		{Rank: cards.King, Suit: cards.Diamonds},
	}, cards.Clubs, 25)
	if slough.Rank != cards.Ace {
		t.Fatalf("expected Nil bot to slough Ace when void, got %s", slough)
	}
}
