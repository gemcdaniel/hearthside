package cards

import (
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
)

// Suit represents one of the four standard playing-card suits.
type Suit string

// Standard playing-card suits.
const (
	Clubs    Suit = "C"
	Diamonds Suit = "D"
	Hearts   Suit = "H"
	Spades   Suit = "S"
	// Joker color markers used exclusively when IsJoker() is true.
	SuitRedJoker   Suit = "R"
	SuitBlackJoker Suit = "B"
)

var suitOrder = []Suit{Clubs, Diamonds, Hearts, Spades}

// String returns the compact single-letter suit code.
func (s Suit) String() string {
	return string(s)
}

// Valid reports whether s is one of the four standard suits.
func (s Suit) Valid() bool {
	switch s {
	case Clubs, Diamonds, Hearts, Spades:
		return true
	default:
		return false
	}
}

// SuitIndex returns a canonical 0..3 sort index for the suit.
func (s Suit) SuitIndex() int {
	switch s {
	case Clubs:
		return 0
	case Diamonds:
		return 1
	case Hearts:
		return 2
	case Spades:
		return 3
	default:
		return 4
	}
}

// ParseSuit parses a suit code ("C", "D", "H", "S", case-insensitive).
func ParseSuit(raw string) (Suit, error) {
	s := Suit(strings.ToUpper(strings.TrimSpace(raw)))
	if !s.Valid() {
		return "", fmt.Errorf("invalid suit %q", raw)
	}
	return s, nil
}

// Rank represents a standard playing-card rank (2 through Ace = 14).
type Rank int

// Standard playing-card ranks.
const (
	Two   Rank = 2
	Three Rank = 3
	Four  Rank = 4
	Five  Rank = 5
	Six   Rank = 6
	Seven Rank = 7
	Eight Rank = 8
	Nine  Rank = 9
	Ten   Rank = 10
	Jack  Rank = 11
	Queen Rank = 12
	King  Rank = 13
	Ace   Rank = 14
	// RankJoker represents a wild Joker card (serialized as "JKR" or "JKB").
	RankJoker Rank = 15
)

// Canonical Joker cards for decks with jokers (e.g. Rummy 500 optional rule).
var (
	RedJoker   = Card{Rank: RankJoker, Suit: SuitRedJoker}
	BlackJoker = Card{Rank: RankJoker, Suit: SuitBlackJoker}
)

// Valid reports whether r is in [Two, Ace].
func (r Rank) Valid() bool {
	return r >= Two && r <= Ace
}

// String returns the compact rank token ("2".."10", "J", "Q", "K", "A").
func (r Rank) String() string {
	switch r {
	case Ten:
		return "10"
	case Jack:
		return "J"
	case Queen:
		return "Q"
	case King:
		return "K"
	case Ace:
		return "A"
	default:
		if r >= Two && r <= Nine {
			return fmt.Sprintf("%d", int(r))
		}
		return "?"
	}
}

// ParseRank parses a compact rank token ("2".."10", "J", "Q", "K", "A").
func ParseRank(raw string) (Rank, error) {
	switch strings.ToUpper(strings.TrimSpace(raw)) {
	case "2":
		return Two, nil
	case "3":
		return Three, nil
	case "4":
		return Four, nil
	case "5":
		return Five, nil
	case "6":
		return Six, nil
	case "7":
		return Seven, nil
	case "8":
		return Eight, nil
	case "9":
		return Nine, nil
	case "10", "T":
		return Ten, nil
	case "J":
		return Jack, nil
	case "Q":
		return Queen, nil
	case "K":
		return King, nil
	case "A":
		return Ace, nil
	default:
		return 0, fmt.Errorf("invalid rank %q", raw)
	}
}

// Card represents an immutable standard playing card.
// It serializes to compact JSON strings such as "AS", "10H", "KD", "9C".
type Card struct {
	Rank Rank
	Suit Suit
}

// Valid reports whether c is a valid standard card or a valid Joker card.
func (c Card) Valid() bool {
	if c.IsJoker() {
		return true
	}
	return c.Rank.Valid() && c.Suit.Valid()
}

// IsJoker reports whether c is a Red or Black Joker.
func (c Card) IsJoker() bool {
	return c.Rank == RankJoker && (c.Suit == SuitRedJoker || c.Suit == SuitBlackJoker)
}

// String returns the compact representation (e.g., "AS", "10H", "JKR", "JKB").
func (c Card) String() string {
	if c.IsJoker() {
		if c.Suit == SuitRedJoker {
			return "JKR"
		}
		return "JKB"
	}
	return c.Rank.String() + c.Suit.String()
}

// ParseCard parses a compact card code such as "AS", "10H", "kd", "9C", "JKR", or "JKB".
func ParseCard(raw string) (Card, error) {
	trimmed := strings.ToUpper(strings.TrimSpace(raw))
	if trimmed == "JKR" {
		return RedJoker, nil
	}
	if trimmed == "JKB" {
		return BlackJoker, nil
	}
	if len(trimmed) < 2 || len(trimmed) > 3 {
		return Card{}, fmt.Errorf("invalid card code %q", raw)
	}
	suit, err := ParseSuit(trimmed[len(trimmed)-1:])
	if err != nil {
		return Card{}, fmt.Errorf("invalid card code %q: %w", raw, err)
	}
	rank, err := ParseRank(trimmed[:len(trimmed)-1])
	if err != nil {
		return Card{}, fmt.Errorf("invalid card code %q: %w", raw, err)
	}
	return Card{Rank: rank, Suit: suit}, nil
}

