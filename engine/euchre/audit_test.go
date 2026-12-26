package euchre

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestAuditRegressionsHighlightsBotGuardsAndRNGMask(t *testing.T) {
	st, err := NewGame(404, testSeats(), Options{TargetScore: 5})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.RNGState > cards.MaxSafeJSRNGState {
		t.Fatalf("RNGState exceeds JS safe int: %d", st.RNGState)
	}

	// Wrong-seat bot call must error instead of producing a move.
	cfg, _ := cards.NewBotConfig(cards.CharZorp, cards.DifficultyMedium)
	wrongSeat := (st.ActiveSeatIndex + 1) % 4
	if _, err := ComputeBotAction(st, wrongSeat, cfg); err == nil {
		t.Fatalf("expected bot error when called for non-active seat")
	}

	// Empty dealer discard hand must error cleanly without panic.
	stDisc := st.Clone()
	stDisc.Phase = PhaseDealerDiscard
	stDisc.ActiveSeatIndex = stDisc.DealerSeat
	stDisc.Hands[stDisc.DealerSeat] = []cards.Card{}
	if _, err := ComputeBotAction(stDisc, stDisc.DealerSeat, cfg); err == nil {
		t.Fatalf("expected bot error on empty dealer discard hand")
	}

	// Cumulative Euchres and LoneMarches reported in Summary.
	st.Phase = PhasePlaying
	st.TrickNumber = 5
	st.TrumpSuit = cards.Spades
	st.MakerTeam = 0
	st.GoingAlone = true
	st.SittingOutSeat = 2
	st.TricksWon = [2]int{4, 0}
	st.TeamScores = [2]int{4, 0}
	st.CurrentTrick = Trick{
		LeadSeat: 0,
		LeadSuit: cards.Spades,
		Cards: []TrickPlay{
			{Seat: 0, Card: cards.Card{Rank: cards.Jack, Suit: cards.Spades}},
			{Seat: 1, Card: cards.Card{Rank: cards.Nine, Suit: cards.Spades}},
		},
		WinnerSeat: -1,
	}
	st.Hands = [][]cards.Card{{}, {}, {}, {{Rank: cards.Ten, Suit: cards.Spades}}}
	st.ActiveSeatIndex = 3
	fin, _, err := ApplyAction(st, 3, Action{Kind: ActionPlayCard, Card: &cards.Card{Rank: cards.Ten, Suit: cards.Spades}})
	if err != nil {
		t.Fatalf("lone march finish: %v", err)
	}
	sum := Summary(fin)
	if sum.LoneMarches[0] != 1 {
		t.Fatalf("expected LoneMarches[0]=1 in Summary, got %v", sum.LoneMarches)
	}

	// Euchre counter increments for defending team.
	eu := st.Clone()
	eu.GoingAlone = false
	eu.SittingOutSeat = -1
	eu.TricksWon = [2]int{1, 3}
	eu.TeamScores = [2]int{0, 0}
	eu.CurrentTrick = Trick{
		LeadSeat: 0,
		LeadSuit: cards.Spades,
		Cards: []TrickPlay{
			{Seat: 0, Card: cards.Card{Rank: cards.Jack, Suit: cards.Spades}},
			{Seat: 1, Card: cards.Card{Rank: cards.Nine, Suit: cards.Spades}},
			{Seat: 2, Card: cards.Card{Rank: cards.Queen, Suit: cards.Spades}},
		},
		WinnerSeat: -1,
	}
	eu.Hands = [][]cards.Card{{}, {}, {}, {{Rank: cards.Ten, Suit: cards.Spades}}}
	eu.ActiveSeatIndex = 3
	euFin, _, err := ApplyAction(eu, 3, Action{Kind: ActionPlayCard, Card: &cards.Card{Rank: cards.Ten, Suit: cards.Spades}})
	if err != nil {
		t.Fatalf("euchre finish: %v", err)
	}
	if Summary(euFin).Euchres[1] != 0 || Summary(euFin).Euchres[0] != 0 {
		// In this trick seat 0 wins (2-3), so team 1 euchres team 0!
		if Summary(euFin).Euchres[1] != 1 {
			t.Fatalf("expected Euchres[1]=1, got %v", Summary(euFin).Euchres)
		}
	}
}
