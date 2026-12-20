package cards

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestTurnOrder(t *testing.T) {
	if _, err := NewTurnOrder(1, 0); err == nil {
		t.Error("expected error for numSeats=1")
	}
	if _, err := NewTurnOrder(5, 0); err == nil {
		t.Error("expected error for numSeats=5")
	}

	to, err := NewTurnOrder(4, 3)
	if err != nil {
		t.Fatalf("NewTurnOrder error: %v", err)
	}
	if to.Current != 3 || to.Direction != DirClockwise {
		t.Fatalf("unexpected initial TurnOrder: %+v", to)
	}
	if got := to.Next(1); got != 0 {
		t.Fatalf("Next(1) = %d, want 0", got)
	}
	if got := to.Advance(); got != 0 {
		t.Fatalf("Advance() = %d, want 0", got)
	}
	if got := to.Skip(); got != 2 {
		t.Fatalf("Skip() = %d, want 2", got)
	}
	if dir := to.Reverse(); dir != DirCounterClockwise {
		t.Fatalf("Reverse() = %d, want DirCounterClockwise", dir)
	}
	if got := to.Advance(); got != 1 {
		t.Fatalf("counter-clockwise Advance() = %d, want 1", got)
	}
	if got := to.Skip(); got != 3 {
		t.Fatalf("counter-clockwise Skip() = %d, want 3", got)
	}
	if dir := to.Reverse(); dir != DirClockwise {
		t.Fatalf("second Reverse() = %d, want DirClockwise", dir)
	}
}

func TestPartnerOf(t *testing.T) {
	p, ok := PartnerOf(4, 0)
	if !ok || p != 2 {
		t.Fatalf("PartnerOf(4, 0) = (%d, %v), want (2, true)", p, ok)
	}
	p, ok = PartnerOf(4, 1)
	if !ok || p != 3 {
		t.Fatalf("PartnerOf(4, 1) = (%d, %v), want (3, true)", p, ok)
	}
	p, ok = PartnerOf(4, 2)
	if !ok || p != 0 {
		t.Fatalf("PartnerOf(4, 2) = (%d, %v), want (0, true)", p, ok)
	}
	if _, ok := PartnerOf(3, 0); ok {
		t.Error("PartnerOf(3, 0) should return false")
	}
	if _, ok := PartnerOf(4, 4); ok {
		t.Error("PartnerOf(4, 4) should return false")
	}
}

func TestSeatHandSecrecy(t *testing.T) {
	seats := []Seat{
		{
			Index:       0,
			Kind:        SeatHuman,
			UserID:      "u1",
			DisplayName: "Alice",
			Connected:   true,
			Expression:  ExprIdle,
			Hand:        []Card{{Rank: Ace, Suit: Spades}, {Rank: King, Suit: Hearts}},
		},
		{
			Index:       1,
			Kind:        SeatCPU,
			CharacterID: CharZorp,
			DisplayName: "Zorp",
			Difficulty:  DifficultyMedium,
			Connected:   true,
			Hand:        []Card{{Rank: Queen, Suit: Diamonds}},
		},
	}

	raw, err := json.Marshal(seats[0])
	if err != nil {
		t.Fatalf("Marshal(seat) error: %v", err)
	}
	if strings.Contains(string(raw), "AS") || strings.Contains(string(raw), "KH") || strings.Contains(string(raw), `"hand"`) {
		t.Fatalf("Seat JSON leaked hidden hand: %s", raw)
	}

	pub := RedactSeats(seats)
	if pub[0].CardCount != 2 || pub[1].CardCount != 1 {
		t.Fatalf("unexpected CardCounts: %+v", pub)
	}
	if pub[1].Expression != ExprIdle {
		t.Fatalf("empty Expression should default to idle, got %q", pub[1].Expression)
	}

	snap := ViewForSeat(seats, 0)
	if len(snap.MyHand) != 2 || snap.MyHand[0] != (Card{Rank: Ace, Suit: Spades}) {
		t.Fatalf("ViewForSeat(0).MyHand unexpected: %+v", snap.MyHand)
	}
	// Mutating MyHand must not mutate seat.Hand
	snap.MyHand[0] = Card{Rank: Two, Suit: Clubs}
	if seats[0].Hand[0] != (Card{Rank: Ace, Suit: Spades}) {
		t.Fatal("ViewForSeat did not clone viewer hand")
	}

	snapOutOfRange := ViewForSeat(seats, 99)
	if len(snapOutOfRange.MyHand) != 0 {
		t.Fatalf("out-of-range viewer should receive empty hand, got %+v", snapOutOfRange.MyHand)
	}
}
