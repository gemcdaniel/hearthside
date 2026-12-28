package rummy500

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func c(code string) cards.Card {
	card, err := cards.ParseCard(code)
	if err != nil {
		panic(err)
	}
	return card
}

func TestValidateMeldAceHighLowAndJokers(t *testing.T) {
	// Ace-low run A-2-3
	if kind, _, ok := ValidateMeld([]cards.Card{c("AH"), c("2H"), c("3H")}); !ok || kind != MeldRun {
		t.Fatalf("expected A-2-3 valid run, got kind=%s ok=%v", kind, ok)
	}
	// Ace-high run Q-K-A
	if kind, _, ok := ValidateMeld([]cards.Card{c("QH"), c("KH"), c("AH")}); !ok || kind != MeldRun {
		t.Fatalf("expected Q-K-A valid run, got kind=%s ok=%v", kind, ok)
	}
	// Wrap K-A-2 MUST fail
	if _, _, ok := ValidateMeld([]cards.Card{c("KH"), c("AH"), c("2H")}); ok {
		t.Fatal("wrap-around K-A-2 must be rejected")
	}
	// Joker filling run gap: 4S, JKR, 6S
	if kind, _, ok := ValidateMeld([]cards.Card{c("4S"), c("JKR"), c("6S")}); !ok || kind != MeldRun {
		t.Fatalf("expected Joker-gap run valid, got kind=%s ok=%v", kind, ok)
	}
	// Joker in set: 9C, 9D, JKB
	if kind, _, ok := ValidateMeld([]cards.Card{c("9C"), c("9D"), c("JKB")}); !ok || kind != MeldSet {
		t.Fatalf("expected Joker set valid, got kind=%s ok=%v", kind, ok)
	}
}

func TestBuriedDiscardEnforcementAndLayoff(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "A"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "B"},
	}
	g, err := NewGame(10, seats, Options{TargetScore: 500, IncludeJokers: true})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	g.Phase = PhaseDraw
	g.Turn = 0
	g.Hands[0] = []cards.Card{c("7H"), c("7D"), c("2C")}
	g.DiscardPile = []cards.Card{c("7S"), c("9C")} // 7S buried under 9C
	g.TableMelds = []Meld{{ID: "m1", OwnerSeat: 1, Kind: MeldRun, Cards: []cards.Card{c("3C"), c("4C"), c("5C")}}}

	idx := 0
	next, events, err := ApplyAction(g, 0, Action{Type: ActionDrawDiscard, DiscardIndex: &idx})
	if err != nil {
		t.Fatalf("buried pickup should succeed when meldable: %v", err)
	}
	if next.MustMeldCard == nil || *next.MustMeldCard != c("7S") {
		t.Fatalf("expected MustMeldCard=7S, got %v", next.MustMeldCard)
	}
	hasBuriedEvent := false
	for _, ev := range events {
		if ev == cards.EventBuriedPickup {
			hasBuriedEvent = true
		}
	}
	if !hasBuriedEvent {
		t.Fatalf("expected buried_pickup event, got %v", events)
	}

	// Must NOT allow discarding before melding 7S.
	badDisc := c("9C")
	if _, _, err := ApplyAction(next, 0, Action{Type: ActionDiscard, Card: &badDisc}); err == nil {
		t.Fatal("expected discard to be rejected while MustMeldCard is still set")
	}

	// Meld 7S-7H-7D clears MustMeldCard.
	next2, _, err := ApplyAction(next, 0, Action{Type: ActionMeld, Cards: []cards.Card{c("7S"), c("7H"), c("7D")}})
	if err != nil {
		t.Fatalf("meld 7s failed: %v", err)
	}
	if next2.MustMeldCard != nil {
		t.Fatal("expected MustMeldCard cleared after melding 7S")
	}

	// Layoff onto opponent's run (2C onto 3C-4C-5C).
	lo := c("2C")
	next3, _, err := ApplyAction(next2, 0, Action{Type: ActionLayoff, Card: &lo, MeldID: "m1"})
	if err != nil {
		t.Fatalf("layoff 2C onto opponent meld failed: %v", err)
	}
	if next3.MeldedPoints[0] != 20 {
		t.Fatalf("expected 15 (three 7s) + 5 (2C) = 20 pts, got %d", next3.MeldedPoints[0])
	}
}

func TestNegativeDeadwoodRummyBonusAndTieDetection(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "A"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "B"},
	}
	g, _ := NewGame(5, seats, Options{TargetScore: 250, RummyBonus: true, rummySet: true})
	g.Phase = PhaseMeldAndLayoff
	g.Turn = 0
	g.StartTurnMelded = false
	g.MeldedThisTurn = false
	g.Hands[0] = []cards.Card{c("AH"), c("AD"), c("AS")} // 45 pts -> 90 w/ Rummy bonus!
	g.Hands[1] = []cards.Card{c("KH"), c("QD")}          // -20 deadwood
	g.Scores = []int{160, 270}                           // After hand: A = 250, B = 250 -> TIE!

	next, events, err := ApplyAction(g, 0, Action{Type: ActionMeld, Cards: []cards.Card{c("AH"), c("AD"), c("AS")}})
	if err != nil {
		t.Fatalf("rummy out meld failed: %v", err)
	}
	if next.Phase != PhaseFinished || !next.IsTie || len(next.WinnerSeats) != 2 {
		t.Fatalf("expected Tie at 250 each, got phase=%s tie=%v winners=%v scores=%v", next.Phase, next.IsTie, next.WinnerSeats, next.Scores)
	}
	hasRummy := false
	for _, ev := range events {
		if ev == cards.EventRummyOut {
			hasRummy = true
		}
	}
	if !hasRummy {
		t.Fatalf("expected rummy_out event, got %v", events)
	}
}

func TestFullSimulatedMatches2to4PlayersAndSecrecy(t *testing.T) {
	for _, n := range []int{2, 3, 4} {
		seats := make([]cards.Seat, n)
		for i := 0; i < n; i++ {
			seats[i] = cards.Seat{
				Index:       i,
				Kind:        cards.SeatCPU,
				DisplayName: "Bot",
				CharacterID: cards.CharMaya,
				Difficulty:  cards.DifficultyHard,
			}
		}
		g, err := NewGame(uint64(200+n), seats, Options{TargetScore: 250, IncludeJokers: n == 3})
		if err != nil {
			t.Fatalf("%dp NewGame: %v", n, err)
		}

		// Verify hidden hand secrecy.
		snap0 := SnapshotForSeat(g, 0)
		for _, opp := range g.Hands[1] {
			if cards.HasCard(snap0.MyHand, opp) {
				t.Fatalf("%dp leaked opponent card %s", n, opp)
			}
		}

		steps := 0
		for g.Phase != PhaseFinished && steps < 4000 {
			steps++
			act, botErr := ComputeBotAction(g, g.Turn, cards.BotConfig{Difficulty: cards.DifficultyHard})
			if botErr != nil {
				t.Fatalf("%dp step %d ComputeBotAction: %v", n, steps, botErr)
			}
			next, _, actErr := ApplyAction(g, g.Turn, act)
			if actErr != nil {
				t.Fatalf("%dp step %d ApplyAction(%+v): %v", n, steps, act, actErr)
			}
			g = next
		}
		if g.Phase != PhaseFinished {
			t.Fatalf("%dp match did not finish within %d steps (scores=%v)", n, steps, g.Scores)
		}
	}
}
