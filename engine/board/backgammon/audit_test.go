package backgammon

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func bgAuditSeats() []cards.Seat {
	return []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "Bob"},
	}
}

func countCheckers(s *GameState) (int, int) {
	c0, c1 := s.Bar[0]+s.BorneOff[0], s.Bar[1]+s.BorneOff[1]
	for _, v := range s.Points {
		if v > 0 {
			c0 += v
		} else if v < 0 {
			c1 -= v
		}
	}
	return c0, c1
}

func TestBackgammonAuditConservationAndRules(t *testing.T) {
	st, err := NewGame(99, bgAuditSeats(), Options{MatchTarget: 1, DoublingCube: true})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	for step := 0; step < 60; step++ {
		c0, c1 := countCheckers(st)
		if c0 != 15 || c1 != 15 {
			t.Fatalf("checker conservation violated: (%d,%d)", c0, c1)
		}
		if st.Phase == PhaseFinished {
			break
		}
		switch st.Phase {
		case PhaseRolling:
			st, _, err = ApplyAction(st, st.Turn, Action{Type: ActionRoll})
		case PhaseMoving:
			legal := LegalSteps(st)
			if len(legal) == 0 {
				st, _, err = ApplyAction(st, st.Turn, Action{Type: ActionConfirmTurn})
			} else {
				st, _, err = ApplyAction(st, st.Turn, Action{Type: ActionMove, From: legal[0].From, To: legal[0].To, Die: legal[0].Die})
			}
		}
		if err != nil {
			t.Fatalf("step %d failed: %v", step, err)
		}
	}

	// Hit + Undo must NOT inflate BarHits or MoveCount.
	hitSt, _ := NewGame(1, bgAuditSeats(), DefaultOptions())
	hitSt.Points = [24]int{}
	hitSt.Points[5] = 1  // Seat 0 checker
	hitSt.Points[2] = -1 // Seat 1 blot
	hitSt.Points[20] = -14
	hitSt.Points[1] = 14
	hitSt.Turn = 0
	hitSt.Phase = PhaseMoving
	hitSt.Dice = [2]int{3, 1}
	hitSt.RemainingDice = []int{3, 1}

	afterHit, _, err := ApplyAction(hitSt, 0, Action{Type: ActionMove, From: 5, To: 2, Die: 3})
	if err != nil || afterHit.BarHits[0] != 1 || afterHit.MoveCount != 1 {
		t.Fatalf("hit failed: err=%v barHits=%v moveCount=%d", err, afterHit.BarHits, afterHit.MoveCount)
	}
	afterUndo, _, err := ApplyAction(afterHit, 0, Action{Type: ActionUndoStep})
	if err != nil || afterUndo.BarHits[0] != 0 || afterUndo.MoveCount != 0 {
		t.Fatalf("undo must revert barHits and moveCount: err=%v barHits=%v moveCount=%d", err, afterUndo.BarHits, afterUndo.MoveCount)
	}

	// Backgammon win (3x) when loser has checker on bar or in winner home board.
	bgWin, _ := NewGame(2, bgAuditSeats(), Options{MatchTarget: 5, DoublingCube: false})
	bgWin.Points = [24]int{}
	bgWin.BorneOff = [2]int{14, 0}
	bgWin.Points[0] = 1
	bgWin.Bar = [2]int{0, 1}
	bgWin.Points[20] = -14
	bgWin.Turn = 0
	bgWin.Phase = PhaseMoving
	bgWin.RemainingDice = []int{1}
	won, _, err := ApplyAction(bgWin, 0, Action{Type: ActionMove, From: 0, To: BearOffTo, Die: 1})
	if err != nil || won.LastWinType != "backgammon" || won.LastPointsWon != 3 {
		t.Fatalf("expected backgammon 3pt win, got err=%v type=%s pts=%d", err, won.LastWinType, won.LastPointsWon)
	}
}

