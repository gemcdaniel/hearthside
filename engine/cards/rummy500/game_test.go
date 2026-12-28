package rummy500

import (
	"encoding/json"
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

func TestOptionsUnmarshalPreservesExplicitRummyBonusFalse(t *testing.T) {
	var opts Options
	if err := json.Unmarshal([]byte(`{"rummyBonus":false}`), &opts); err != nil {
		t.Fatalf("unmarshal failed: %v", err)
	}
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "A"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "B"},
	}
	g, err := NewGame(42, seats, opts)
	if err != nil {
		t.Fatalf("NewGame failed: %v", err)
	}
	if g.Options.RummyBonus {
		t.Fatal("expected explicit rummyBonus: false to be preserved")
	}

	var optsDefault Options
	if err := json.Unmarshal([]byte(`{"targetScore":250}`), &optsDefault); err != nil {
		t.Fatalf("unmarshal default failed: %v", err)
	}
	gDef, err := NewGame(42, seats, optsDefault)
	if err != nil {
		t.Fatalf("NewGame default failed: %v", err)
	}
	if !gDef.Options.RummyBonus {
		t.Fatal("expected omitted rummyBonus to default to true")
	}
}

func TestMustMeldCardPreventsSoftlockOnMeldAndLayoff(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "A"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "B"},
	}
	g, err := NewGame(7, seats, Options{TargetScore: 500})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	g.Phase = PhaseDraw
	g.Turn = 0
	// 5H can only meld as 5H-6H-7H; melding 7H-7D-7C first would softlock 5H.
	g.Hands[0] = []cards.Card{c("6H"), c("7H"), c("7D"), c("7C"), c("2S")}
	g.DiscardPile = []cards.Card{c("5H")}
	g.TableMelds = nil

	idx := 0
	next, _, err := ApplyAction(g, 0, Action{Type: ActionDrawDiscard, DiscardIndex: &idx})
	if err != nil {
		t.Fatalf("pickup 5H failed: %v", err)
	}
	if _, _, err := ApplyAction(next, 0, Action{Type: ActionMeld, Cards: []cards.Card{c("7H"), c("7D"), c("7C")}}); err == nil {
		t.Fatal("expected melding 7H-7D-7C to be rejected when it softlocks MustMeldCard 5H")
	}
	next2, _, err := ApplyAction(next, 0, Action{Type: ActionMeld, Cards: []cards.Card{c("5H"), c("6H"), c("7H")}})
	if err != nil {
		t.Fatalf("melding 5H-6H-7H should succeed: %v", err)
	}
	if next2.MustMeldCard != nil {
		t.Fatal("expected MustMeldCard cleared after melding 5H")
	}
}

func TestBotMustMeldFallbackWithTwoJokers(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatCPU, DisplayName: "Bot", CharacterID: cards.CharMaya, Difficulty: cards.DifficultyHard},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "B"},
	}
	g, err := NewGame(9, seats, Options{TargetScore: 500, IncludeJokers: true})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	jkr := c("JKR")
	g.Phase = PhaseMeldAndLayoff
	g.Turn = 0
	g.Hands[0] = []cards.Card{jkr, c("JKB"), c("5H"), c("9C")}
	g.MustMeldCard = &jkr
	g.TableMelds = nil

	act, err := ComputeBotAction(g, 0, cards.BotConfig{Difficulty: cards.DifficultyHard})
	if err != nil {
		t.Fatalf("ComputeBotAction failed: %v", err)
	}
	if act.Type != ActionMeld || !cards.HasCard(act.Cards, jkr) {
		t.Fatalf("expected ActionMeld containing JKR, got %+v", act)
	}
	next, _, err := ApplyAction(g, 0, act)
	if err != nil {
		t.Fatalf("ApplyAction(%+v) failed: %v", act, err)
	}
	if next.MustMeldCard != nil {
		t.Fatal("expected MustMeldCard cleared after bot melded JKR")
	}
}

func TestReject14CardJokerRunsAndLayoffs(t *testing.T) {
	// 2H..KH, AH + JKR = 14 cards (dual-Ace / invalid).
	high14 := []cards.Card{
		c("2H"), c("3H"), c("4H"), c("5H"), c("6H"), c("7H"),
		c("8H"), c("9H"), c("10H"), c("JH"), c("QH"), c("KH"), c("AH"), c("JKR"),
	}
	if _, _, ok := ValidateMeld(high14); ok {
		t.Fatal("14-card [2H..AH, JKR] run must be rejected")
	}
	// AH, 2H..KH + JKR = 14 cards (Ace-low + Joker at 14).
	low14 := []cards.Card{
		c("AH"), c("2H"), c("3H"), c("4H"), c("5H"), c("6H"),
		c("7H"), c("8H"), c("9H"), c("10H"), c("JH"), c("QH"), c("KH"), c("JKR"),
	}
	if _, _, ok := ValidateMeld(low14); ok {
		t.Fatal("14-card [AH..KH, JKR] run must be rejected")
	}
	// Laying off JKB onto a 13-card [2H..KH, JKR] run must be rejected.
	run13 := Meld{
		ID:    "m1",
		Kind:  MeldRun,
		Cards: []cards.Card{c("2H"), c("3H"), c("4H"), c("5H"), c("6H"), c("7H"), c("8H"), c("9H"), c("10H"), c("JH"), c("QH"), c("KH"), c("JKR")},
	}
	if _, ok := CanLayoff(run13, c("JKB")); ok {
		t.Fatal("laying off Joker onto 13-card run must be rejected")
	}
}

