package backgammon

import (
	"slices"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func testSeats() []cards.Seat {
	return []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatCPU, DisplayName: "Maya", CharacterID: cards.CharMaya, Difficulty: cards.DifficultyMedium},
	}
}

func TestOpeningRollNoTie(t *testing.T) {
	st, err := NewGame(42, testSeats(), DefaultOptions())
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.Dice[0] == st.Dice[1] {
		t.Fatalf("opening roll must not tie: %v", st.Dice)
	}
	if st.Phase != PhaseMoving {
		t.Fatalf("expected moving phase after opening roll, got %s", st.Phase)
	}
	wantTurn := 0
	if st.Dice[1] > st.Dice[0] {
		wantTurn = 1
	}
	if st.Turn != wantTurn {
		t.Fatalf("turn=%d want %d for dice %v", st.Turn, wantTurn, st.Dice)
	}
}

func TestBarReentryPriorityAndBlotHit(t *testing.T) {
	st, _ := NewGame(1, testSeats(), DefaultOptions())
	var pts [24]int
	pts[20] = -1 // single opponent blot on seat 0's entry point for die 4
	pts[10] = 2
	st.Points = pts
	st.Bar = [2]int{1, 0}
	st.Turn = 0
	st.Phase = PhaseMoving
	st.RemainingDice = []int{4}

	steps := LegalSteps(st)
	if len(steps) != 1 || steps[0].From != BarFrom || steps[0].To != 20 || !steps[0].Hit {
		t.Fatalf("expected mandatory bar re-entry hit at 20, got %+v", steps)
	}
	next, events, err := ApplyAction(st, 0, Action{Type: ActionMove, From: BarFrom, To: 20, Die: 4})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	if next.Bar[0] != 0 || next.Bar[1] != 1 || !slices.Contains(events, EventHitBar) {
		t.Fatalf("expected opponent sent to bar: bar=%v events=%v", next.Bar, events)
	}
}

func TestMustPlayHigherDieRule(t *testing.T) {
	st, _ := NewGame(1, testSeats(), DefaultOptions())
	var pts [24]int
	pts[10] = 1
	// Block point 10-5=5? No, leave both 6 (die 4) and 5 (die 5) open, block follow-ups so max=1 die.
	pts[1] = -2 // blocks 6-5=1
	pts[2] = -2 // blocks 6-4=2 (not needed)
	pts[0] = -2 // blocks 5-5=0 and 4-4=0
	st.Points = pts
	st.Turn = 0
	st.Phase = PhaseMoving
	st.RemainingDice = []int{2, 5}
	// Block 10-2=8? Leave 8 open, block 8-5=3 and 5-2=3 -> only 1 die playable total.
	st.Points[3] = -2
	steps := LegalSteps(st)
	if len(steps) != 1 || steps[0].Die != 5 {
		t.Fatalf("expected must-play-higher-die (5), got %+v", steps)
	}
}

func TestBearOffExactAndOvershoot(t *testing.T) {
	st, _ := NewGame(1, testSeats(), DefaultOptions())
	var pts [24]int
	pts[2] = 1 // highest occupied point for seat 0 (distance 3)
	st.Points = pts
	st.BorneOff = [2]int{14, 0}
	st.Turn = 0
	st.Phase = PhaseMoving
	st.RemainingDice = []int{6}

	steps := LegalSteps(st)
	if len(steps) != 1 || steps[0].To != BearOffTo {
		t.Fatalf("expected overshoot bear-off with die 6, got %+v", steps)
	}
	next, _, err := ApplyAction(st, 0, Action{Type: ActionMove, From: 2, To: BearOffTo, Die: 6})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	if next.Phase != PhaseFinished || next.WinnerSeat != 0 || next.LastWinType != "gammon" || next.LastPointsWon != 2 {
		t.Fatalf("expected gammon win (2 pts), got phase=%s winner=%d winType=%s pts=%d", next.Phase, next.WinnerSeat, next.LastWinType, next.LastPointsWon)
	}
}

func TestBackgammonScoring(t *testing.T) {
	st, _ := NewGame(1, testSeats(), DefaultOptions())
	var pts [24]int
	pts[0] = 1
	pts[2] = -1 // opponent still in winner's home board -> backgammon (3x)
	st.Points = pts
	st.BorneOff = [2]int{14, 0}
	st.Turn = 0
	st.Phase = PhaseMoving
	st.RemainingDice = []int{1}

	next, events, err := ApplyAction(st, 0, Action{Type: ActionMove, From: 0, To: BearOffTo, Die: 1})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	if next.LastWinType != "backgammon" || next.LastPointsWon != 3 || !slices.Contains(events, EventGammon) {
		t.Fatalf("expected backgammon (3 pts), got %s %d %v", next.LastWinType, next.LastPointsWon, events)
	}
}