func TestBackgammonAuditBoundsAndCraftedStates(t *testing.T) {
	st, _ := NewGame(12, bgAuditSeats(), Options{MatchTarget: 1, DoublingCube: true})
	// Forged die not in RemainingDice.
	if _, _, err := ApplyAction(st, st.Turn, Action{Type: ActionMove, From: 23, To: 17, Die: 6}); err == nil {
		// Only valid if 6 happens to be in dice AND legal — test die=9 unconditionally.
		t.Log("die=6 was legal on seed 12")
	}
	if _, _, err := ApplyAction(st, st.Turn, Action{Type: ActionMove, From: 23, To: 14, Die: 9}); err == nil {
		t.Fatal("expected rejection for forged die=9")
	}
	// Crafted CubeOfferer=-1 in cube_response must return error, NEVER panic.
	bad := cloneState(st)
	bad.Phase = PhaseCubeResponse
	bad.CubeOfferer = -1
	if _, _, err := ApplyAction(bad, bad.Turn, Action{Type: ActionAcceptDouble}); err == nil {
		t.Fatal("expected error for invalid cubeOfferer=-1")
	}
	if _, _, err := ApplyAction(bad, bad.Turn, Action{Type: ActionDropDouble}); err == nil {
		t.Fatal("expected error for invalid cubeOfferer=-1 on drop")
	}
	// Malformed JSON payloads must never panic.
	for _, p := range []string{"", "null", "{}", `{"state":{"bar":[-1,0]},"seatIndex":0,"action":{"type":"roll"}}`, `{"state":{"remainingDice":[99]},"seatIndex":0}`} {
		_ = ApplyActionJSON(p)
		_ = SnapshotForSeatJSON(p)
	}

	// Crafted out-of-range point and borneOff counts must be rejected cleanly.
	for _, tc := range []struct {
		name   string
		mutate func(*GameState)
	}{
		{"point99", func(g *GameState) { g.Points[0] = 99 }},
		{"pointNeg99", func(g *GameState) { g.Points[5] = -99 }},
		{"borneOff20", func(g *GameState) { g.BorneOff[0] = 20 }},
		{"bar16", func(g *GameState) { g.Bar[1] = 16 }},
	} {
		crafted := cloneState(st)
		tc.mutate(crafted)
		rawAct, _ := json.Marshal(map[string]any{
			"state": crafted, "seatIndex": crafted.Turn, "action": Action{Type: ActionConfirmTurn},
		})
		if out := ApplyActionJSON(string(rawAct)); !strings.Contains(out, `"ok":false`) {
			t.Fatalf("%s: expected ok:false from ApplyActionJSON, got %s", tc.name, out)
		}
		rawBot, _ := json.Marshal(map[string]any{
			"state": crafted, "seatIndex": crafted.Turn, "characterId": "leo", "difficulty": "medium",
		})
		if out := ComputeBotActionJSON(string(rawBot)); !strings.Contains(out, `"ok":false`) {
			t.Fatalf("%s: expected ok:false from ComputeBotActionJSON, got %s", tc.name, out)
		}
	}

	// CanSeatAct/CanBotAct in PhaseGameOver + SyncSeat.
	goSt := cloneState(st)
	goSt.Phase = PhaseGameOver
	goSt.Turn = 1
	if !goSt.CanSeatAct(0) || !goSt.CanSeatAct(1) {
		t.Fatal("expected both seats allowed to send next_game in PhaseGameOver")
	}
	if goSt.CanBotAct(0) || goSt.CanBotAct(1) {
		t.Fatal("expected CanBotAct=false in PhaseGameOver")
	}
	goSt.SyncSeat(0, cards.Seat{Index: 0, Kind: cards.SeatCPU, DisplayName: "Pip"})
	goSt.SyncSeat(-1, cards.Seat{DisplayName: "Bad"})
	if goSt.Seats[0].DisplayName != "Pip" || goSt.Seats[0].Kind != cards.SeatCPU {
		t.Fatalf("SyncSeat did not update Backgammon seat 0: %+v", goSt.Seats[0])
	}
}
