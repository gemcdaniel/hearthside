package yacht

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func testSeats(n int) []cards.Seat {
	out := make([]cards.Seat, n)
	for i := range n {
		out[i] = cards.Seat{Index: i, Kind: cards.SeatHuman, DisplayName: "P"}
	}
	return out
}

func TestAllThirteenCategoriesAndUpperBonus(t *testing.T) {
	sc := NewScorecard()
	cases := []struct {
		dice [5]int
		cat  Category
		want int
	}{
		{[5]int{1, 1, 1, 2, 3}, CatOnes, 3},
		{[5]int{2, 2, 2, 4, 5}, CatTwos, 6},
		{[5]int{3, 3, 3, 1, 2}, CatThrees, 9},
		{[5]int{4, 4, 4, 1, 2}, CatFours, 12},
		{[5]int{5, 5, 5, 1, 2}, CatFives, 15},
		{[5]int{6, 6, 6, 1, 2}, CatSixes, 18},
		{[5]int{4, 4, 4, 2, 5}, CatThreeOfAKind, 19},
		{[5]int{5, 5, 5, 5, 2}, CatFourOfAKind, 22},
		{[5]int{3, 3, 3, 2, 2}, CatFullHouse, 25},
		{[5]int{1, 2, 3, 4, 6}, CatSmallStraight, 30},
		{[5]int{2, 3, 4, 5, 6}, CatLargeStraight, 40},
		{[5]int{6, 6, 6, 6, 6}, CatYacht, 50},
		{[5]int{1, 2, 3, 5, 6}, CatChance, 17},
	}
	for _, tc := range cases {
		got := ScoreCategory(tc.dice, tc.cat, sc, true)
		if got != tc.want {
			t.Fatalf("ScoreCategory(%v, %s) = %d, want %d", tc.dice, tc.cat, got, tc.want)
		}
		if IsUpperCategory(tc.cat) {
			sc.Entries[tc.cat] = got
		}
	}
	sc.RecomputeTotals()
	if sc.UpperTotal != 63 || sc.UpperBonus != UpperBonusPoints {
		t.Fatalf("expected upper=63 bonus=35, got upper=%d bonus=%d", sc.UpperTotal, sc.UpperBonus)
	}
}

