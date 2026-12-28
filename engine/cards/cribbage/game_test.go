package cribbage

import (
	"encoding/json"
	"strings"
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

func TestScoreHand29And19(t *testing.T) {
	// Classic 29-point hand: 5C, 5D, 5S, JH + starter 5H.
	hand29 := []cards.Card{c("5C"), c("5D"), c("5S"), c("JH")}
	res29 := ScoreHand(hand29, c("5H"), false)
	if res29.Total != 29 {
		t.Fatalf("29-hand scored %d, want 29 (breakdown: %+v)", res29.Total, res29.Breakdown)
	}

	// Classic 0-point ("19") hand: 4C, 6D, 8S, KH + 2H.
	handZero := []cards.Card{c("4C"), c("6D"), c("8S"), c("KH")}
	resZero := ScoreHand(handZero, c("2H"), false)
	if resZero.Total != 0 {
		t.Fatalf("zero hand scored %d, want 0 (breakdown: %+v)", resZero.Total, resZero.Breakdown)
	}
}

func TestScoreHandDoubleTripleRunAndFlushes(t *testing.T) {
	// Double run of 3: 3C, 3D, 4H, 5S + 9C → 2 runs of 3 (6) + pair (2) + fifteen 3+3+9? (2x) + ...
	// Use 2C, 3D, 3H, 4S + 10C → 2+3+10=15 (2x), 3+3+9? no → 2*15=4, pair=2, 2 runs of 3=6 => 12.
	dr := ScoreHand([]cards.Card{c("2C"), c("3D"), c("3H"), c("4S")}, c("10C"), false)
	if dr.Total != 12 {
		t.Fatalf("double run hand scored %d, want 12 (%+v)", dr.Total, dr.Breakdown)
	}

	// 4-card hand flush counts in hand, NOT in crib; 5-card flush counts in both.
	flush4Hand := ScoreHand([]cards.Card{c("2H"), c("4H"), c("6H"), c("8H")}, c("KS"), false)
	if flush4Hand.Total != 4 {
		t.Fatalf("hand 4-flush scored %d, want 4", flush4Hand.Total)
	}
	flush4Crib := ScoreHand([]cards.Card{c("2H"), c("4H"), c("6H"), c("8H")}, c("KS"), true)
	if flush4Crib.Total != 0 {
		t.Fatalf("crib 4-flush scored %d, want 0", flush4Crib.Total)
	}
	flush5Crib := ScoreHand([]cards.Card{c("2H"), c("4H"), c("6H"), c("8H")}, c("QH"), true)
	if flush5Crib.Total != 5 {
		t.Fatalf("crib 5-flush scored %d, want 5", flush5Crib.Total)
	}
}

func TestScorePeggingPlay(t *testing.T) {
	// Out-of-order run of 4: 4C, 6D, 5H, 7S (count 22)
	runItems := ScorePeggingPlay([]cards.Card{c("4C"), c("6D"), c("5H"), c("7S")}, 22)
	if len(runItems) != 1 || runItems[0].Points != 4 {
		t.Fatalf("expected run of 4 (+4), got %+v", runItems)
	}

	// Pair royal (3 of a kind) hitting 15: 5C, 5D, 5H (count 15) → +2 (15) + +6 (pair royal) = 8.
	prItems := ScorePeggingPlay([]cards.Card{c("5C"), c("5D"), c("5H")}, 15)
	pts := 0
	for _, it := range prItems {
		pts += it.Points
	}
	if pts != 8 {
		t.Fatalf("expected 8 pts (15 + pair royal), got %d (%+v)", pts, prItems)
	}

	// Double pair royal (4 of a kind): 2C,2D,2H,2S (count 8) → +12.
	dpr := ScorePeggingPlay([]cards.Card{c("2C"), c("2D"), c("2H"), c("2S")}, 8)
	if len(dpr) != 1 || dpr[0].Points != 12 {
		t.Fatalf("expected +12 double pair royal, got %+v", dpr)
	}

	// 31 exact
	hit31 := ScorePeggingPlay([]cards.Card{c("KC"), c("QD"), c("AH"), c("10S")}, 31)
	if len(hit31) != 1 || hit31[0].Points != 2 {
		t.Fatalf("expected +2 for 31, got %+v", hit31)
	}
}

func TestImmediateWinMidPeggingAndSkunk(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatCPU, DisplayName: "Zorp", CharacterID: cards.CharZorp, Difficulty: cards.DifficultyHard},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "Pip", CharacterID: cards.CharPip, Difficulty: cards.DifficultyMedium},
	}
	g, err := NewGame(42, seats, Options{TargetScore: 121})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	// Jump straight to pegging at 120 vs 55 (Double Skunk).
	g.Phase = PhasePegging
	g.Turn = 0
	g.Scores = []int{120, 55}
	g.PegHands = [][]cards.Card{{c("5C")}, {c("2D")}}
	g.PegSeq = []cards.Card{c("10H")}
	g.PegCount = 10
	g.Passed = []bool{false, false}

	cardToPlay := c("5C")
	next, events, err := ApplyAction(g, 0, Action{Type: ActionPlayCard, Card: &cardToPlay})
	if err != nil {
		t.Fatalf("ApplyAction play 15 to win: %v", err)
	}
	if next.Phase != PhaseFinished || next.WinnerLane != 0 || next.Scores[0] != 121 {
		t.Fatalf("expected immediate win at 121, got phase=%s winner=%d scores=%v", next.Phase, next.WinnerLane, next.Scores)
	}
	if !next.Skunk || !next.DoubleSkunk {
		t.Fatalf("expected DoubleSkunk against 55, got skunk=%v double=%v", next.Skunk, next.DoubleSkunk)
	}
	hasSkunkEvent := false
	for _, ev := range events {
		if ev == cards.EventCribSkunk {
			hasSkunkEvent = true
		}
	}
	if !hasSkunkEvent {
		t.Fatalf("expected crib_skunk event, got %v", events)
	}
}

