package dominoes

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func testSeats(n int) []cards.Seat {
	seats := make([]cards.Seat, n)
	for i := 0; i < n; i++ {
		seats[i] = cards.Seat{
			Index:       i,
			Kind:        cards.SeatCPU,
			DisplayName: "Bot",
			Difficulty:  cards.DifficultyMedium,
		}
	}
	return seats
}

func TestTileConservation(t *testing.T) {
	for _, players := range []int{2, 3, 4} {
		for _, mode := range []string{ModeDraw, ModeBlock, ModeAllFives} {
			st, err := NewGame(42, testSeats(players), Options{Mode: mode, TargetScore: 100})
			if err != nil {
				t.Fatalf("NewGame(%d,%s): %v", players, mode, err)
			}
			seen := make(map[string]bool)
			for _, h := range st.Hands {
				for _, tile := range h {
					if seen[tile.ID] {
						t.Fatalf("duplicate tile %s", tile.ID)
					}
					seen[tile.ID] = true
				}
			}
			for _, tile := range st.Boneyard {
				if seen[tile.ID] {
					t.Fatalf("duplicate boneyard tile %s", tile.ID)
				}
				seen[tile.ID] = true
			}
			if len(seen) != 28 {
				t.Fatalf("got %d tiles, want 28 (players=%d mode=%s)", len(seen), players, mode)
			}
		}
	}
}

func TestAllFivesScoringAndDoubleEndMath(t *testing.T) {
	// Single double 5-5 counts as 10.
	c1 := []PlacedTile{{Tile: Tile{ID: "5-5", Low: 5, High: 5}, LeftPip: 5, RightPip: 5, IsDouble: true}}
	if got := OpenEndSum(c1, 5, 5); got != 10 {
		t.Fatalf("single 5-5 OpenEndSum = %d, want 10", got)
	}
	// Perpendicular double 6-6 on left + non-double 3 on right => 12 + 3 = 15.
	c2 := []PlacedTile{
		{Tile: Tile{ID: "6-6", Low: 6, High: 6}, LeftPip: 6, RightPip: 6, IsDouble: true},
		{Tile: Tile{ID: "3-6", Low: 3, High: 6}, LeftPip: 6, RightPip: 3, IsDouble: false},
	}
	if got := OpenEndSum(c2, 6, 3); got != 15 {
		t.Fatalf("double left + 3 right OpenEndSum = %d, want 15", got)
	}
	// Opening All Fives play of 5-5 awards 10 points immediately.
	st, err := NewGame(1, testSeats(2), Options{Mode: ModeAllFives, TargetScore: 100})
	if err != nil {
		t.Fatal(err)
	}
	st.Turn = 0
	st.Hands[0] = []Tile{{ID: "5-5", Low: 5, High: 5}, {ID: "0-1", Low: 0, High: 1}}
	st.Hands[1] = []Tile{{ID: "2-5", Low: 2, High: 5}, {ID: "3-3", Low: 3, High: 3}}
	next, events, err := ApplyAction(st, 0, Action{Type: ActionPlay, TileID: "5-5", End: EndLeft})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	if next.Scores[0] != 10 {
		t.Fatalf("score[0] = %d, want 10", next.Scores[0])
	}
	if len(events) == 0 {
		t.Fatalf("expected banter events for double All Fives play")
	}
}

