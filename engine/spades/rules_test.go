package spades

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestSpadesBagPenaltyOffAndBlindNil(t *testing.T) {
	bagOff := false
	st, err := NewGame(33, testSeats(), Options{
		TargetScore:       500,
		BagPenaltyEnabled: &bagOff,
		BlindNilEnabled:   true,
	})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.BagPenaltyEnabled || !st.BlindNilEnabled {
		t.Fatalf("unexpected opts: bagPenalty=%v blindNil=%v", st.BagPenaltyEnabled, st.BlindNilEnabled)
	}

	// Bag penalty OFF: crossing 10 bags must NOT deduct 100 points.
	st.Phase = PhasePlaying
	st.TrickNumber = handSize
	st.SpadesBroken = true
	st.Bids = [4]int{1, 1, 1, 1}
	st.TricksWon = [4]int{6, 1, 5, 0}
	st.TeamBags = [2]int{2, 0}
	st.TeamScores = [2]int{100, 100}
	st.CurrentTrick = Trick{
		LeadSeat: 0,
		LeadSuit: cards.Clubs,
		Cards: []TrickPlay{
			{Seat: 0, Card: cards.Card{Rank: cards.Ace, Suit: cards.Clubs}},
			{Seat: 1, Card: cards.Card{Rank: cards.Two, Suit: cards.Clubs}},
			{Seat: 2, Card: cards.Card{Rank: cards.Three, Suit: cards.Clubs}},
		},
		WinnerSeat: -1,
	}
	st.Hands = [][]cards.Card{{}, {}, {}, {{Rank: cards.Four, Suit: cards.Clubs}}}
	st.ActiveSeatIndex = 3

	afterBag, _, err := ApplyAction(st, 3, Action{Kind: ActionPlayCard, Card: &cards.Card{Rank: cards.Four, Suit: cards.Clubs}})
	if err != nil {
		t.Fatalf("ApplyAction bag trick: %v", err)
	}
	if afterBag.LastHandBreakdown[0].BagPenalty != 0 {
		t.Fatalf("expected 0 bag penalty when disabled, got %d", afterBag.LastHandBreakdown[0].BagPenalty)
	}

	// Blind Nil: allowed only when trailing by >= 100 points.
	bn, err := NewGame(44, testSeats(), Options{BlindNilEnabled: true})
	if err != nil {
		t.Fatalf("NewGame bn: %v", err)
	}
	bn.TeamScores = [2]int{0, 150}
	bn.ActiveSeatIndex = 0
	if !SnapshotForSeat(bn, 0).CanBidBlindNil {
		t.Fatalf("expected CanBidBlindNil=true when trailing by 150")
	}
	if _, _, err := ApplyAction(bn, 0, Action{Kind: ActionBidBlindNil}); err != nil {
		t.Fatalf("ApplyAction bid_blind_nil: %v", err)
	}

	// Reject Blind Nil when not trailing by 100.
	bn2, _ := NewGame(45, testSeats(), Options{BlindNilEnabled: true})
	bn2.TeamScores = [2]int{100, 150}
	bn2.ActiveSeatIndex = 0
	if _, _, err := ApplyAction(bn2, 0, Action{Kind: ActionBidBlindNil}); err == nil {
		t.Fatalf("expected bid_blind_nil to fail when trailing by only 50")
	}

	// Verify Blind Nil scores +200 when taking 0 tricks.
	bn3, _ := NewGame(46, testSeats(), Options{BlindNilEnabled: true, TargetScore: 500})
	bn3.Phase = PhasePlaying
	bn3.TrickNumber = handSize
	bn3.SpadesBroken = true
	bn3.Bids = [4]int{0, 2, 2, 2}
	bn3.BlindNilSeats = [4]bool{true, false, false, false}
	bn3.TricksWon = [4]int{0, 2, 2, 8}
	bn3.CurrentTrick = Trick{
		LeadSeat: 1,
		LeadSuit: cards.Diamonds,
		Cards: []TrickPlay{
			{Seat: 1, Card: cards.Card{Rank: cards.Ace, Suit: cards.Diamonds}},
			{Seat: 2, Card: cards.Card{Rank: cards.Two, Suit: cards.Diamonds}},
			{Seat: 3, Card: cards.Card{Rank: cards.Three, Suit: cards.Diamonds}},
		},
		WinnerSeat: -1,
	}
	bn3.Hands = [][]cards.Card{{{Rank: cards.Four, Suit: cards.Diamonds}}, {}, {}, {}}
	bn3.ActiveSeatIndex = 0
	afterBN, _, err := ApplyAction(bn3, 0, Action{Kind: ActionPlayCard, Card: &cards.Card{Rank: cards.Four, Suit: cards.Diamonds}})
	if err != nil {
		t.Fatalf("ApplyAction blind nil finish: %v", err)
	}
	if afterBN.LastHandBreakdown[0].NilBonus != blindNilPts {
		t.Fatalf("expected +%d blind nil bonus, got %d", blindNilPts, afterBN.LastHandBreakdown[0].NilBonus)
	}
}