func TestFullSimulatedMatches2p3p4pAndHiddenHandSecrecy(t *testing.T) {
	for _, n := range []int{2, 3, 4} {
		seats := make([]cards.Seat, n)
		for i := 0; i < n; i++ {
			seats[i] = cards.Seat{
				Index:       i,
				Kind:        cards.SeatCPU,
				DisplayName: "Bot",
				CharacterID: cards.CharZorp,
				Difficulty:  cards.DifficultyHard,
			}
		}
		g, err := NewGame(uint64(100+n), seats, Options{TargetScore: 61})
		if err != nil {
			t.Fatalf("%dp NewGame: %v", n, err)
		}

		// Verify hidden hand secrecy before show_crib.
		snap0 := SnapshotForSeat(g, 0)
		for _, oppCard := range g.Hands[1] {
			if cards.HasCard(snap0.MyHand, oppCard) {
				t.Fatalf("%dp leaked opponent card %s", n, oppCard)
			}
		}
		if len(snap0.CribCards) != 0 {
			t.Fatalf("%dp leaked crib cards during discard", n)
		}

		steps := 0
		for g.Phase != PhaseFinished && steps < 2000 {
			steps++
			seat := g.Turn
			if g.Phase == PhaseCribDiscard {
				for i := 0; i < n; i++ {
					if !g.DiscardDone[i] {
						seat = i
						break
					}
				}
			}
			act, botErr := ComputeBotAction(g, seat, cards.BotConfig{Difficulty: cards.DifficultyHard})
			if botErr != nil {
				t.Fatalf("%dp step %d ComputeBotAction(phase=%s): %v", n, steps, g.Phase, botErr)
			}
			next, _, actErr := ApplyAction(g, seat, act)
			if actErr != nil {
				t.Fatalf("%dp step %d ApplyAction(phase=%s, act=%+v): %v", n, steps, g.Phase, act, actErr)
			}
			g = next
		}
		if g.Phase != PhaseFinished {
			t.Fatalf("%dp match did not finish within %d steps (scores=%v)", n, steps, g.Scores)
		}
		if g.WinnerLane < 0 || g.Scores[g.WinnerLane] < 61 {
			t.Fatalf("%dp invalid winner state: lane=%d scores=%v", n, g.WinnerLane, g.Scores)
		}
		// Ensure SnapshotForSeatJSON never leaks another seat's hand in raw JSON.
		g2, _ := NewGame(999, seats, Options{TargetScore: 121})
		rawSnap := SnapshotForSeatJSON(`{"state":` + mustJSON(g2) + `,"viewerSeat":0}`)
		for _, opp := range g2.Hands[1] {
			if strings.Contains(rawSnap, `"myHand":[`+`"`+opp.String()+`"`) {
				t.Fatalf("%dp raw snapshot leaked %s", n, opp)
			}
		}
	}
}

func mustJSON(v any) string {
	raw, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return string(raw)
}
