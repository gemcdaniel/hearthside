package ginrummy

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestAuditRegressionsWallDrawLayoffsGinDiscardsAndDeterminism(t *testing.T) {
	st, err := NewGame(606, testSeats(), Options{TargetScore: 100})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.RNGState > cards.MaxSafeJSRNGState {
		t.Fatalf("RNGState exceeds JS safe int: %d", st.RNGState)
	}

	// 1. Wall draw must serialize empty slices (never JSON null).
	wd := st.Clone()
	wd.Phase = PhaseDiscard
	wd.ActiveSeatIndex = 0
	wd.Stock = []cards.Card{{Rank: cards.Two, Suit: cards.Clubs}, {Rank: cards.Three, Suit: cards.Clubs}}
	cardToDiscard := wd.Hands[0][0]
	afterWD, _, err := ApplyAction(wd, 0, Action{Kind: ActionDiscard, Card: &cardToDiscard})
	if err != nil {
		t.Fatalf("wall draw discard: %v", err)
	}
	raw, err := json.Marshal(afterWD.LastHandResult)
	if err != nil {
		t.Fatalf("marshal wall draw: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatalf("unmarshal wall draw: %v", err)
	}
	for _, field := range []string{"knockerMelds", "knockerDeadwood", "defenderMelds", "defenderDeadwood"} {
		if m[field] == nil {
			t.Fatalf("expected non-null %s on wall_draw, got %s", field, string(raw))
		}
	}

	// 2. Optimal ApplyLayoffs must chain 6H -> 7H onto 3H-4H-5H instead of putting 6H on 6C-6D-6S.
	knockerMelds := [][]cards.Card{
		{{Rank: cards.Six, Suit: cards.Clubs}, {Rank: cards.Six, Suit: cards.Diamonds}, {Rank: cards.Six, Suit: cards.Spades}},
		{{Rank: cards.Three, Suit: cards.Hearts}, {Rank: cards.Four, Suit: cards.Hearts}, {Rank: cards.Five, Suit: cards.Hearts}},
	}
	defDW := []cards.Card{
		{Rank: cards.Six, Suit: cards.Hearts},
		{Rank: cards.Seven, Suit: cards.Hearts},
	}
	_, rem, laid := ApplyLayoffs(knockerMelds, defDW)
	if len(rem) != 0 || len(laid) != 2 {
		t.Fatalf("expected both 6H and 7H laid off (0 remaining), got rem=%v laid=%v", rem, laid)
	}

	// 3. EvaluateHand determinism across 50 runs on overlapping set/run hand.
	hand := []cards.Card{
		{Rank: cards.Five, Suit: cards.Clubs}, {Rank: cards.Five, Suit: cards.Diamonds}, {Rank: cards.Five, Suit: cards.Hearts},
		{Rank: cards.Six, Suit: cards.Clubs}, {Rank: cards.Six, Suit: cards.Diamonds}, {Rank: cards.Six, Suit: cards.Hearts},
		{Rank: cards.Seven, Suit: cards.Clubs}, {Rank: cards.Seven, Suit: cards.Diamonds}, {Rank: cards.Seven, Suit: cards.Hearts},
		{Rank: cards.Two, Suit: cards.Spades},
	}
	baseline := EvaluateHand(hand)
	for i := range 50 {
		got := EvaluateHand(hand)
		if !reflect.DeepEqual(got, baseline) {
			t.Fatalf("iteration %d EvaluateHand nondeterministic: got %+v want %+v", i, got, baseline)
		}
	}

	// 4. GinDiscards contains only 0-deadwood discards when multiple knock discards exist.
	gs := st.Clone()
	gs.Phase = PhaseDiscard
	gs.ActiveSeatIndex = 0
	gs.Hands[0] = []cards.Card{
		{Rank: cards.Three, Suit: cards.Clubs}, {Rank: cards.Three, Suit: cards.Diamonds}, {Rank: cards.Three, Suit: cards.Hearts},
		{Rank: cards.Four, Suit: cards.Spades}, {Rank: cards.Five, Suit: cards.Spades}, {Rank: cards.Six, Suit: cards.Spades},
		{Rank: cards.Seven, Suit: cards.Hearts}, {Rank: cards.Seven, Suit: cards.Diamonds}, {Rank: cards.Seven, Suit: cards.Clubs},
		{Rank: cards.Eight, Suit: cards.Clubs},
		{Rank: cards.Eight, Suit: cards.Diamonds},
	}
	// Dropping 7C/7D/7H breaks a set (leaves 16 DW); add Ace to make 1 knock-non-gin and 1 gin discard.
	gs.Hands[0] = []cards.Card{
		{Rank: cards.Two, Suit: cards.Clubs}, {Rank: cards.Three, Suit: cards.Clubs}, {Rank: cards.Four, Suit: cards.Clubs},
		{Rank: cards.Five, Suit: cards.Clubs},
		{Rank: cards.Seven, Suit: cards.Hearts}, {Rank: cards.Seven, Suit: cards.Diamonds}, {Rank: cards.Seven, Suit: cards.Spades},
		{Rank: cards.Nine, Suit: cards.Diamonds}, {Rank: cards.Ten, Suit: cards.Diamonds}, {Rank: cards.Jack, Suit: cards.Diamonds},
		{Rank: cards.Ace, Suit: cards.Spades},
	}
	snap := SnapshotForSeat(gs, 0)
	if len(snap.GinDiscards) != 1 || snap.GinDiscards[0] != (cards.Card{Rank: cards.Ace, Suit: cards.Spades}) {
		t.Fatalf("expected only AS in GinDiscards, got %v", snap.GinDiscards)
	}
	if len(snap.KnockDiscards) <= len(snap.GinDiscards) {
		t.Fatalf("expected additional non-Gin knock discards (e.g. 2C/5C), got %v", snap.KnockDiscards)
	}

	// 5. Wrong-seat bot guard.
	cfg, _ := cards.NewBotConfig(cards.CharZorp, cards.DifficultyMedium)
	if _, err := ComputeBotAction(st, (st.ActiveSeatIndex+1)%2, cfg); err == nil {
		t.Fatalf("expected bot error when called for non-active seat")
	}

	// 6. Gin increments cumulative Gins counter in Summary.
	as := cards.Card{Rank: cards.Ace, Suit: cards.Spades}
	afterGin, _, err := ApplyAction(gs, 0, Action{Kind: ActionKnock, Card: &as})
	if err != nil {
		t.Fatalf("ApplyAction gin: %v", err)
	}
	if Summary(afterGin).Gins[0] != 1 {
		t.Fatalf("expected Gins[0]=1 in Summary, got %v", Summary(afterGin).Gins)
	}
}
