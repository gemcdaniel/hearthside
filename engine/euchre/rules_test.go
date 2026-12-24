package euchre

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestEuchreFarmersHand(t *testing.T) {
	qualifying := []cards.Card{
		{Rank: cards.Nine, Suit: cards.Clubs},
		{Rank: cards.Nine, Suit: cards.Diamonds},
		{Rank: cards.Ten, Suit: cards.Hearts},
		{Rank: cards.Ten, Suit: cards.Spades},
		{Rank: cards.Nine, Suit: cards.Hearts},
	}
	if !IsFarmersHand(qualifying) {
		t.Fatalf("expected qualifying Farmer's Hand")
	}

	withFace := []cards.Card{
		{Rank: cards.Nine, Suit: cards.Clubs},
		{Rank: cards.Nine, Suit: cards.Diamonds},
		{Rank: cards.Ten, Suit: cards.Hearts},
		{Rank: cards.Jack, Suit: cards.Spades},
		{Rank: cards.Ten, Suit: cards.Clubs},
	}
	if IsFarmersHand(withFace) {
		t.Fatalf("expected hand with Jack not to qualify as Farmer's Hand")
	}

	st, err := NewGame(99, testSeats(), Options{FarmersHand: true})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.Phase = PhaseBidRound1
	st.ActiveSeatIndex = 1
	st.DealerSeat = 0
	st.Hands[1] = qualifying

	snap := SnapshotForSeat(st, 1)
	if !snap.CanCallFarmersHand || !snap.FarmersHand {
		t.Fatalf("expected CanCallFarmersHand=true in snapshot")
	}

	after, _, err := ApplyAction(st, 1, Action{Kind: ActionCallFarmersHand})
	if err != nil {
		t.Fatalf("ApplyAction call_farmers_hand: %v", err)
	}
	if !after.FarmersHandUsed {
		t.Fatalf("expected FarmersHandUsed=true after redeal")
	}
	if after.DealerSeat != 0 || after.Phase != PhaseBidRound1 {
		t.Fatalf("expected same dealer and bid_round_1 after Farmer's Hand redeal, got dealer=%d phase=%s", after.DealerSeat, after.Phase)
	}

	// Second call in same hand must be rejected.
	after.Hands[after.ActiveSeatIndex] = qualifying
	if _, _, err := ApplyAction(after, after.ActiveSeatIndex, Action{Kind: ActionCallFarmersHand}); err == nil {
		t.Fatalf("expected second call_farmers_hand in same hand to fail")
	}
}
