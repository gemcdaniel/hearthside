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