// MarshalJSON encodes c as a compact JSON string (e.g. "AS", "10H").
func (c Card) MarshalJSON() ([]byte, error) {
	if !c.Valid() {
		return nil, fmt.Errorf("cannot marshal invalid card %+v", c)
	}
	return json.Marshal(c.String())
}

// UnmarshalJSON decodes c from a compact JSON string (e.g. "AS", "10H").
func (c *Card) UnmarshalJSON(data []byte) error {
	var raw string
	if err := json.Unmarshal(data, &raw); err != nil {
		return fmt.Errorf("card must be a JSON string: %w", err)
	}
	parsed, err := ParseCard(raw)
	if err != nil {
		return err
	}
	*c = parsed
	return nil
}

// StandardDeck returns a fresh, ordered 52-card standard deck.
func StandardDeck() []Card {
	deck := make([]Card, 0, 52)
	for _, s := range suitOrder {
		for r := Two; r <= Ace; r++ {
			deck = append(deck, Card{Rank: r, Suit: s})
		}
	}
	return deck
}

// StandardDeckWithJokers returns a fresh 54-card deck (52 standard + Red & Black Jokers).
func StandardDeckWithJokers() []Card {
	deck := make([]Card, 0, 54)
	deck = append(deck, StandardDeck()...)
	deck = append(deck, RedJoker, BlackJoker)
	return deck
}

// EuchreDeck returns a fresh, ordered 24-card Euchre deck (9 through Ace in all 4 suits).
func EuchreDeck() []Card {
	deck := make([]Card, 0, 24)
	for _, s := range suitOrder {
		for r := Nine; r <= Ace; r++ {
			deck = append(deck, Card{Rank: r, Suit: s})
		}
	}
	return deck
}

// Shuffle returns a new deterministically shuffled copy of cards using seed.
// The input slice is never mutated.
func Shuffle(cards []Card, seed uint64) []Card {
	out := make([]Card, len(cards))
	copy(out, cards)
	rng := NewRNG(seed)
	for i := len(out) - 1; i > 0; i-- {
		j := rng.Intn(i + 1)
		out[i], out[j] = out[j], out[i]
	}
	return out
}

// Deal distributes cardsPerHand cards round-robin to numHands players and returns
// the dealt hands along with the remaining stock.
func Deal(deck []Card, numHands, cardsPerHand int) ([][]Card, []Card, error) {
	if numHands <= 0 {
		return nil, nil, errors.New("numHands must be positive")
	}
	if cardsPerHand < 0 {
		return nil, nil, errors.New("cardsPerHand cannot be negative")
	}
	needed := numHands * cardsPerHand
	if needed > len(deck) {
		return nil, nil, fmt.Errorf("deck has %d cards, need %d to deal %dx%d", len(deck), needed, numHands, cardsPerHand)
	}
	hands := make([][]Card, numHands)
	for i := range hands {
		hands[i] = make([]Card, 0, cardsPerHand)
	}
	idx := 0
	for round := 0; round < cardsPerHand; round++ {
		for h := 0; h < numHands; h++ {
			hands[h] = append(hands[h], deck[idx])
			idx++
		}
	}
	remaining := make([]Card, len(deck)-idx)
	copy(remaining, deck[idx:])
	return hands, remaining, nil
}

// SortedBySuitRank returns a new slice sorted deterministically by Suit (C,D,H,S) then Rank (2..A).
func SortedBySuitRank(cards []Card) []Card {
	out := make([]Card, len(cards))
	copy(out, cards)
	sort.Slice(out, func(i, j int) bool {
		if out[i].Suit != out[j].Suit {
			return out[i].Suit.SuitIndex() < out[j].Suit.SuitIndex()
		}
		return out[i].Rank < out[j].Rank
	})
	return out
}

// SortedByRankSuit returns a new slice sorted deterministically by Rank (2..A) then Suit (C,D,H,S).
func SortedByRankSuit(cards []Card) []Card {
	out := make([]Card, len(cards))
	copy(out, cards)
	sort.Slice(out, func(i, j int) bool {
		if out[i].Rank != out[j].Rank {
			return out[i].Rank < out[j].Rank
		}
		return out[i].Suit.SuitIndex() < out[j].Suit.SuitIndex()
	})
	return out
}

// HasCard reports whether target appears in hand.
func HasCard(hand []Card, target Card) bool {
	for _, c := range hand {
		if c == target {
			return true
		}
	}
	return false
}

// RemoveCard removes the first occurrence of target from hand and returns
// the resulting slice (a copy when removed) and whether target was found.
func RemoveCard(hand []Card, target Card) ([]Card, bool) {
	for i, c := range hand {
		if c == target {
			out := make([]Card, 0, len(hand)-1)
			out = append(out, hand[:i]...)
			out = append(out, hand[i+1:]...)
			return out, true
		}
	}
	out := make([]Card, len(hand))
	copy(out, hand)
	return out, false
}

// FilterBySuit returns a new slice containing only cards matching suit.
func FilterBySuit(hand []Card, suit Suit) []Card {
	out := make([]Card, 0)
	for _, c := range hand {
		if c.Suit == suit {
			out = append(out, c)
		}
	}
	return out
}

// CountByRank returns a map of Rank to occurrence count in hand.
func CountByRank(hand []Card) map[Rank]int {
	counts := make(map[Rank]int)
	for _, c := range hand {
		counts[c.Rank]++
	}
	return counts
}

// ContainsAll reports whether hand contains every card in required (respecting duplicates).
func ContainsAll(hand []Card, required []Card) bool {
	remaining := make(map[Card]int, len(hand))
	for _, c := range hand {
		remaining[c]++
	}
	for _, req := range required {
		if remaining[req] <= 0 {
			return false
		}
		remaining[req]--
	}
	return true
}
