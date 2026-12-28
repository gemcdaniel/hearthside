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

func TestDeckConservation2p3p4p(t *testing.T) {
	for _, n := range []int{2, 3, 4} {
		seats := make([]cards.Seat, n)
		for i := 0; i < n; i++ {
			seats[i] = cards.Seat{Index: i, Kind: cards.SeatCPU, DisplayName: "Bot", CharacterID: cards.CharZorp, Difficulty: cards.DifficultyMedium}
		}
		g, err := NewGame(uint64(500+n), seats, Options{TargetScore: 121})
		if err != nil {
			t.Fatalf("%dp NewGame: %v", n, err)
		}
		checkDeck := func(label string, st *GameState) {
			t.Helper()
			seen := make(map[cards.Card]bool, 52)
			add := func(cs []cards.Card) {
				for _, card := range cs {
					if seen[card] {
						t.Fatalf("%dp %s duplicate card %s", n, label, card)
					}
					seen[card] = true
				}
			}
			for _, h := range st.Hands {
				add(h)
			}
			add(st.Crib)
			add(st.Stock)
			if st.Starter != nil {
				add([]cards.Card{*st.Starter})
			}
			if len(seen) != 52 {
				t.Fatalf("%dp %s expected 52 unique cards, got %d", n, label, len(seen))
			}
		}
		checkDeck("initial_deal", g)
		for i := 0; i < n; i++ {
			disc := g.Hands[i][:g.DiscardCount()]
			next, _, err := ApplyAction(g, i, Action{Type: ActionDiscardCrib, Cards: disc})
			if err != nil {
				t.Fatalf("%dp discard seat %d: %v", n, i, err)
			}
			g = next
			checkDeck("after_discard", g)
		}
		if len(g.Crib) != 4 {
			t.Fatalf("%dp expected 4 cards in crib, got %d", n, len(g.Crib))
		}
		g, _, err = ApplyAction(g, g.Turn, Action{Type: ActionCutStarter})
		if err != nil {
			t.Fatalf("%dp cut starter: %v", n, err)
		}
		checkDeck("after_cut", g)
	}
}

func TestHisHeelsImmediateWinAndHisNobsInHandAndCrib(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "A"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "B"},
	}
	g, err := NewGame(1, seats, Options{TargetScore: 121})
	if err != nil {
		t.Fatal(err)
	}
	g.Phase = PhaseCutStarter
	g.Dealer = 0
	g.Turn = 1
	g.Scores = []int{119, 100}
	g.Stock = []cards.Card{c("JH")}
	next, events, err := ApplyAction(g, 1, Action{Type: ActionCutStarter})
	if err != nil {
		t.Fatalf("cut Jack: %v", err)
	}
	if next.Phase != PhaseFinished || next.WinnerLane != 0 || next.Scores[0] != 121 {
		t.Fatalf("expected immediate His Heels win, got phase=%s winner=%d scores=%v", next.Phase, next.WinnerLane, next.Scores)
	}
	foundHeels := false
	for _, ev := range events {
		if ev == cards.EventHisHeels {
			foundHeels = true
		}
	}
	if !foundHeels {
		t.Fatalf("expected EventHisHeels, got %v", events)
	}

	// His Nobs in hand and crib; starter Jack does NOT grant His Nobs.
	handNobs := ScoreHand([]cards.Card{c("2C"), c("4D"), c("6S"), c("JH")}, c("8H"), false)
	if handNobs.Total != 1 {
		t.Fatalf("hand His Nobs want 1, got %d", handNobs.Total)
	}
	cribNobs := ScoreHand([]cards.Card{c("2C"), c("4D"), c("6S"), c("JH")}, c("8H"), true)
	if cribNobs.Total != 1 {
		t.Fatalf("crib His Nobs want 1, got %d", cribNobs.Total)
	}
	starterJack := ScoreHand([]cards.Card{c("2C"), c("4D"), c("6S"), c("8H")}, c("JH"), false)
	if starterJack.Total != 0 {
		t.Fatalf("starter Jack must not grant His Nobs, got %d", starterJack.Total)
	}
}

func TestScoringEdgeCasesTripleDoubleDoubleAndNonFlush(t *testing.T) {
	// Triple run of 3: AC,AD,AH,2S,3C -> 3 pairs (6) + 3 runs of 3 (9) = 15 (no 15-sums).
	tr := ScoreHand([]cards.Card{c("AC"), c("AD"), c("AH"), c("2S")}, c("3C"), false)
	if tr.Total != 15 {
		t.Fatalf("triple run want 15, got %d (%+v)", tr.Total, tr.Breakdown)
	}
	// Double-double run of 3: 2C,2D,3H,3S,4C -> 2 pairs (4) + 4 runs of 3 (12) = 16.
	ddr := ScoreHand([]cards.Card{c("2C"), c("2D"), c("3H"), c("3S")}, c("4C"), false)
	if ddr.Total != 16 {
		t.Fatalf("double-double run want 16, got %d (%+v)", ddr.Total, ddr.Breakdown)
	}
	// 5-card run: 2C,3D,4H,5S,6C -> 2 fifteens (2+3+4+6, 4+5+6 = 4) + run of 5 (5) = 9.
	r5 := ScoreHand([]cards.Card{c("2C"), c("3D"), c("4H"), c("5S")}, c("6C"), false)
	if r5.Total != 9 {
		t.Fatalf("5-card run 2-3-4-5-6 want 9, got %d (%+v)", r5.Total, r5.Breakdown)
	}
	// 3 in hand + starter same suit is NOT a flush.
	noFlush := ScoreHand([]cards.Card{c("2H"), c("4H"), c("6H"), c("8C")}, c("KH"), false)
	if noFlush.Total != 0 {
		t.Fatalf("3-in-hand + starter suit must not flush, got %d", noFlush.Total)
	}
}

