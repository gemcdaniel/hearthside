package solitaire

import (
	"encoding/json"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func assert52UniqueCards(t *testing.T, st GameState) {
	t.Helper()
	seen := make(map[cards.Card]int, 52)
	for _, col := range st.Tableau {
		for _, tc := range col {
			seen[tc.Card]++
		}
	}
	for _, pile := range st.Foundations {
		for _, c := range pile {
			seen[c]++
		}
	}
	for _, c := range st.Stock {
		seen[c]++
	}
	for _, c := range st.Waste {
		seen[c]++
	}
	total := 0
	for c, n := range seen {
		if n != 1 {
			t.Fatalf("card %s appeared %d times, want 1", c.String(), n)
		}
		total += n
	}
	if total != 52 {
		t.Fatalf("total cards = %d, want 52", total)
	}
}

func card(rank cards.Rank, suit cards.Suit) cards.Card {
	return cards.Card{Rank: rank, Suit: suit}
}

func emptyState(opts Options) GameState {
	st := GameState{
		Seed:        42,
		Options:     normalizeOptions(opts),
		Phase:       PhasePlaying,
		Stock:       make([]cards.Card, 0),
		Waste:       make([]cards.Card, 0),
		History:     make([]UndoFrame, 0),
		MaxRecycles: 0,
	}
	for i := range st.Tableau {
		st.Tableau[i] = make([]TableauCard, 0)
	}
	for i := range st.Foundations {
		st.Foundations[i] = make([]cards.Card, 0)
	}
	if st.Options.ScoringMode == ScoringVegas {
		st.Score = -52
		st.MaxRecycles = st.Options.VegasPasses - 1
	}
	refreshDerived(&st)
	return st
}

func TestNewGameAndDailyDeterminism(t *testing.T) {
	st := NewGame(12345, Options{DrawCount: 1, ScoringMode: ScoringStandard})
	assert52UniqueCards(t, st)
	if len(st.Stock) != 24 {
		t.Fatalf("stock len = %d, want 24", len(st.Stock))
	}
	for c := 0; c < 7; c++ {
		if len(st.Tableau[c]) != c+1 {
			t.Fatalf("col %d len = %d, want %d", c, len(st.Tableau[c]), c+1)
		}
		for r := 0; r < len(st.Tableau[c]); r++ {
			wantUp := r == c
			if st.Tableau[c][r].FaceUp != wantUp {
				t.Fatalf("col %d row %d FaceUp=%v, want %v", c, r, st.Tableau[c][r].FaceUp, wantUp)
			}
		}
	}

	d1, err := NewDailyGame("2026-12-28", Options{DrawCount: 3})
	if err != nil {
		t.Fatalf("NewDailyGame: %v", err)
	}
	d2, err := NewDailyGame("2026-12-28", Options{DrawCount: 1})
	if err != nil {
		t.Fatalf("NewDailyGame: %v", err)
	}
	if d1.Seed != d2.Seed {
		t.Fatalf("daily seed mismatch: %d vs %d", d1.Seed, d2.Seed)
	}
	for c := 0; c < 7; c++ {
		for r := range d1.Tableau[c] {
			if d1.Tableau[c][r].Card != d2.Tableau[c][r].Card {
				t.Fatalf("daily shuffle differed at col %d row %d", c, r)
			}
		}
	}
	if _, err := NewDailyGame("bad-date", Options{}); err == nil {
		t.Fatal("expected error for invalid daily date")
	}
}

func TestTableauAndFoundationRules(t *testing.T) {
	st := emptyState(Options{DrawCount: 1, ScoringMode: ScoringStandard})
	st.Tableau[0] = []TableauCard{
		{Card: card(cards.Two, cards.Clubs), FaceUp: false},
		{Card: card(cards.Eight, cards.Hearts), FaceUp: true},
		{Card: card(cards.Seven, cards.Spades), FaceUp: true},
	}
	st.Tableau[1] = []TableauCard{{Card: card(cards.Nine, cards.Clubs), FaceUp: true}}
	st.Tableau[2] = []TableauCard{} // empty
	st.Tableau[3] = []TableauCard{{Card: card(cards.King, cards.Diamonds), FaceUp: true}}
	st.Waste = []cards.Card{card(cards.Ace, cards.Spades), card(cards.Queen, cards.Hearts)}

	// Reject non-King onto empty column.
	if _, _, err := ApplyAction(st, Action{Type: "move", FromZone: "tableau", FromIndex: 0, CardIndex: 1, ToZone: "tableau", ToIndex: 2}); err == nil {
		t.Fatal("expected rejection moving non-King to empty column")
	}
	// Accept King onto empty column.
	if _, _, err := ApplyAction(st, Action{Type: "move", FromZone: "tableau", FromIndex: 3, CardIndex: 0, ToZone: "tableau", ToIndex: 2}); err != nil {
		t.Fatalf("expected King onto empty column to succeed: %v", err)
	}
	// Reject same-color placement.
	st.Tableau[4] = []TableauCard{{Card: card(cards.Seven, cards.Clubs), FaceUp: true}}
	if _, _, err := ApplyAction(st, Action{Type: "move", FromZone: "tableau", FromIndex: 0, CardIndex: 2, ToZone: "tableau", ToIndex: 4}); err == nil {
		t.Fatal("expected rejection placing black 7 on black 8/7")
	}

	// Move [8H, 7S] onto 9C -> auto-flips 2C (+5).
	next, events, err := ApplyAction(st, Action{Type: "move", FromZone: "tableau", FromIndex: 0, CardIndex: 1, ToZone: "tableau", ToIndex: 1})
	if err != nil {
		t.Fatalf("stack move failed: %v", err)
	}
	if !next.Tableau[0][0].FaceUp {
		t.Fatal("expected newly exposed card to auto-flip")
	}
	if next.Score != 5 || len(events) < 2 {
		t.Fatalf("got score=%d events=%v, want score=5 and flip event", next.Score, events)
	}

	// Foundation A -> 2 -> pull back to tableau (-15, floor 0).
	stF := emptyState(Options{DrawCount: 1, ScoringMode: ScoringStandard})
	stF.Tableau[0] = []TableauCard{{Card: card(cards.Ace, cards.Hearts), FaceUp: true}}
	stF.Tableau[1] = []TableauCard{{Card: card(cards.Two, cards.Hearts), FaceUp: true}}
	stF.Tableau[2] = []TableauCard{{Card: card(cards.Three, cards.Clubs), FaceUp: true}}
	hIdx := FoundationIndexForSuit(cards.Hearts)

	// Cannot place 2H on empty foundation.
	if _, _, err := ApplyAction(stF, Action{Type: "move", FromZone: "tableau", FromIndex: 1, CardIndex: 0, ToZone: "foundation", ToIndex: hIdx}); err == nil {
		t.Fatal("expected rejection placing 2 on empty foundation")
	}
	stF, _, err = ApplyAction(stF, Action{Type: "smart_move", FromZone: "tableau", FromIndex: 0, CardIndex: 0})
	if err != nil || len(stF.Foundations[hIdx]) != 1 || stF.Score != 10 {
		t.Fatalf("expected AH on foundation (+10), got err=%v len=%d score=%d", err, len(stF.Foundations[hIdx]), stF.Score)
	}
	stF, _, err = ApplyAction(stF, Action{Type: "move", FromZone: "tableau", FromIndex: 1, CardIndex: 0, ToZone: "foundation", ToIndex: hIdx})
	if err != nil || len(stF.Foundations[hIdx]) != 2 || stF.Score != 20 {
		t.Fatalf("expected 2H on foundation (+20), got err=%v len=%d score=%d", err, len(stF.Foundations[hIdx]), stF.Score)
	}
	// Pull 2H back down to 3C (-15 -> score 5).
	stF, _, err = ApplyAction(stF, Action{Type: "move", FromZone: "foundation", FromIndex: hIdx, ToZone: "tableau", ToIndex: 2})
	if err != nil || len(stF.Foundations[hIdx]) != 1 || stF.Score != 5 {
		t.Fatalf("expected 2H back to tableau (score 5), got err=%v len=%d score=%d", err, len(stF.Foundations[hIdx]), stF.Score)
	}
}

func TestDraw1Draw3RecycleAndVegas(t *testing.T) {
	// Draw 3 cycles faithfully and preserves order.
	st3 := NewGame(77, Options{DrawCount: 3, ScoringMode: ScoringStandard})
	firstStockTop := st3.Stock[len(st3.Stock)-1]
	for len(st3.Stock) > 0 {
		var err error
		st3, _, err = ApplyAction(st3, Action{Type: "draw"})
		if err != nil {
			t.Fatalf("draw failed: %v", err)
		}
		assert52UniqueCards(t, st3)
	}
	if len(st3.Waste) != 24 {
		t.Fatalf("waste len = %d, want 24", len(st3.Waste))
	}
	st3, _, err := ApplyAction(st3, Action{Type: "draw"}) // recycle
	if err != nil {
		t.Fatalf("recycle failed: %v", err)
	}
	if st3.Stock[len(st3.Stock)-1] != firstStockTop {
		t.Fatalf("recycle changed draw order: got %s, want %s", st3.Stock[len(st3.Stock)-1], firstStockTop)
	}
	if st3.Recycles != 1 || st3.Score != 0 {
		t.Fatalf("Draw 3 first recycle should cost 0: recycles=%d score=%d", st3.Recycles, st3.Score)
	}

	// Vegas Draw 1 allows 1 pass (0 recycles).
	veg := NewGame(88, Options{DrawCount: 1, ScoringMode: ScoringVegas})
	if veg.Score != -52 || veg.MaxRecycles != 0 {
		t.Fatalf("vegas init: score=%d maxRecycles=%d", veg.Score, veg.MaxRecycles)
	}
	for len(veg.Stock) > 0 {
		veg, _, err = ApplyAction(veg, Action{Type: "draw"})
		if err != nil {
			t.Fatalf("vegas draw: %v", err)
		}
	}
	if veg.CanRecycle {
		t.Fatal("Vegas Draw 1 should not allow recycle")
	}
	if _, _, err := ApplyAction(veg, Action{Type: "draw"}); err == nil {
		t.Fatal("expected error recycling after Vegas pass limit")
	}
}

func TestUndoFidelity(t *testing.T) {
	st := NewGame(321, Options{DrawCount: 1, ScoringMode: ScoringStandard})
	snap, _ := json.Marshal(st)
	st1, _, err := ApplyAction(st, Action{Type: "draw"})
	if err != nil {
		t.Fatalf("draw 1: %v", err)
	}
	st2, _, err := ApplyAction(st1, Action{Type: "draw"})
	if err != nil {
		t.Fatalf("draw 2: %v", err)
	}
	u1, _, err := ApplyAction(st2, Action{Type: "undo"})
	if err != nil {
		t.Fatalf("undo 1: %v", err)
	}
	u2, _, err := ApplyAction(u1, Action{Type: "undo"})
	if err != nil {
		t.Fatalf("undo 2: %v", err)
	}
	got, _ := json.Marshal(u2)
	// Ignore LastBanner text difference after undo.
	var a, b GameState
	_ = json.Unmarshal(snap, &a)
	_ = json.Unmarshal(got, &b)
	a.LastBanner, b.LastBanner = "", ""
	aj, _ := json.Marshal(a)
	bj, _ := json.Marshal(b)
	if string(aj) != string(bj) {
		t.Fatalf("undo state mismatch:\nwant: %s\ngot:  %s", string(aj), string(bj))
	}
}

func TestHintAndAutoCompleteCascade(t *testing.T) {
	// Hint prioritizes Ace over tableau moves and avoids bouncing a base card.
	st := emptyState(Options{DrawCount: 1, ScoringMode: ScoringStandard})
	st.Tableau[0] = []TableauCard{{Card: card(cards.Ace, cards.Clubs), FaceUp: true}}
	st.Tableau[1] = []TableauCard{{Card: card(cards.Eight, cards.Hearts), FaceUp: true}}
	st.Tableau[2] = []TableauCard{{Card: card(cards.Nine, cards.Spades), FaceUp: true}}
	h := GetHint(st)
	if h == nil || h.ToZone != "foundation" || h.Card != "AC" {
		t.Fatalf("expected Ace foundation hint, got %+v", h)
	}

	// Pointless base-card move without waiting King should NOT be suggested.
	noLoop := emptyState(Options{DrawCount: 1, ScoringMode: ScoringStandard})
	noLoop.Tableau[0] = []TableauCard{{Card: card(cards.Seven, cards.Hearts), FaceUp: true}}
	noLoop.Tableau[1] = []TableauCard{{Card: card(cards.Eight, cards.Spades), FaceUp: true}}
	if h := GetHint(noLoop); h != nil {
		t.Fatalf("expected nil hint for pointless base-card move, got %+v", h)
	}

	// Full 52-card auto-complete cascade.
	winSt := emptyState(Options{DrawCount: 1, ScoringMode: ScoringStandard})
	// Place A..K of Spades, Hearts, Clubs, Diamonds across tableau (all face-up, descending in reverse order).
	for fIdx, suit := range FoundationSuits {
		col := make([]TableauCard, 0, 13)
		for kr := 13; kr >= 1; kr-- {
			r := cards.Rank(kr)
			if kr == 1 {
				r = cards.Ace
			}
			col = append(col, TableauCard{Card: card(r, suit), FaceUp: true})
		}
		winSt.Tableau[fIdx] = col
	}
	refreshDerived(&winSt)
	if !winSt.CanAutoComplete {
		t.Fatal("expected CanAutoComplete=true when all tableau cards are face-up and stock/waste empty")
	}
	for step := 0; step < 52; step++ {
		var err error
		winSt, _, err = ApplyAction(winSt, Action{Type: "auto_step"})
		if err != nil {
			t.Fatalf("auto_step %d failed: %v", step, err)
		}
	}
	if winSt.Phase != PhaseWon {
		t.Fatalf("expected won after 52 auto_step calls, got %s", winSt.Phase)
	}
}

func TestWinnableDealAndWasmJSON(t *testing.T) {
	st := NewGame(42, Options{DrawCount: 1, ScoringMode: ScoringStandard, Winnable: true})
	assert52UniqueCards(t, st)

	raw := NewGameJSON(`{"seed":42,"options":{"drawCount":1,"scoringMode":"standard","winnable":true}}`)
	var resp struct {
		OK    bool      `json:"ok"`
		State GameState `json:"state"`
	}
	if err := json.Unmarshal([]byte(raw), &resp); err != nil || !resp.OK {
		t.Fatalf("NewGameJSON failed: ok=%v err=%v", resp.OK, err)
	}
	hintRaw := GetHintJSON(`{"state":` + mustJSON(resp.State) + `}`)
	var hResp struct {
		OK bool `json:"ok"`
	}
	if err := json.Unmarshal([]byte(hintRaw), &hResp); err != nil || !hResp.OK {
		t.Fatalf("GetHintJSON failed: %s", hintRaw)
	}
}

func mustJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}