func TestBlockedRoundResolutionAndTie(t *testing.T) {
	st, err := NewGame(7, testSeats(2), Options{Mode: ModeBlock, TargetScore: 0})
	if err != nil {
		t.Fatal(err)
	}
	st.Chain = []PlacedTile{{Tile: Tile{ID: "6-6", Low: 6, High: 6}, LeftPip: 6, RightPip: 6, IsDouble: true}}
	st.LeftEnd = 6
	st.RightEnd = 6
	st.Boneyard = nil
	st.Turn = 0
	st.Hands[0] = []Tile{{ID: "0-1", Low: 0, High: 1}} // 1 pip
	st.Hands[1] = []Tile{{ID: "2-3", Low: 2, High: 3}} // 5 pips

	st, _, err = ApplyAction(st, 0, Action{Type: ActionPass})
	if err != nil {
		t.Fatal(err)
	}
	st, _, err = ApplyAction(st, 1, Action{Type: ActionPass})
	if err != nil {
		t.Fatal(err)
	}
	if st.Phase != PhaseFinished || st.WinnerSeat != 0 || st.RoundPoints != 4 {
		t.Fatalf("blocked decisive got phase=%s winner=%d pts=%d, want finished/0/4", st.Phase, st.WinnerSeat, st.RoundPoints)
	}

	// Tie case.
	st2, _ := NewGame(7, testSeats(2), Options{Mode: ModeBlock, TargetScore: 0})
	st2.Chain = []PlacedTile{{Tile: Tile{ID: "6-6", Low: 6, High: 6}, LeftPip: 6, RightPip: 6, IsDouble: true}}
	st2.LeftEnd = 6
	st2.RightEnd = 6
	st2.Boneyard = nil
	st2.Turn = 0
	st2.Hands[0] = []Tile{{ID: "0-3", Low: 0, High: 3}} // 3 pips
	st2.Hands[1] = []Tile{{ID: "1-2", Low: 1, High: 2}} // 3 pips
	st2, _, _ = ApplyAction(st2, 0, Action{Type: ActionPass})
	st2, _, _ = ApplyAction(st2, 1, Action{Type: ActionPass})
	if !st2.IsTie || st2.WinnerSeat != -1 || !st2.RoundTied {
		t.Fatalf("blocked tie got isTie=%v winner=%d roundTied=%v", st2.IsTie, st2.WinnerSeat, st2.RoundTied)
	}
}

func TestSnapshotHiddenHandAndBoneyardRedaction(t *testing.T) {
	st, err := NewGame(99, testSeats(3), Options{Mode: ModeDraw, TargetScore: 100})
	if err != nil {
		t.Fatal(err)
	}
	snap := SnapshotForSeat(st, 0)
	raw, err := json.Marshal(snap)
	if err != nil {
		t.Fatal(err)
	}
	s := string(raw)
	if strings.Contains(s, `"boneyard"`) {
		t.Fatalf("snapshot leaked boneyard slice")
	}
	if len(snap.RevealedHands) != 0 {
		t.Fatalf("snapshot revealed hands during playing phase")
	}
	for _, oppTile := range st.Hands[1] {
		if strings.Contains(s, `"`+oppTile.ID+`"`) {
			t.Fatalf("snapshot leaked opponent tile %s", oppTile.ID)
		}
	}
	for _, byTile := range st.Boneyard {
		if strings.Contains(s, `"`+byTile.ID+`"`) {
			t.Fatalf("snapshot leaked boneyard tile %s", byTile.ID)
		}
	}
}

func TestCPUGameCompletionAllDifficulties(t *testing.T) {
	diffs := []cards.Difficulty{cards.DifficultyEasy, cards.DifficultyMedium, cards.DifficultyHard}
	for _, diff := range diffs {
		seats := testSeats(2)
		seats[0].Difficulty = diff
		seats[1].Difficulty = diff
		st, err := NewGame(12345, seats, Options{Mode: ModeAllFives, TargetScore: 100})
		if err != nil {
			t.Fatal(err)
		}
		steps := 0
		for st.Phase != PhaseFinished && steps < 1000 {
			steps++
			if st.Phase == PhaseRoundOver {
				st, _, err = ApplyAction(st, 0, Action{Type: ActionNextRound})
				if err != nil {
					t.Fatalf("next_round err: %v", err)
				}
				continue
			}
			act, err := ComputeBotAction(st, st.Turn, cards.BotConfig{Difficulty: diff})
			if err != nil {
				t.Fatalf("bot err (%s): %v", diff, err)
			}
			st, _, err = ApplyAction(st, st.Turn, act)
			if err != nil {
				t.Fatalf("apply bot action err (%s): %v", diff, err)
			}
		}
		if st.Phase != PhaseFinished {
			t.Fatalf("diff=%s did not finish within %d steps (phase=%s scores=%v)", diff, steps, st.Phase, st.Scores)
		}
	}
}

