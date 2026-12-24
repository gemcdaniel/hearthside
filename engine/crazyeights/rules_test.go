package crazyeights

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestCrazyEightsMultiRoundMatch(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatCPU, CharacterID: cards.CharZorp, DisplayName: "Zorp", Difficulty: cards.DifficultyEasy},
	}

	st, err := NewGame(42, seats, GameOptions{TargetScore: 100})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.TargetScore != 100 || st.Phase != PhasePlaying || st.HandNumber != 1 {
		t.Fatalf("unexpected initial multi-round state: target=%d phase=%s hand=%d", st.TargetScore, st.Phase, st.HandNumber)
	}

	// Force seat 0 to win hand 1 with a single playable card against seat 1's 8+K (60 pts).
	st.Hands[0] = []cards.Card{{Rank: cards.Seven, Suit: cards.Hearts}}
	st.Hands[1] = []cards.Card{
		{Rank: cards.Eight, Suit: cards.Clubs},
		{Rank: cards.King, Suit: cards.Spades},
	}
	st.Discard = []cards.Card{{Rank: cards.Two, Suit: cards.Hearts}}
	st.ActiveSuit = cards.Hearts
	st.ActiveSeatIndex = 0

	next, _, err := ApplyAction(st, 0, Action{Kind: ActionPlayCard, Card: st.Hands[0][0]})
	if err != nil {
		t.Fatalf("ApplyAction win hand 1: %v", err)
	}
	if next.Phase != PhaseHandSummary || next.Status != StatusPlaying {
		t.Fatalf("expected hand_summary/playing after hand 1, got %s/%s", next.Phase, next.Status)
	}
	if next.TotalScores[0] != 60 || next.HandPointsAwarded != 60 || next.LastHandWinnerSeat != 0 {
		t.Fatalf("expected 60 pts to seat 0, got total=%v awarded=%d winner=%d", next.TotalScores, next.HandPointsAwarded, next.LastHandWinnerSeat)
	}
	if !next.CanSeatAct(0) {
		t.Fatalf("expected human seat 0 to be able to send next_hand during hand_summary")
	}

	// Advance to hand 2.
	h2, _, err := ApplyAction(next, 0, Action{Kind: ActionNextHand})
	if err != nil {
		t.Fatalf("ApplyAction next_hand: %v", err)
	}
	if h2.Phase != PhasePlaying || h2.HandNumber != 2 || h2.TotalScores[0] != 60 {
		t.Fatalf("unexpected hand 2 state: phase=%s hand=%d total=%v", h2.Phase, h2.HandNumber, h2.TotalScores)
	}

	// Force seat 0 to win hand 2 with >= 40 pts to cross targetScore 100.
	h2.Hands[0] = []cards.Card{{Rank: cards.Three, Suit: cards.Clubs}}
	h2.Hands[1] = []cards.Card{{Rank: cards.Eight, Suit: cards.Diamonds}}
	h2.Discard = []cards.Card{{Rank: cards.Four, Suit: cards.Clubs}}
	h2.ActiveSuit = cards.Clubs
	h2.ActiveSeatIndex = 0

	fin, _, err := ApplyAction(h2, 0, Action{Kind: ActionPlayCard, Card: h2.Hands[0][0]})
	if err != nil {
		t.Fatalf("ApplyAction win match: %v", err)
	}
	if fin.Phase != PhaseFinished || fin.Status != StatusFinished {
		t.Fatalf("expected finished match, got %s/%s", fin.Phase, fin.Status)
	}
	if fin.TotalScores[0] != 110 || fin.WinnerSeat != 0 {
		t.Fatalf("expected seat 0 match win with 110 pts, got total=%v winner=%d", fin.TotalScores, fin.WinnerSeat)
	}
}

func TestCrazyEightsSingleHandDefault(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatCPU, CharacterID: cards.CharPip, DisplayName: "Pip", Difficulty: cards.DifficultyEasy},
	}
	st, err := NewGame(7, seats, GameOptions{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.TargetScore != 0 {
		t.Fatalf("expected default targetScore 0 (single hand), got %d", st.TargetScore)
	}
}