func TestStockExhaustionTerminatesAfterOneReshuffle(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatCPU, DisplayName: "Bot0", CharacterID: cards.CharMaya, Difficulty: cards.DifficultyEasy},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "Bot1", CharacterID: cards.CharZorp, Difficulty: cards.DifficultyEasy},
	}
	g, err := NewGame(42, seats, Options{TargetScore: 500})
	if err != nil {
		t.Fatal(err)
	}
	steps := 0
	for g.Phase == PhaseDraw || g.Phase == PhaseMeldAndLayoff {
		steps++
		if steps > 500 {
			t.Fatalf("stock exhaustion infinite reshuffle loop detected (stock=%d discard=%d reshuffled=%v)", len(g.Stock), len(g.DiscardPile), g.StockReshuffled)
		}
		act, botErr := ComputeBotAction(g, g.Turn, cards.BotConfig{Difficulty: cards.DifficultyEasy})
		if botErr != nil {
			t.Fatalf("step %d bot error: %v", steps, botErr)
		}
		next, _, actErr := ApplyAction(g, g.Turn, act)
		if actErr != nil {
			t.Fatalf("step %d apply error: %v", steps, actErr)
		}
		g = next
	}
	if g.Phase != PhaseHandSummary && g.Phase != PhaseFinished {
		t.Fatalf("expected hand to finish cleanly, got phase=%s", g.Phase)
	}
}

func TestDeckConservation52And54Cards(t *testing.T) {
	for _, includeJokers := range []bool{false, true} {
		want := 52
		if includeJokers {
			want = 54
		}
		seats := []cards.Seat{
			{Index: 0, Kind: cards.SeatCPU, DisplayName: "B0", CharacterID: cards.CharMaya, Difficulty: cards.DifficultyHard},
			{Index: 1, Kind: cards.SeatCPU, DisplayName: "B1", CharacterID: cards.CharZorp, Difficulty: cards.DifficultyHard},
		}
		g, err := NewGame(123, seats, Options{TargetScore: 250, IncludeJokers: includeJokers})
		if err != nil {
			t.Fatal(err)
		}
		check := func(step int, st *GameState) {
			t.Helper()
			seen := make(map[cards.Card]bool, want)
			add := func(cs []cards.Card) {
				for _, card := range cs {
					if seen[card] {
						t.Fatalf("jokers=%v step=%d duplicate card %s", includeJokers, step, card)
					}
					seen[card] = true
				}
			}
			for _, h := range st.Hands {
				add(h)
			}
			add(st.Stock)
			add(st.DiscardPile)
			for _, m := range st.TableMelds {
				add(m.Cards)
			}
			if len(seen) != want {
				t.Fatalf("jokers=%v step=%d expected %d cards, got %d", includeJokers, step, want, len(seen))
			}
		}
		check(0, g)
		for step := 1; step <= 200 && g.Phase != PhaseFinished; step++ {
			act, err := ComputeBotAction(g, g.Turn, cards.BotConfig{Difficulty: cards.DifficultyHard})
			if err != nil {
				t.Fatal(err)
			}
			g, _, err = ApplyAction(g, g.Turn, act)
			if err != nil {
				t.Fatal(err)
			}
			check(step, g)
		}
	}
}