func TestPeggingRunEdgeCasesAnd31NoDoubleLastCard(t *testing.T) {
	sumPts := func(items []ScoreItem) int {
		tot := 0
		for _, it := range items {
			tot += it.Points
		}
		return tot
	}
	cases := []struct {
		name  string
		seq   []cards.Card
		count int
		want  int
	}{
		{"3-4-5-4_no_run", []cards.Card{c("3C"), c("4D"), c("5H"), c("4S")}, 16, 0},
		{"5-3-4-2-3_run3", []cards.Card{c("5C"), c("3D"), c("4H"), c("2S"), c("3C")}, 17, 3},
		{"2-4-3-5_run4", []cards.Card{c("2C"), c("4D"), c("3H"), c("5S")}, 14, 4},
		{"3-A-2-4-5_run5_plus15", []cards.Card{c("3C"), c("AD"), c("2H"), c("4S"), c("5C")}, 15, 7},
		{"Q-K-A_no_run", []cards.Card{c("QC"), c("KD"), c("AH")}, 21, 0},
	}
	for _, tc := range cases {
		if got := sumPts(ScorePeggingPlay(tc.seq, tc.count)); got != tc.want {
			t.Errorf("%s: got %d, want %d", tc.name, got, tc.want)
		}
	}

	// 31 on last card awards +2 ONLY (not +2 + +1).
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "A"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "B"},
	}
	g, _ := NewGame(2, seats, Options{TargetScore: 121})
	g.Phase = PhasePegging
	g.Turn = 0
	g.Scores = []int{0, 0}
	g.PegHands = [][]cards.Card{{c("AD")}, {}}
	g.PegSeq = []cards.Card{c("KC"), c("QD"), c("10H")}
	g.PegCount = 30
	g.Passed = []bool{false, false}
	ace := c("AD")
	next, _, err := ApplyAction(g, 0, Action{Type: ActionPlayCard, Card: &ace})
	if err != nil {
		t.Fatalf("play 31 last card: %v", err)
	}
	if next.Scores[0] != 2 {
		t.Fatalf("31 on last card must score +2 only, got %d", next.Scores[0])
	}
}

func TestPeggingExplicitGoNoSelfGo(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "A"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "B"},
	}
	g, _ := NewGame(3, seats, Options{TargetScore: 121})
	g.Phase = PhasePegging
	g.Turn = 0
	g.PegHands = [][]cards.Card{{c("6C"), c("3C"), c("7C")}, {c("10D")}}
	g.PegSeq = []cards.Card{c("KS"), c("JH")}
	g.PegCount = 20
	g.Passed = []bool{false, false}

	six := c("6C")
	g, _, err := ApplyAction(g, 0, Action{Type: ActionPlayCard, Card: &six})
	if err != nil {
		t.Fatalf("play 6C: %v", err)
	}
	if g.Turn != 1 {
		t.Fatalf("expected turn to pass to seat 1 to say Go, got turn=%d", g.Turn)
	}
	g, _, err = ApplyAction(g, 1, Action{Type: ActionGo})
	if err != nil {
		t.Fatalf("seat 1 Go: %v", err)
	}
	if g.Turn != 0 {
		t.Fatalf("expected turn back to seat 0, got %d", g.Turn)
	}
	three := c("3C")
	g, _, err = ApplyAction(g, 0, Action{Type: ActionPlayCard, Card: &three})
	if err != nil {
		t.Fatalf("play 3C: %v", err)
	}
	// Seat 0 cannot play 7C (29+7>31) and seat 1 already passed -> auto +1 Go without self-Go.
	if g.Scores[0] != 1 {
		t.Fatalf("expected automatic +1 Go to seat 0 without self-Go, got scores=%v count=%d turn=%d", g.Scores, g.PegCount, g.Turn)
	}
	if g.PegCount != 0 || g.Turn != 1 {
		t.Fatalf("expected count reset to 0 and turn=1, got count=%d turn=%d", g.PegCount, g.Turn)
	}
}

