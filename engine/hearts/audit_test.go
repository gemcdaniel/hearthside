package hearts

import (
	"encoding/json"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestAuditRegressionsJackSeat0MoonShotsTieAndRNGMask(t *testing.T) {
	st, err := NewGame(303, testSeats(), Options{JackOfDiamonds: true, MoonMode: MoonAddOthers, TargetScore: 50})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.RNGState > cards.MaxSafeJSRNGState {
		t.Fatalf("RNGState exceeds JS safe int: %d", st.RNGState)
	}

	// Seat 0 wins trick 13 containing J♦ and completes Shoot the Moon.
	st.Phase = PhasePlaying
	st.TrickNumber = handSize
	st.HeartsBroken = true
	st.HandPoints = []int{25, 0, 0, 0}
	st.TotalScores = []int{0, 0, 0, 0}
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
	st.Hands = [][]cards.Card{{}, {}, {}, {{Rank: cards.Three, Suit: cards.Hearts}}}
	st.ActiveSeatIndex = 3

	after, _, err := ApplyAction(st, 3, Action{Kind: ActionPlayCard, Card: &cards.Card{Rank: cards.Three, Suit: cards.Hearts}})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	if after.JackWinnerSeat != 0 {
		t.Fatalf("expected JackWinnerSeat=0, got %d", after.JackWinnerSeat)
	}
	if after.MoonShots[0] != 1 {
		t.Fatalf("expected MoonShots[0]=1, got %v", after.MoonShots)
	}

	// Ensure JackWinnerSeat=0 is preserved in JSON for both GameState and SeatSnapshot.
	snap := SnapshotForSeat(after, 0)
	if snap.JackWinnerSeat != 0 {
		t.Fatalf("expected snapshot JackWinnerSeat=0, got %d", snap.JackWinnerSeat)
	}
	raw, err := json.Marshal(snap)
	if err != nil {
		t.Fatalf("marshal snap: %v", err)
	}
	var decoded map[string]any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("unmarshal snap: %v", err)
	}
	if v, ok := decoded["jackWinnerSeat"]; !ok || int(v.(float64)) != 0 {
		t.Fatalf("expected jackWinnerSeat=0 in JSON, got ok=%v v=%v", ok, v)
	}

	// Verify MoonShots persists in RoundSummary across tie finish.
	after.Phase = PhasePlaying
	after.TrickNumber = handSize
	after.HandPoints = []int{0, 0, 0, 0}
	after.TotalScores = []int{49, 50, 20, 20}
	after.CurrentTrick = Trick{
		LeadSeat: 0,
		LeadSuit: cards.Clubs,
		Cards: []TrickPlay{
			{Seat: 0, Card: cards.Card{Rank: cards.Ace, Suit: cards.Clubs}},
			{Seat: 1, Card: cards.Card{Rank: cards.Two, Suit: cards.Clubs}},
			{Seat: 2, Card: cards.Card{Rank: cards.Three, Suit: cards.Clubs}},
		},
		WinnerSeat: -1,
	}
	after.Hands = [][]cards.Card{{}, {}, {}, {{Rank: cards.Four, Suit: cards.Hearts}}}
	after.ActiveSeatIndex = 3

	fin, _, err := ApplyAction(after, 3, Action{Kind: ActionPlayCard, Card: &cards.Card{Rank: cards.Four, Suit: cards.Hearts}})
	if err != nil {
		t.Fatalf("finish ApplyAction: %v", err)
	}
	sum := Summary(fin)
	if !sum.IsTie || len(sum.WinnerSeats) != 2 || sum.WinnerSeats[0] != 2 || sum.WinnerSeats[1] != 3 {
		t.Fatalf("expected tie between seats 2 and 3, got %+v", sum)
	}
	if sum.MoonShots[0] != 1 {
		t.Fatalf("expected cumulative MoonShots[0]=1 in summary, got %v", sum.MoonShots)
	}
}