func TestDrawBlockPassRulesAndMidGameConservation(t *testing.T) {
	// Draw mode: cannot pass while boneyard non-empty; cannot draw when legal play exists;
	// drawing stops immediately once a playable tile is drawn.
	st, err := NewGame(33, testSeats(2), Options{Mode: ModeDraw, TargetScore: 100})
	if err != nil {
		t.Fatal(err)
	}
	st.Turn = 0
	st.Chain = []PlacedTile{{Tile: Tile{ID: "6-6", Low: 6, High: 6}, LeftPip: 6, RightPip: 6, IsDouble: true}}
	st.LeftEnd = 6
	st.RightEnd = 6
	st.Hands[0] = []Tile{{ID: "0-1", Low: 0, High: 1}}
	st.Hands[1] = []Tile{{ID: "0-2", Low: 0, High: 2}}
	st.Boneyard = []Tile{{ID: "3-6", Low: 3, High: 6}, {ID: "1-2", Low: 1, High: 2}}

	if _, _, err := ApplyAction(st, 0, Action{Type: ActionPass}); err == nil {
		t.Fatalf("expected error passing while boneyard non-empty in Draw mode")
	}
	st, _, err = ApplyAction(st, 0, Action{Type: ActionDraw})
	if err != nil {
		t.Fatalf("draw playable tile: %v", err)
	}
	if st.Turn != 0 {
		t.Fatalf("expected turn to remain seat 0 after drawing")
	}
	if _, _, err := ApplyAction(st, 0, Action{Type: ActionDraw}); err == nil {
		t.Fatalf("expected draw rejected once playable tile is in hand")
	}
	if _, _, err := ApplyAction(st, 0, Action{Type: ActionPass}); err == nil {
		t.Fatalf("expected pass rejected once playable tile is in hand")
	}

	// Block mode: draw always rejected; pass rejected when legal play exists.
	stBlock, _ := NewGame(44, testSeats(2), Options{Mode: ModeBlock, TargetScore: 100})
	stBlock.Turn = 0
	stBlock.Chain = []PlacedTile{{Tile: Tile{ID: "4-4", Low: 4, High: 4}, LeftPip: 4, RightPip: 4, IsDouble: true}}
	stBlock.LeftEnd = 4
	stBlock.RightEnd = 4
	stBlock.Hands[0] = []Tile{{ID: "2-4", Low: 2, High: 4}}
	if _, _, err := ApplyAction(stBlock, 0, Action{Type: ActionDraw}); err == nil {
		t.Fatalf("expected draw rejected in Block mode")
	}
	if _, _, err := ApplyAction(stBlock, 0, Action{Type: ActionPass}); err == nil {
		t.Fatalf("expected pass rejected when playable tile exists in Block mode")
	}

	// Mid-game 28-tile conservation after draws + plays across 2-4 players & all modes.
	for _, n := range []int{2, 3, 4} {
		for _, mode := range []string{ModeDraw, ModeBlock, ModeAllFives} {
			g, err := NewGame(uint64(10*n), testSeats(n), Options{Mode: mode, TargetScore: 100})
			if err != nil {
				t.Fatal(err)
			}
			for range 15 {
				if g.Phase != PhasePlaying {
					break
				}
				act, err := ComputeBotAction(g, g.Turn, cards.BotConfig{Difficulty: cards.DifficultyMedium})
				if err != nil {
					t.Fatal(err)
				}
				g, _, err = ApplyAction(g, g.Turn, act)
				if err != nil {
					t.Fatal(err)
				}
				total := len(g.Chain) + len(g.Boneyard)
				for _, h := range g.Hands {
					total += len(h)
				}
				if total != 28 {
					t.Fatalf("tile conservation violated (%dp %s): got %d", n, mode, total)
				}
			}
		}
	}

	// Nil snapshot/summary safety.
	if snap := SnapshotForSeat(nil, 0); snap.MyHand == nil || snap.Chain == nil || snap.LegalPlays == nil {
		t.Fatalf("expected non-nil empty slices on SnapshotForSeat(nil)")
	}
	if sum := Summary(nil); sum.Scores == nil || sum.Highlights == nil {
		t.Fatalf("expected non-nil empty slices on Summary(nil)")
	}
}