func TestStrictShowCountingOrderImmediateWin(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Dealer"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "Pone"},
	}
	g, _ := NewGame(4, seats, Options{TargetScore: 121})
	g.Dealer = 0
	g.ShowOrder = []int{1, 0}
	starter := c("5H")
	g.Starter = &starter
	g.Hands = [][]cards.Card{
		{c("5C"), c("5D"), c("5S"), c("JH")}, // Dealer has 29 pts
		{c("AC"), c("4D"), c("6S"), c("9H")}, // Pone has 15 (A+4+10? no 6+9=15) -> +2
	}
	g.Crib = []cards.Card{c("5C"), c("5D"), c("5S"), c("JH")}
	g.Scores = []int{120, 120}

	var events []cards.BanterEvent
	g.enterShowPhase(&events)
	if g.Phase != PhaseFinished || g.WinnerLane != 1 {
		t.Fatalf("non-dealer must win immediately before dealer counts, got phase=%s winner=%d scores=%v", g.Phase, g.WinnerLane, g.Scores)
	}
	if g.Scores[0] != 120 {
		t.Fatalf("dealer hand/crib must not be scored after non-dealer won, got dealer score=%d", g.Scores[0])
	}
}

func TestMugginsRedactionAndNoAckBypass(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Dealer"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "Pone"},
	}
	g, _ := NewGame(5, seats, Options{TargetScore: 121, Muggins: true})
	g.Dealer = 0
	g.ShowOrder = []int{1, 0}
	starter := c("5H")
	g.Starter = &starter
	g.Hands = [][]cards.Card{
		{c("2C"), c("4D"), c("6S"), c("8H")},
		{c("5C"), c("5D"), c("5S"), c("JH")}, // 29 pts
	}
	var events []cards.BanterEvent
	g.enterShowPhase(&events)

	snap := SnapshotForSeat(g, 1)
	if snap.CurrentShow == nil {
		t.Fatal("expected currentShow")
	}
	if snap.CurrentShow.Score.Total != 0 || len(snap.CurrentShow.Score.Breakdown) != 0 {
		t.Fatalf("muggins snapshot leaked score before claim: %+v", snap.CurrentShow.Score)
	}
	if strings.Contains(snap.LastBanner, "29") {
		t.Fatalf("muggins banner leaked score before claim: %q", snap.LastBanner)
	}
	// Non-turn seat cannot ack_show to bypass Muggins.
	if _, _, err := ApplyAction(g, 0, Action{Type: ActionAckShow}); err == nil {
		t.Fatal("expected non-turn ack_show to fail in muggins mode")
	}
	// Active human seat cannot ack_show to bypass Muggins.
	if _, _, err := ApplyAction(g, 1, Action{Type: ActionAckShow}); err == nil {
		t.Fatal("expected active human ack_show to fail in muggins mode")
	}
	// Valid claim succeeds.
	claim := 27
	next, _, err := ApplyAction(g, 1, Action{Type: ActionClaimScore, ClaimPoints: &claim})
	if err != nil {
		t.Fatalf("claim_score failed: %v", err)
	}
	if next.Scores[1] != 27 || next.Scores[0] != 2 {
		t.Fatalf("expected 27 claimed and 2 muggins to opponent, got scores=%v", next.Scores)
	}
}

func TestInvalidInputsAndWASMMalformedStateNoPanic(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "A"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "B"},
	}
	g, _ := NewGame(6, seats, Options{TargetScore: 121})
	// Duplicate card in discard_crib rejected.
	dup := []cards.Card{g.Hands[0][0], g.Hands[0][0]}
	if _, _, err := ApplyAction(g, 0, Action{Type: ActionDiscardCrib, Cards: dup}); err == nil {
		t.Fatal("expected duplicate crib discard to be rejected")
	}
	// Cannot say Go with playable card.
	gPeg, _ := NewGame(7, seats, Options{TargetScore: 121})
	gPeg.Phase = PhasePegging
	gPeg.Turn = 0
	gPeg.PegHands = [][]cards.Card{{c("2C")}, {c("3C")}}
	gPeg.PegCount = 10
	if _, _, err := ApplyAction(gPeg, 0, Action{Type: ActionGo}); err == nil {
		t.Fatal("expected Go with playable card to be rejected")
	}
	// Malformed states must never panic.
	_ = Summary(nil)
	badPayloads := []string{
		`{"state":{"seats":[{},{}],"phase":"show_crib","turn":0,"laneCount":0,"options":{"muggins":true},"currentShow":{"score":{"total":4}}},"seatIndex":0,"action":{"type":"claim_score","claimPoints":0}}`,
		`{"state":{"seats":[{"index":0}],"phase":"crib_discard"},"seatIndex":0,"action":{"type":"discard_crib"}}`,
		`{"state":{"seats":[{},{}],"phase":"pegging","turn":-1,"dealer":-1,"laneCount":2},"seatIndex":0,"action":{"type":"go"}}`,
	}
	for _, p := range badPayloads {
		if strings.Contains(ApplyActionJSON(p), `"ok":true`) {
			t.Fatalf("expected ok:false for malformed ApplyActionJSON: %s", p)
		}
		if strings.Contains(ComputeBotActionJSON(p), `"ok":true`) {
			t.Fatalf("expected ok:false for malformed ComputeBotActionJSON: %s", p)
		}
		if strings.Contains(SnapshotForSeatJSON(p), `"ok":true`) {
			t.Fatalf("expected ok:false for malformed SnapshotForSeatJSON: %s", p)
		}
	}
}
