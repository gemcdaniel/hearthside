package solitaire

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestSolitaireAuditConservationAndBounds(t *testing.T) {
	st := NewGame(2026, Options{DrawCount: 3, ScoringMode: ScoringStandard})
	for i := 0; i < 60; i++ {
		assert52UniqueCards(t, st)
		h := GetHint(st)
		if h == nil {
			break
		}
		next, _, err := ApplyAction(st, h.Action)
		if err != nil {
			t.Fatalf("hint action failed at step %d: %v (%+v)", i, err, h.Action)
		}
		st = next
	}
	assert52UniqueCards(t, st)

	// Invalid card in state rejected without panic.
	bad := cloneState(&st)
	bad.Stock = append(bad.Stock, cards.RedJoker)
	if _, _, err := ApplyAction(bad, Action{Type: "draw"}); err == nil {
		t.Fatal("expected rejection for Joker card in Solitaire state")
	}
	// Negative counters rejected.
	neg := cloneState(&st)
	neg.Moves = -1
	if _, _, err := ApplyAction(neg, Action{Type: "draw"}); err == nil {
		t.Fatal("expected rejection for negative Moves counter")
	}
	// OOB indices rejected cleanly.
	oobActs := []Action{
		{Type: "move", FromZone: "tableau", FromIndex: -1, CardIndex: 0, ToZone: "foundation", ToIndex: 0},
		{Type: "move", FromZone: "tableau", FromIndex: 7, CardIndex: 0, ToZone: "foundation", ToIndex: 0},
		{Type: "move", FromZone: "tableau", FromIndex: 0, CardIndex: 99, ToZone: "tableau", ToIndex: 1},
		{Type: "move", FromZone: "foundation", FromIndex: 4, ToZone: "tableau", ToIndex: 0},
		{Type: "move", FromZone: "waste", ToZone: "foundation", ToIndex: 9},
		{Type: "unknown"},
	}
	for _, act := range oobActs {
		if _, _, err := ApplyAction(st, act); err == nil {
			t.Fatalf("expected error for OOB action %+v", act)
		}
	}
	// Malformed JSON payloads must never panic.
	for _, p := range []string{"", "null", "{}", `{"dailyDate":"9999-99-99"}`, `{"state":{"phase":"hack"},"action":{"type":"draw"}}`} {
		_ = NewGameJSON(p)
		_ = ApplyActionJSON(p)
		_ = GetHintJSON(p)
	}
}