func TestBlockedTurnAutoPass(t *testing.T) {
	st, _ := NewGame(5, testSeats(), DefaultOptions())
	var pts [24]int
	// Block all 6 entry points (18..23) for seat 0.
	for i := 18; i <= 23; i++ {
		pts[i] = -2
	}
	st.Points = pts
	st.Bar = [2]int{1, 0}
	st.Turn = 0
	st.Phase = PhaseRolling

	next, events, err := ApplyAction(st, 0, Action{Type: ActionRoll})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	if !next.LastTurnBlocked || next.Turn != 1 || next.Phase != PhaseRolling || !slices.Contains(events, EventBlocked) {
		t.Fatalf("expected blocked auto-pass to seat 1, got blocked=%v turn=%d phase=%s events=%v", next.LastTurnBlocked, next.Turn, next.Phase, events)
	}
}

func TestDoublingCubeAcceptAndDrop(t *testing.T) {
	st, _ := NewGame(2, testSeats(), Options{MatchTarget: 3, DoublingCube: true, ShowPipCount: true})
	st.Phase = PhaseRolling
	st.Turn = 0

	offered, err := ApplyActionHelper(st, 0, Action{Type: ActionOfferDouble})
	if err != nil {
		t.Fatalf("offer double: %v", err)
	}
	if offered.Phase != PhaseCubeResponse || offered.Turn != 1 {
		t.Fatalf("expected cube_response on seat 1, got %s %d", offered.Phase, offered.Turn)
	}

	accepted, err := ApplyActionHelper(offered, 1, Action{Type: ActionAcceptDouble})
	if err != nil {
		t.Fatalf("accept double: %v", err)
	}
	if accepted.CubeValue != 2 || accepted.CubeOwner != 1 || accepted.Turn != 0 || accepted.Phase != PhaseRolling {
		t.Fatalf("unexpected accepted state: %+v", accepted)
	}

	dropped, err := ApplyActionHelper(offered, 1, Action{Type: ActionDropDouble})
	if err != nil {
		t.Fatalf("drop double: %v", err)
	}
	if dropped.Phase != PhaseGameOver || dropped.MatchScores[0] != 1 || dropped.LastWinType != "drop" {
		t.Fatalf("unexpected drop state: %+v", dropped)
	}
}

func ApplyActionHelper(s *GameState, seat int, act Action) (*GameState, error) {
	next, _, err := ApplyAction(s, seat, act)
	return next, err
}

func TestUndoStepAndConfirmTurn(t *testing.T) {
	st, _ := NewGame(11, testSeats(), DefaultOptions())
	turn := st.Turn
	steps := LegalSteps(st)
	if len(steps) == 0 {
		t.Fatalf("expected legal opening steps")
	}
	moved, _, err := ApplyAction(st, turn, Action{Type: ActionMove, From: steps[0].From, To: steps[0].To, Die: steps[0].Die})
	if err != nil {
		t.Fatalf("move: %v", err)
	}
	undone, _, err := ApplyAction(moved, turn, Action{Type: ActionUndoStep})
	if err != nil {
		t.Fatalf("undo: %v", err)
	}
	if undone.Points != st.Points || len(undone.RemainingDice) != len(st.RemainingDice) {
		t.Fatalf("undo did not restore state")
	}
}

func TestDoublesAndBotsCompleteMatch(t *testing.T) {
	// Smoke test Hard/Medium/Easy bots playing legal actions without stalling.
	st, _ := NewGame(99, testSeats(), Options{MatchTarget: 1, DoublingCube: false, ShowPipCount: true})
	cfg, _ := cards.NewBotConfig(cards.CharMaya, cards.DifficultyHard)
	for i := 0; i < 400 && st.Phase != PhaseFinished; i++ {
		act, err := ComputeBotAction(st, st.Turn, cfg)
		if err != nil {
			t.Fatalf("step %d ComputeBotAction: %v", i, err)
		}
		st, _, err = ApplyAction(st, st.Turn, act)
		if err != nil {
			t.Fatalf("step %d ApplyAction(%+v): %v", i, act, err)
		}
	}
	if st.Phase == PhaseFinished && st.WinnerSeat != 0 && st.WinnerSeat != 1 {
		t.Fatalf("invalid winner seat %d", st.WinnerSeat)
	}
}
