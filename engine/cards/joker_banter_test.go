package cards

import (
	"encoding/json"
	"testing"
)

func TestJokerDeckAndSerialization(t *testing.T) {
	std := StandardDeck()
	if len(std) != 52 {
		t.Fatalf("StandardDeck len = %d, want 52", len(std))
	}
	deck := StandardDeckWithJokers()
	if len(deck) != 54 {
		t.Fatalf("StandardDeckWithJokers len = %d, want 54", len(deck))
	}
	for _, jk := range []struct {
		card Card
		code string
	}{
		{RedJoker, "JKR"},
		{BlackJoker, "JKB"},
	} {
		if !jk.card.IsJoker() || !jk.card.Valid() {
			t.Fatalf("expected valid joker for %+v", jk.card)
		}
		if jk.card.String() != jk.code {
			t.Fatalf("String() = %q, want %q", jk.card.String(), jk.code)
		}
		raw, err := json.Marshal(jk.card)
		if err != nil {
			t.Fatalf("Marshal(%s): %v", jk.code, err)
		}
		if string(raw) != `"`+jk.code+`"` {
			t.Fatalf("Marshal(%s) = %s, want %q", jk.code, raw, jk.code)
		}
		var roundTrip Card
		if err := json.Unmarshal(raw, &roundTrip); err != nil {
			t.Fatalf("Unmarshal(%s): %v", jk.code, err)
		}
		if roundTrip != jk.card {
			t.Fatalf("roundTrip = %+v, want %+v", roundTrip, jk.card)
		}
	}
	if (Card{Rank: Ace, Suit: Spades}).IsJoker() {
		t.Fatal("Ace of Spades must not be Joker")
	}
	if (Card{Rank: RankJoker, Suit: Spades}).Valid() {
		t.Fatal("invalid Joker suit must fail Valid()")
	}
}

func TestContextualBanterEventMapping(t *testing.T) {
	eng := NewBanterEngine(77, 1)
	beat := 1
	for _, ev := range []BanterEvent{
		EventCribSkunk,
		EventPegging31,
		EventZeroHand,
		EventHisHeels,
		EventBigMeld,
		EventRummyOut,
		EventBuriedPickup,
	} {
		res, ok := eng.Trigger(beat, beat%2, CharZorp, ev)
		beat++
		if !ok || res.Line == "" || res.LineID == "" {
			t.Fatalf("contextual event %s failed: (%+v, %v)", ev, res, ok)
		}
	}
}
