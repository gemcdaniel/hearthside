package freecell

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func card(r cards.Rank, s cards.Suit) cards.Card {
	return cards.Card{Rank: r, Suit: s}
}

func TestDealConservationAndDailyDeterminism(t *testing.T) {
	st1, err := NewDailyGame("2026-12-29", true)
	if err != nil {
		t.Fatal(err)
	}
	st2, err := NewDailyGame("2026-12-29", true)
	if err != nil {
		t.Fatal(err)
	}
	if st1.Seed != st2.Seed {
		t.Fatalf("daily seed not deterministic: %d vs %d", st1.Seed, st2.Seed)
	}
	seen := make(map[string]bool)
	for i := 0; i < 8; i++ {
		wantLen := 6
		if i < 4 {
			wantLen = 7
		}
		if len(st1.Cascades[i]) != wantLen {
			t.Fatalf("col %d len = %d, want %d", i, len(st1.Cascades[i]), wantLen)
		}
		for _, c := range st1.Cascades[i] {
			if seen[c.String()] {
				t.Fatalf("duplicate card %s", c.String())
			}
			seen[c.String()] = true
		}
	}
	if len(seen) != 52 {
		t.Fatalf("saw %d cards, want 52", len(seen))
	}
}

func TestSupermoveCapacityAndEmptyDestinationAdjustment(t *testing.T) {
	st := NewGame(1, 1, false)
	for i := 0; i < 8; i++ {
		st.Cascades[i] = nil
	}
	st.FreeCells = [4]*cards.Card{}
	// 4 empty free cells, 2 empty cascades (col 2 and col 3).
	st.Cascades[0] = []cards.Card{
		card(cards.Five, cards.Clubs),
		card(cards.Four, cards.Hearts),
		card(cards.Three, cards.Spades),
		card(cards.Two, cards.Diamonds),
	}
	st.Cascades[1] = []cards.Card{card(cards.Six, cards.Hearts)}
	for i := 4; i < 8; i++ {
		st.Cascades[i] = []cards.Card{card(cards.King, cards.Clubs)}
	}
	// Empty col 2 & col 3 -> max to non-empty col 1 = (1+4)*2^2 = 20.
	if got := st.MaxSupermoveSize(false); got != 20 {
		t.Fatalf("MaxSupermoveSize(false) = %d, want 20", got)
	}
	// Moving into empty col 2 subtracts 1 empty cascade -> (1+4)*2^1 = 10.
	if got := st.MaxSupermoveSize(true); got != 10 {
		t.Fatalf("MaxSupermoveSize(true) = %d, want 10", got)
	}
	// Occupy all 4 free cells and all other cascades except destination col 2 -> max to empty col 2 = (1+0)*2^0 = 1.
	for i := 0; i < 4; i++ {
		c := card(cards.Nine, cards.Spades)
		st.FreeCells[i] = &c
	}
	st.Cascades[3] = []cards.Card{card(cards.Queen, cards.Spades)}
	_, err := ApplyMove(st, Move{FromPile: PileCascade, FromIndex: 0, CardIndex: 2, ToPile: PileCascade, ToIndex: 2})
	if err == nil {
		t.Fatalf("expected 2-card supermove into sole empty cascade with full free cells to fail")
	}
}

func TestSafeAutoFoundationAndUndo(t *testing.T) {
	st := NewGame(5, 5, true)
	for i := 0; i < 8; i++ {
		st.Cascades[i] = nil
	}
	st.FreeCells = [4]*cards.Card{}
	st.Foundations = [4][]cards.Card{}
	// Moving K♦ to col 1 uncovers A♠, which should auto-move to foundation.
	st.Cascades[0] = []cards.Card{card(cards.Ace, cards.Spades), card(cards.King, cards.Diamonds)}
	next, err := ApplyMove(st, Move{FromPile: PileCascade, FromIndex: 0, CardIndex: 1, ToPile: PileCascade, ToIndex: 1})
	if err != nil {
		t.Fatal(err)
	}
	if len(next.Foundations[0]) != 1 || next.Foundations[0][0].Rank != cards.Ace {
		t.Fatalf("expected safe auto-move of A♠ to foundation, got %v", next.Foundations[0])
	}
	if len(next.LastAutoMoved) != 1 {
		t.Fatalf("expected LastAutoMoved len 1, got %d", len(next.LastAutoMoved))
	}
	undone, err := Undo(next)
	if err != nil {
		t.Fatal(err)
	}
	if len(undone.Foundations[0]) != 0 || len(undone.Cascades[0]) != 2 || undone.Moves != 0 {
		t.Fatalf("Undo did not restore pre-auto-move state cleanly")
	}
}

func TestAutoCompleteAndHintLoopAvoidance(t *testing.T) {
	st := NewGame(10, 10, false)
	for i := 0; i < 8; i++ {
		st.Cascades[i] = nil
	}
	st.FreeCells = [4]*cards.Card{}
	st.Foundations = [4][]cards.Card{}
	// Populate complete ordered deck ready to auto-complete (only 4 cards left to finish).
	for sIdx, s := range FoundationSuits {
		for r := 2; r <= 12; r++ {
			st.Foundations[sIdx] = append(st.Foundations[sIdx], card(cards.Rank(r), s))
		}
		// Put Ace already at index 0? Better: fill A..Q (12 cards) and put Kings in cascades 0..3.
		st.Foundations[sIdx] = append([]cards.Card{card(cards.Ace, s)}, st.Foundations[sIdx]...)
		st.Cascades[sIdx] = []cards.Card{card(cards.King, s)}
	}
	if !st.CanAutoCompleteNow() {
		t.Fatalf("expected CanAutoCompleteNow() to be true")
	}
	for i := 0; i < 4; i++ {
		next, _, err := AutoCompleteStep(st)
		if err != nil {
			t.Fatalf("AutoCompleteStep %d: %v", i, err)
		}
		st = next
	}
	if !st.Won {
		t.Fatalf("expected game to be won after auto-completing final 4 cards")
	}

	// Hint loop avoidance: initial hint on a fresh game should never be nil.
	fresh := NewGame(77, 77, true)
	h := GetHint(fresh)
	if h == nil {
		t.Fatalf("expected non-nil hint on fresh game")
	}
}