func TestYachtBonusAndJokerScoring(t *testing.T) {
	st, err := NewGame(123, testSeats(2), Options{YachtBonus: true})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.Scorecards[0].Entries[CatYacht] = 50
	st.Scorecards[0].Entries[CatSixes] = 18
	st.Scorecards[0].RecomputeTotals()
	st.Dice = [5]int{6, 6, 6, 6, 6}
	st.RollsRemaining = 2

	next, events, err := ApplyAction(st, 0, Action{Type: ActionScoreCategory, Category: CatFullHouse})
	if err != nil {
		t.Fatalf("score joker full house: %v", err)
	}
	if next.Scorecards[0].Entries[CatFullHouse] != 25 || next.Scorecards[0].YachtBonus != 100 {
		t.Fatalf("expected full house=25 and yachtBonus=100, got %+v", next.Scorecards[0])
	}
	found := false
	for _, ev := range events {
		if ev == EventYachtFiveOfAKind {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected yacht_five_of_a_kind event, got %v", events)
	}
}

func TestRollLimitAndFullBotMatch(t *testing.T) {
	st, err := NewGame(42, testSeats(2), DefaultOptions())
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	for range 3 {
		st, _, err = ApplyAction(st, 0, Action{Type: ActionRoll})
		if err != nil {
			t.Fatalf("roll: %v", err)
		}
	}
	if _, _, err := ApplyAction(st, 0, Action{Type: ActionRoll}); err == nil {
		t.Fatalf("expected error on 4th roll")
	}

	// Play full 13-round 2-player game via CPU AI.
	st2, _ := NewGame(999, testSeats(2), DefaultOptions())
	for i := range 300 {
		if st2.Phase == PhaseFinished {
			break
		}
		act, err := ComputeBotAction(st2, st2.Turn, cards.BotConfig{Difficulty: cards.DifficultyHard})
		if err != nil {
			t.Fatalf("step %d bot: %v", i, err)
		}
		st2, _, err = ApplyAction(st2, st2.Turn, act)
		if err != nil {
			t.Fatalf("step %d apply: %v", i, err)
		}
	}
	if st2.Phase != PhaseFinished {
		t.Fatalf("expected finished game, got phase=%s round=%d", st2.Phase, st2.Round)
	}
	if st2.Scorecards[0].GrandTotal <= 0 || st2.Scorecards[1].GrandTotal <= 0 {
		t.Fatalf("expected positive totals, got %d / %d", st2.Scorecards[0].GrandTotal, st2.Scorecards[1].GrandTotal)
	}
}

func TestScratchedYachtNoBonusButJokerAllowedAndBounds(t *testing.T) {
	// Scratched Yacht (0) + filled upper face: Joker applies to lower categories, NO +100 bonus.
	st, err := NewGame(55, testSeats(1), Options{YachtBonus: true})
	if err != nil {
		t.Fatalf("NewGame 1p: %v", err)
	}
	st.Scorecards[0].Entries[CatYacht] = 0
	st.Scorecards[0].Entries[CatFives] = 15
	st.Scorecards[0].RecomputeTotals()
	st.Dice = [5]int{5, 5, 5, 5, 5}
	st.RollsRemaining = 1

	next, _, err := ApplyAction(st, 0, Action{Type: ActionScoreCategory, Category: CatLargeStraight})
	if err != nil {
		t.Fatalf("score joker large straight: %v", err)
	}
	if next.Scorecards[0].Entries[CatLargeStraight] != 40 || next.Scorecards[0].YachtBonus != 0 || next.Yachts[0] != 0 {
		t.Fatalf("expected joker=40 with zero bonus after scratched Yacht, got %+v yachts=%v", next.Scorecards[0], next.Yachts)
	}

	// Open upper box blocks Joker on Full House.
	stOpen, _ := NewGame(56, testSeats(1), Options{YachtBonus: true})
	stOpen.Scorecards[0].Entries[CatYacht] = 50
	stOpen.Dice = [5]int{4, 4, 4, 4, 4}
	stOpen.RollsRemaining = 2
	if IsJokerEligible(stOpen.Dice, stOpen.Scorecards[0], true) {
		t.Fatalf("expected joker ineligible while matching upper box (Fours) is open")
	}
	afterOpen, _, err := ApplyAction(stOpen, 0, Action{Type: ActionScoreCategory, Category: CatFullHouse})
	if err != nil {
		t.Fatalf("score full house with open upper: %v", err)
	}
	if afterOpen.Scorecards[0].Entries[CatFullHouse] != 0 || afterOpen.Scorecards[0].YachtBonus != 100 {
		t.Fatalf("expected full house=0 and yachtBonus=100, got %+v", afterOpen.Scorecards[0])
	}

	// Hold bounds validation.
	stHold, _ := NewGame(57, testSeats(2), DefaultOptions())
	zero := 0
	if _, _, err := ApplyAction(stHold, 0, Action{Type: ActionToggleHold, DieIndex: &zero}); err == nil {
		t.Fatalf("expected error holding before first roll")
	}
	stHold, _, _ = ApplyAction(stHold, 0, Action{Type: ActionRoll})
	for _, bad := range []int{-1, 5} {
		idx := bad
		if _, _, err := ApplyAction(stHold, 0, Action{Type: ActionToggleHold, DieIndex: &idx}); err == nil {
			t.Fatalf("expected error for out-of-bounds dieIndex=%d", bad)
		}
	}
	stHold, _, _ = ApplyAction(stHold, 0, Action{Type: ActionRoll})
	stHold, _, _ = ApplyAction(stHold, 0, Action{Type: ActionRoll})
	if _, _, err := ApplyAction(stHold, 0, Action{Type: ActionToggleHold, DieIndex: &zero}); err == nil {
		t.Fatalf("expected error holding after 3rd roll")
	}
}

func TestOneToFourPlayersFinishAndTieResolution(t *testing.T) {
	for _, n := range []int{1, 3, 4} {
		st, err := NewGame(uint64(100+n), testSeats(n), DefaultOptions())
		if err != nil {
			t.Fatalf("NewGame(%d): %v", n, err)
		}
		for i := range 600 {
			if st.Phase == PhaseFinished {
				break
			}
			act, err := ComputeBotAction(st, st.Turn, cards.BotConfig{Difficulty: cards.DifficultyMedium})
			if err != nil {
				t.Fatalf("%dp step %d bot: %v", n, i, err)
			}
			st, _, err = ApplyAction(st, st.Turn, act)
			if err != nil {
				t.Fatalf("%dp step %d apply: %v", n, i, err)
			}
		}
		if st.Phase != PhaseFinished || st.Round != TotalRounds+1 {
			t.Fatalf("%dp expected finished after round 13, got phase=%s round=%d", n, st.Phase, st.Round)
		}
	}

	// Tie on round 13 between seat 0 and seat 2 in 3-player game.
	stTie, _ := NewGame(200, testSeats(3), DefaultOptions())
	for s := range 3 {
		for _, cat := range AllCategories() {
			if cat != CatChance {
				stTie.Scorecards[s].Entries[cat] = 0
			}
		}
	}
	stTie.Scorecards[0].Entries[CatChance] = 20
	stTie.Scorecards[1].Entries[CatChance] = 10
	stTie.Scorecards[0].RecomputeTotals()
	stTie.Scorecards[1].RecomputeTotals()
	stTie.Round = TotalRounds
	stTie.Turn = 2
	stTie.RollsRemaining = 1
	stTie.Dice = [5]int{4, 4, 4, 4, 4} // sum = 20 -> ties seat 0!
	stTie, _, err := ApplyAction(stTie, 2, Action{Type: ActionScoreCategory, Category: CatChance})
	if err != nil {
		t.Fatalf("tie final score: %v", err)
	}
	if !stTie.IsTie || stTie.WinnerSeat != -1 || len(stTie.WinnerSeats) != 2 || stTie.WinnerSeats[0] != 0 || stTie.WinnerSeats[1] != 2 {
		t.Fatalf("expected tie between [0,2], got winner=%d winners=%v isTie=%v", stTie.WinnerSeat, stTie.WinnerSeats, stTie.IsTie)
	}
}