func TestBuriedLayoffAndInvalidLayoffsAndDuplicateMelds(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "A"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "B"},
	}
	g, _ := NewGame(11, seats, Options{TargetScore: 500})
	g.Phase = PhaseDraw
	g.Turn = 0
	g.Hands[0] = []cards.Card{c("2C"), c("9H")}
	g.DiscardPile = []cards.Card{c("6C"), c("KD")} // 6C buried, can lay off onto m1
	g.TableMelds = []Meld{
		{ID: "m1", OwnerSeat: 1, Kind: MeldRun, Cards: []cards.Card{c("3C"), c("4C"), c("5C")}},
		{ID: "m2", OwnerSeat: 1, Kind: MeldSet, Cards: []cards.Card{c("8C"), c("8D"), c("8H"), c("8S")}},
	}
	idx := 0
	g, _, err := ApplyAction(g, 0, Action{Type: ActionDrawDiscard, DiscardIndex: &idx})
	if err != nil {
		t.Fatalf("buried draw_discard: %v", err)
	}
	sixC := c("6C")
	if _, _, err := ApplyAction(g, 0, Action{Type: ActionDiscard, Card: &sixC}); err == nil {
		t.Fatal("cannot discard MustMeldCard itself")
	}
	g, _, err = ApplyAction(g, 0, Action{Type: ActionLayoff, Card: &sixC, MeldID: "m1"})
	if err != nil || g.MustMeldCard != nil {
		t.Fatalf("expected layoff to satisfy MustMeldCard: err=%v must=%v", err, g.MustMeldCard)
	}
	// Invalid layoffs: 5th card on 4-card set, bad meldId, unowned card.
	eightS := c("8S")
	if _, ok := CanLayoff(g.TableMelds[1], eightS); ok {
		t.Fatal("5th card on 4-card set must fail")
	}
	nineH := c("9H")
	if _, _, err := ApplyAction(g, 0, Action{Type: ActionLayoff, Card: &nineH, MeldID: "nonexistent"}); err == nil {
		t.Fatal("unknown meldId must fail")
	}
	// Duplicate cards in ActionMeld rejected.
	if _, _, err := ApplyAction(g, 0, Action{Type: ActionMeld, Cards: []cards.Card{nineH, nineH, nineH}}); err == nil {
		t.Fatal("duplicate cards in meld must fail")
	}
}

func TestGoingOutByLastCardLayoffAndDiscardNoRummyBonus(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "A"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "B"},
	}
	g, _ := NewGame(12, seats, Options{TargetScore: 500, RummyBonus: true, rummySet: true})
	g.Phase = PhaseMeldAndLayoff
	g.Turn = 0
	g.StartTurnMelded = true
	g.MeldedThisTurn = true
	g.MeldedPoints = []int{40, 0}
	g.Hands = [][]cards.Card{{c("6C")}, {c("2D")}}
	g.TableMelds = []Meld{{ID: "m1", OwnerSeat: 1, Kind: MeldRun, Cards: []cards.Card{c("3C"), c("4C"), c("5C")}}}
	sixC := c("6C")
	next, _, err := ApplyAction(g, 0, Action{Type: ActionLayoff, Card: &sixC, MeldID: "m1"})
	if err != nil {
		t.Fatalf("last-card layoff: %v", err)
	}
	if next.Phase != PhaseHandSummary || next.Scores[0] != 45 {
		t.Fatalf("expected 45 pts without Rummy bonus (StartTurnMelded=true), got phase=%s scores=%v", next.Phase, next.Scores)
	}
}

func TestDeterministicBotAndMalformedWASMSafety(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatCPU, DisplayName: "Bot", CharacterID: cards.CharMaya, Difficulty: cards.DifficultyHard},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "B"},
	}
	g, _ := NewGame(13, seats, Options{TargetScore: 500})
	g.Phase = PhaseMeldAndLayoff
	g.Turn = 0
	g.Hands[0] = []cards.Card{c("2C"), c("2D"), c("2H"), c("3C"), c("3D"), c("3H"), c("9S")}

	first, err := ComputeBotAction(g, 0, cards.BotConfig{Difficulty: cards.DifficultyHard})
	if err != nil {
		t.Fatal(err)
	}
	firstRaw, _ := json.Marshal(first)
	for i := 0; i < 20; i++ {
		got, err := ComputeBotAction(g, 0, cards.BotConfig{Difficulty: cards.DifficultyHard})
		if err != nil {
			t.Fatal(err)
		}
		gotRaw, _ := json.Marshal(got)
		if string(gotRaw) != string(firstRaw) {
			t.Fatalf("non-deterministic bot action on iter %d: %s vs %s", i, gotRaw, firstRaw)
		}
	}

	// Empty-hand bot & Summary(nil) & malformed JSON must never panic.
	g.Hands[0] = nil
	if _, err := ComputeBotAction(g, 0, cards.BotConfig{Difficulty: cards.DifficultyHard}); err == nil {
		t.Fatal("expected error for empty hand bot")
	}
	_ = Summary(nil)
	badJSON := `{"state":{"seats":[{},{}],"phase":"draw","turn":0},"seatIndex":0,"action":{"type":"draw_stock"}}`
	if !json.Valid([]byte(ApplyActionJSON(badJSON))) || !json.Valid([]byte(ComputeBotActionJSON(badJSON))) || !json.Valid([]byte(SnapshotForSeatJSON(badJSON))) {
		t.Fatal("expected valid JSON error responses for malformed state")
	}
}
