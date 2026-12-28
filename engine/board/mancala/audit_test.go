package mancala

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func auditSeats() []cards.Seat {
	return []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "Bob"},
	}
}

func sumStones(pits [14]int) int {
	total := 0
	for _, n := range pits {
		total += n
	}
	return total
}

func TestMancalaAuditConservationSweepAndTie(t *testing.T) {
	for _, spp := range []int{3, 4} {
		st, err := NewGame(42+uint64(spp), auditSeats(), Options{StonesPerPit: spp, CaptureRule: true})
		if err != nil {
			t.Fatalf("NewGame(%d): %v", spp, err)
		}
		want := spp * 12
		for step := 0; step < 300 && st.Phase == PhasePlaying; step++ {
			legal := LegalPits(st, st.Turn)
			if len(legal) == 0 {
				t.Fatalf("no legal pits while playing")
			}
			st, _, err = ApplyAction(st, st.Turn, Action{Type: ActionSow, Pit: legal[step%len(legal)]})
			if err != nil {
				t.Fatalf("step %d: %v", step, err)
			}
			if got := sumStones(st.Pits); got != want {
				t.Fatalf("stone conservation violated at step %d: got %d want %d", step, got, want)
			}
		}
		if st.Phase != PhaseFinished {
			t.Fatalf("expected finished game, got %s", st.Phase)
		}
		for i := 0; i < 6; i++ {
			if st.Pits[i] != 0 || st.Pits[7+i] != 0 {
				t.Fatalf("unswept pit remaining: %v", st.Pits)
			}
		}
		if st.Pits[Store0]+st.Pits[Store1] != want {
			t.Fatalf("store total %d != %d", st.Pits[Store0]+st.Pits[Store1], want)
		}
	}

	// Capture must NOT fire when opposite pit is empty.
	noCap, _ := NewGame(1, auditSeats(), Options{StonesPerPit: 4, CaptureRule: true})
	noCap.Pits = [14]int{1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0} // pit 0 -> lands in empty pit 1 (opp 11 is 0)
	next, _, err := ApplyAction(noCap, 0, Action{Type: ActionSow, Pit: 0})
	if err != nil {
		t.Fatalf("noCap sow: %v", err)
	}
	if next.Captures[0] != 0 || next.Pits[Store0] != 0 {
		t.Fatalf("expected no capture when opposite pit empty, got captures=%v store=%d", next.Captures, next.Pits[Store0])
	}

	// Tie sweep.
	tie, _ := NewGame(2, auditSeats(), Options{StonesPerPit: 4, CaptureRule: true})
	tie.Pits = [14]int{0, 0, 0, 0, 0, 1, 23, 0, 0, 0, 0, 0, 24, 0}
	fin, _, err := ApplyAction(tie, 0, Action{Type: ActionSow, Pit: 5})
	if err != nil {
		t.Fatalf("tie sow: %v", err)
	}
	if !fin.IsTie || fin.WinnerSeat != -1 {
		t.Fatalf("expected tie (24-24), got isTie=%v winner=%d stores=[%d,%d]", fin.IsTie, fin.WinnerSeat, fin.Pits[Store0], fin.Pits[Store1])
	}
}

func TestMancalaAuditBoundsAndMalformedJSON(t *testing.T) {
	st, _ := NewGame(7, auditSeats(), DefaultOptions())
	badPits := []int{-100, -1, Store0, 7, 12, Store1, 99}
	for _, pit := range badPits {
		if _, _, err := ApplyAction(st, 0, Action{Type: ActionSow, Pit: pit}); err == nil {
			t.Fatalf("expected rejection for pit %d", pit)
		}
	}
	// Wrong turn.
	if _, _, err := ApplyAction(st, 1, Action{Type: ActionSow, Pit: 7}); err == nil {
		t.Fatal("expected rejection for wrong seat turn")
	}
	// Malformed JSON payloads must never panic.
	payloads := []string{
		"", "null", "{}", `{"action":null}`, `{"action":{"type":"sow"}}`,
		`{"state":{"pits":[-5]},"seatIndex":0,"action":{"type":"sow","pit":0}}`,
		`{"state":null,"seatIndex":9,"action":{"type":"hack","pit":-1}}`,
	}
	for _, p := range payloads {
		_ = ApplyActionJSON(p)
		_ = SnapshotForSeatJSON(p)
	}

	// SyncSeat updates seat metadata and ignores out-of-range indices.
	st.SyncSeat(1, cards.Seat{Index: 1, Kind: cards.SeatCPU, DisplayName: "Zorp"})
	st.SyncSeat(-1, cards.Seat{DisplayName: "Bad"})
	st.SyncSeat(5, cards.Seat{DisplayName: "Bad"})
	if st.Seats[1].DisplayName != "Zorp" || st.Seats[1].Kind != cards.SeatCPU {
		t.Fatalf("SyncSeat did not update Mancala seat 1: %+v", st.Seats[1])
	}
}
