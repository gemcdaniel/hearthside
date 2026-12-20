package cards

import (
	"encoding/json"
	"reflect"
	"testing"
)

func TestStandardAndEuchreDecks(t *testing.T) {
	std := StandardDeck()
	if len(std) != 52 {
		t.Fatalf("StandardDeck len = %d, want 52", len(std))
	}
	seenStd := make(map[Card]bool, len(std))
	for _, c := range std {
		if !c.Valid() {
			t.Fatalf("invalid card in StandardDeck: %+v", c)
		}
		if seenStd[c] {
			t.Fatalf("duplicate card in StandardDeck: %s", c)
		}
		seenStd[c] = true
	}

	euchre := EuchreDeck()
	if len(euchre) != 24 {
		t.Fatalf("EuchreDeck len = %d, want 24", len(euchre))
	}
	seenEuchre := make(map[Card]bool, len(euchre))
	for _, c := range euchre {
		if !c.Valid() || c.Rank < Nine {
			t.Fatalf("unexpected card in EuchreDeck: %s", c)
		}
		if seenEuchre[c] {
			t.Fatalf("duplicate card in EuchreDeck: %s", c)
		}
		seenEuchre[c] = true
	}
}

func TestCardJSONAndParse(t *testing.T) {
	cases := []struct {
		code string
		want Card
	}{
		{"AS", Card{Rank: Ace, Suit: Spades}},
		{"10H", Card{Rank: Ten, Suit: Hearts}},
		{"th", Card{Rank: Ten, Suit: Hearts}},
		{" kd ", Card{Rank: King, Suit: Diamonds}},
		{"9C", Card{Rank: Nine, Suit: Clubs}},
		{"2S", Card{Rank: Two, Suit: Spades}},
	}
	for _, tc := range cases {
		got, err := ParseCard(tc.code)
		if err != nil {
			t.Fatalf("ParseCard(%q) unexpected error: %v", tc.code, err)
		}
		if got != tc.want {
			t.Fatalf("ParseCard(%q) = %+v, want %+v", tc.code, got, tc.want)
		}
		data, err := json.Marshal(got)
		if err != nil {
			t.Fatalf("Marshal(%v) error: %v", got, err)
		}
		var roundTrip Card
		if err := json.Unmarshal(data, &roundTrip); err != nil {
			t.Fatalf("Unmarshal(%s) error: %v", data, err)
		}
		if roundTrip != got {
			t.Fatalf("JSON round-trip = %v, want %v", roundTrip, got)
		}
	}

	invalidCodes := []string{"", "A", "100S", "1S", "11H", "AX", "ZZ"}
	for _, bad := range invalidCodes {
		if _, err := ParseCard(bad); err == nil {
			t.Errorf("ParseCard(%q) expected error, got nil", bad)
		}
		var c Card
		raw, _ := json.Marshal(bad)
		if err := json.Unmarshal(raw, &c); err == nil {
			t.Errorf("UnmarshalJSON(%s) expected error, got nil", raw)
		}
	}

	var badType Card
	if err := json.Unmarshal([]byte(`123`), &badType); err == nil {
		t.Error("UnmarshalJSON(123) expected error, got nil")
	}
	if _, err := json.Marshal(Card{Rank: 1, Suit: Spades}); err == nil {
		t.Error("MarshalJSON(invalid card) expected error, got nil")
	}
}

func TestShuffleDeterministicAndPure(t *testing.T) {
	orig := StandardDeck()
	snapshot := append([]Card(nil), orig...)

	s1 := Shuffle(orig, 42)
	s2 := Shuffle(orig, 42)
	s3 := Shuffle(orig, 99)

	if !reflect.DeepEqual(orig, snapshot) {
		t.Fatal("Shuffle mutated input slice")
	}
	if !reflect.DeepEqual(s1, s2) {
		t.Fatal("Shuffle with same seed produced different results")
	}
	if reflect.DeepEqual(s1, orig) {
		t.Fatal("Shuffle returned unshuffled deck")
	}
	if reflect.DeepEqual(s1, s3) {
		t.Fatal("Shuffle with different seeds produced identical decks")
	}
	if !ContainsAll(s1, orig) || len(s1) != len(orig) {
		t.Fatal("Shuffled deck does not contain exact same cards")
	}
}

func TestDeal(t *testing.T) {
	deck := StandardDeck()
	hands, stock, err := Deal(deck, 4, 5)
	if err != nil {
		t.Fatalf("Deal error: %v", err)
	}
	if len(hands) != 4 {
		t.Fatalf("len(hands) = %d, want 4", len(hands))
	}
	for i, h := range hands {
		if len(h) != 5 {
			t.Fatalf("hand %d len = %d, want 5", i, len(h))
		}
	}
	if len(stock) != 32 {
		t.Fatalf("len(stock) = %d, want 32", len(stock))
	}
	// Round-robin check: hand 0 gets deck[0], deck[4], ...
	if hands[0][0] != deck[0] || hands[0][1] != deck[4] || hands[1][0] != deck[1] {
		t.Fatalf("Deal did not distribute round-robin")
	}

	if _, _, err := Deal(deck, 0, 5); err == nil {
		t.Error("expected error for numHands=0")
	}
	if _, _, err := Deal(deck, 4, -1); err == nil {
		t.Error("expected error for negative cardsPerHand")
	}
	if _, _, err := Deal(deck, 4, 14); err == nil {
		t.Error("expected error when deck too small")
	}
}

func TestSortingAndHandHelpers(t *testing.T) {
	hand := []Card{
		{Rank: Ace, Suit: Spades},
		{Rank: Two, Suit: Hearts},
		{Rank: Two, Suit: Clubs},
		{Rank: Ace, Suit: Hearts},
		{Rank: King, Suit: Diamonds},
	}

	bySuit := SortedBySuitRank(hand)
	wantBySuit := []Card{
		{Rank: Two, Suit: Clubs},
		{Rank: King, Suit: Diamonds},
		{Rank: Two, Suit: Hearts},
		{Rank: Ace, Suit: Hearts},
		{Rank: Ace, Suit: Spades},
	}
	if !reflect.DeepEqual(bySuit, wantBySuit) {
		t.Fatalf("SortedBySuitRank = %v, want %v", bySuit, wantBySuit)
	}

	byRank := SortedByRankSuit(hand)
	wantByRank := []Card{
		{Rank: Two, Suit: Clubs},
		{Rank: Two, Suit: Hearts},
		{Rank: King, Suit: Diamonds},
		{Rank: Ace, Suit: Hearts},
		{Rank: Ace, Suit: Spades},
	}
	if !reflect.DeepEqual(byRank, wantByRank) {
		t.Fatalf("SortedByRankSuit = %v, want %v", byRank, wantByRank)
	}

	if !HasCard(hand, Card{Rank: King, Suit: Diamonds}) {
		t.Error("HasCard failed for present card")
	}
	if HasCard(hand, Card{Rank: Queen, Suit: Spades}) {
		t.Error("HasCard returned true for absent card")
	}

	removed, ok := RemoveCard(hand, Card{Rank: Ace, Suit: Spades})
	if !ok || len(removed) != len(hand)-1 || HasCard(removed, Card{Rank: Ace, Suit: Spades}) {
		t.Fatalf("RemoveCard failed: ok=%v removed=%v", ok, removed)
	}
	if len(hand) != 5 {
		t.Fatal("RemoveCard mutated original hand")
	}
	same, ok := RemoveCard(hand, Card{Rank: Three, Suit: Clubs})
	if ok || len(same) != len(hand) {
		t.Fatalf("RemoveCard absent card returned ok=%v len=%d", ok, len(same))
	}

	hearts := FilterBySuit(hand, Hearts)
	if len(hearts) != 2 {
		t.Fatalf("FilterBySuit(Hearts) len = %d, want 2", len(hearts))
	}

	counts := CountByRank(hand)
	if counts[Two] != 2 || counts[Ace] != 2 || counts[King] != 1 {
		t.Fatalf("CountByRank unexpected: %+v", counts)
	}

	if !ContainsAll(hand, []Card{{Rank: Two, Suit: Hearts}, {Rank: Ace, Suit: Spades}}) {
		t.Error("ContainsAll failed for valid subset")
	}
	if ContainsAll(hand, []Card{{Rank: Two, Suit: Hearts}, {Rank: Two, Suit: Hearts}}) {
		t.Error("ContainsAll failed to respect duplicate counts")
	}
}
