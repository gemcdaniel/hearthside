package trail

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func testSeats(n int) []cards.Seat {
	seats := make([]cards.Seat, n)
	for i := range n {
		kind := cards.SeatHuman
		if i > 0 {
			kind = cards.SeatCPU
		}
		seats[i] = cards.Seat{Index: i, Kind: kind, DisplayName: "P"}
	}
	return seats
}

func TestAllBoardDefinitionsValid(t *testing.T) {
	expectedLen := map[BoardTheme]int{
		ThemeCandyKingdom:      55,
		ThemeEnchantedWoodland: 55,
		ThemeStarlightSpaceway: 80,
	}
	for _, theme := range AllThemes() {
		board := GetBoardDef(theme)
		if len(board.Tiles) != expectedLen[theme] {
			t.Fatalf("%s: expected %d tiles, got %d", theme, expectedLen[theme], len(board.Tiles))
		}
		if board.FinishIndex != len(board.Tiles)-1 {
			t.Fatalf("%s: bad finishIndex %d", theme, board.FinishIndex)
		}
		if len(board.Pawns) != 4 {
			t.Fatalf("%s: expected 4 pawns, got %d", theme, len(board.Pawns))
		}
		if len(board.Landmarks) != 4 {
			t.Fatalf("%s: expected 4 landmarks, got %d", theme, len(board.Landmarks))
		}
		if len(board.Shortcuts) != 2 {
			t.Fatalf("%s: expected 2 shortcuts, got %d", theme, len(board.Shortcuts))
		}
		if len(board.StickySpaces) != 2 {
			t.Fatalf("%s: expected 2 sticky spaces, got %d", theme, len(board.StickySpaces))
		}

		colorCounts := map[TileColor]int{}
		for _, tile := range board.Tiles {
			if tile.Kind == "color" || tile.Kind == "landmark" {
				if tile.Color == "" {
					t.Fatalf("%s tile %d (%s): missing painted color", theme, tile.Index, tile.Kind)
				}
				colorCounts[tile.Color]++
				if tile.Shape != ShapeForColor(tile.Color) {
					t.Fatalf("%s tile %d: shape %q mismatch for color %q", theme, tile.Index, tile.Shape, tile.Color)
				}
			}
		}
		for _, spec := range AllColors {
			if colorCounts[spec.Color] < 8 {
				t.Fatalf("%s: too few %s tiles (%d)", theme, spec.Color, colorCounts[spec.Color])
			}
		}

		// Ensure no shortcut cycles and endpoints stay inside color tiles (no overlap with landmarks/sticky).
		seenFrom := map[int]bool{}
		seenTo := map[int]bool{}
		for _, sc := range board.Shortcuts {
			if sc.From <= 0 || sc.To <= sc.From || sc.To >= board.FinishIndex {
				t.Fatalf("%s: invalid shortcut %+v", theme, sc)
			}
			if seenFrom[sc.From] || seenTo[sc.To] || seenFrom[sc.To] {
				t.Fatalf("%s: overlapping/cyclic shortcut %+v", theme, sc)
			}
			seenFrom[sc.From] = true
			seenTo[sc.To] = true
			if board.Tiles[sc.From].Kind != "color" || board.Tiles[sc.To].Kind != "color" {
				t.Fatalf("%s: shortcut endpoint not color tile: %+v", theme, sc)
			}
			if board.Tiles[sc.To].StickyName != "" {
				t.Fatalf("%s: shortcut lands on sticky space: %+v", theme, sc)
			}
		}

		// Ensure landmarks and sticky spaces don't overlap.
		for _, lm := range board.Landmarks {
			if lm.Index <= 0 || lm.Index >= board.FinishIndex {
				t.Fatalf("%s: invalid landmark index %+v", theme, lm)
			}
			if board.Tiles[lm.Index].Kind != "landmark" || board.Tiles[lm.Index].StickyName != "" {
				t.Fatalf("%s: landmark overlaps sticky or wrong kind: %+v", theme, lm)
			}
		}
		for _, stIdx := range board.StickySpaces {
			if stIdx <= 0 || stIdx >= board.FinishIndex {
				t.Fatalf("%s: invalid sticky index %d", theme, stIdx)
			}
			if board.Tiles[stIdx].Kind != "color" || board.Tiles[stIdx].ShortcutTo > 0 {
				t.Fatalf("%s: sticky overlaps landmark/shortcut at %d", theme, stIdx)
			}
		}
	}
}

func TestSingleAndDoubleColorMovementAndShortcut(t *testing.T) {
	st, err := NewGame(42, testSeats(2), DefaultOptions())
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	board := GetBoardDef(ThemeCandyKingdom)

	// Force a single red card -> lands on tile 0 (red).
	st.Deck = []Card{{ID: "test-1", Kind: CardKindSingle, Color: ColorRed, Shape: ShapeCircle}}
	st, _, err = ApplyAction(st, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("single red: %v", err)
	}
	if st.Positions[0] != 0 || len(st.LastMove.HopPath) != 1 {
		t.Fatalf("expected pos 0 & hopPath [0], got pos=%d hop=%v", st.Positions[0], st.LastMove.HopPath)
	}

	// Force a single green card from start for seat 1 (tile 5 is green shortcut entrance -> 21).
	st.Deck = []Card{{ID: "test-2", Kind: CardKindSingle, Color: ColorGreen, Shape: ShapeTriangle}}
	st, events, err := ApplyAction(st, 1, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("shortcut move: %v", err)
	}
	if board.Tiles[5].ShortcutTo != 21 {
		t.Fatalf("expected candy tile 5 shortcut to 21, got %+v", board.Tiles[5])
	}
	if st.LastMove.ShortcutTaken == nil || st.LastMove.ShortcutTaken.From != 5 || st.LastMove.ShortcutTaken.To != 21 {
		t.Fatalf("expected Rainbow Bridge shortcut 5->21, got %+v", st.LastMove.ShortcutTaken)
	}
	if st.Positions[1] != 21 || st.ShortcutsTaken[1] != 1 {
		t.Fatalf("expected seat 1 at 21 with 1 shortcut, got pos=%d sc=%d", st.Positions[1], st.ShortcutsTaken[1])
	}
	foundShortcutEvent := false
	for _, ev := range events {
		if ev == EventTrailShortcut {
			foundShortcutEvent = true
		}
	}
	if !foundShortcutEvent {
		t.Fatalf("expected trail_shortcut event, got %v", events)
	}

	// Force double orange for seat 0 from pos 0 -> 2nd orange tile ahead.
	expected, _ := findNextColorTile(board, 0, ColorOrange, 2)
	st.Deck = []Card{{ID: "test-3", Kind: CardKindDouble, Color: ColorOrange, Shape: ShapeStar}}
	st, events, err = ApplyAction(st, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("double orange: %v", err)
	}
	if st.Positions[0] != expected || len(st.LastMove.HopPath) != expected {
		t.Fatalf("expected pos=%d hopLen=%d, got pos=%d hop=%v", expected, expected, st.Positions[0], st.LastMove.HopPath)
	}
	hasDouble := false
	for _, ev := range events {
		if ev == EventTrailDoubleCard {
			hasDouble = true
		}
	}
	if !hasDouble {
		t.Fatalf("expected trail_double_card event, got %v", events)
	}
}

func TestForwardOnlyLandmarksOnAndOff(t *testing.T) {
	// Forward-only ON (default): stays put when already past the landmark.
	optsOn := DefaultOptions()
	optsOn.ForwardOnlyLandmarks = true
	stOn, err := NewGame(7, testSeats(2), optsOn)
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	stOn.Positions[0] = 20
	stOn.Deck = []Card{{ID: "lm-1", Kind: CardKindLandmark, LandmarkID: "peppermint_woods", LandmarkName: "Peppermint Woods"}}
	stOn, _, err = ApplyAction(stOn, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("ApplyAction forward-only: %v", err)
	}
	if stOn.Positions[0] != 20 || !stOn.LastMove.LandmarkStayedPut || stOn.LastMove.LandmarkJumped {
		t.Fatalf("expected stay put at 20, got pos=%d move=%+v", stOn.Positions[0], stOn.LastMove)
	}

	// Forward-only OFF: classic send-back rule.
	optsOff := DefaultOptions()
	optsOff.ForwardOnlyLandmarks = false
	stOff, err := NewGame(7, testSeats(2), optsOff)
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	stOff.Positions[0] = 20
	stOff.Deck = []Card{{ID: "lm-2", Kind: CardKindLandmark, LandmarkID: "peppermint_woods", LandmarkName: "Peppermint Woods"}}
	stOff, events, err := ApplyAction(stOff, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("ApplyAction send-back: %v", err)
	}
	if stOff.Positions[0] != 2 || !stOff.LastMove.LandmarkJumped || stOff.LastMove.LandmarkDirection != "backward" {
		t.Fatalf("expected jump back to 2, got pos=%d move=%+v", stOff.Positions[0], stOff.LastMove)
	}
	hasBack := false
	for _, ev := range events {
		if ev == EventTrailLandmarkBack {
			hasBack = true
		}
	}
	if !hasBack {
		t.Fatalf("expected trail_landmark_back event, got %v", events)
	}
}

func TestStickySpacesSkipAndDisable(t *testing.T) {
	board := GetBoardDef(ThemeCandyKingdom)
	stickyIdx := board.StickySpaces[0]
	prevColor := board.Tiles[stickyIdx-1].Color

	// Sticky ON: landing on stickyIdx traps seat 0 and skips their next turn.
	st, err := NewGame(11, testSeats(3), DefaultOptions())
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.Positions[0] = stickyIdx - 2
	st.Deck = []Card{{ID: "st-1", Kind: CardKindSingle, Color: prevColor, Shape: ShapeForColor(prevColor)}}
	// Wait: find exact color of stickyIdx itself.
	stickyColor := board.Tiles[stickyIdx].Color
	st.Deck = []Card{{ID: "st-1", Kind: CardKindSingle, Color: stickyColor, Shape: ShapeForColor(stickyColor)}}
	st, _, err = ApplyAction(st, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("sticky hit: %v", err)
	}
	if st.Positions[0] != stickyIdx || !st.LastMove.StickyTriggered || !st.StickyTrapped[0] {
		t.Fatalf("expected trapped at %d, got pos=%d move=%+v trapped=%v", stickyIdx, st.Positions[0], st.LastMove, st.StickyTrapped)
	}
	// Seat 1 moves -> turn goes to Seat 2.
	st, _, err = ApplyAction(st, 1, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("seat 1 move: %v", err)
	}
	if st.Turn != 2 {
		t.Fatalf("expected turn 2, got %d", st.Turn)
	}
	// Seat 2 moves -> Seat 0 is skipped & freed, so turn lands on Seat 1!
	st, _, err = ApplyAction(st, 2, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("seat 2 move: %v", err)
	}
	if st.Turn != 1 || st.StickyTrapped[0] || !st.LastMove.SkippedStickyTurn || st.StickyEscapes[0] != 1 {
		t.Fatalf("expected seat 0 skipped & freed (turn=1), got turn=%d trapped=%v move=%+v", st.Turn, st.StickyTrapped, st.LastMove)
	}

	// Sticky OFF: landing on stickyIdx does NOT trap player.
	optsOff := DefaultOptions()
	optsOff.StickySpaces = false
	stOff, err := NewGame(11, testSeats(2), optsOff)
	if err != nil {
		t.Fatalf("NewGame sticky off: %v", err)
	}
	stOff.Positions[0] = stickyIdx - 2
	stOff.Deck = []Card{{ID: "st-2", Kind: CardKindSingle, Color: stickyColor, Shape: ShapeForColor(stickyColor)}}
	stOff, _, err = ApplyAction(stOff, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("sticky off move: %v", err)
	}
	if stOff.StickyTrapped[0] || stOff.LastMove.StickyTriggered {
		t.Fatalf("expected no sticky trap when disabled, got %+v", stOff.LastMove)
	}
}

func TestExactFinishOnAndOff(t *testing.T) {
	board := GetBoardDef(ThemeCandyKingdom)
	nonExactColor := ColorRed
	if board.ExactFinishColor == ColorRed {
		nonExactColor = ColorBlue
	}

	// ExactFinish OFF: any color past final stretch reaches Finish and wins.
	optsOff := DefaultOptions()
	optsOff.ExactFinish = false
	stOff, err := NewGame(3, testSeats(2), optsOff)
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	stOff.Positions[0] = board.FinishIndex - 1
	stOff.Deck = []Card{{ID: "fin-1", Kind: CardKindSingle, Color: nonExactColor, Shape: ShapeForColor(nonExactColor)}}
	stOff, _, err = ApplyAction(stOff, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("finish off: %v", err)
	}
	if stOff.Phase != PhaseFinished || stOff.WinnerSeat != 0 || stOff.Positions[0] != board.FinishIndex {
		t.Fatalf("expected win with ExactFinish=false, got phase=%s pos=%d", stOff.Phase, stOff.Positions[0])
	}

	// ExactFinish ON: non-matching color stays put; matching color wins.
	optsOn := DefaultOptions()
	optsOn.ExactFinish = true
	stOn, err := NewGame(3, testSeats(2), optsOn)
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	stOn.Positions[0] = board.FinishIndex - 1
	stOn.Deck = []Card{{ID: "fin-2", Kind: CardKindSingle, Color: nonExactColor, Shape: ShapeForColor(nonExactColor)}}
	stOn, _, err = ApplyAction(stOn, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("exact blocked: %v", err)
	}
	if stOn.Phase != PhasePlaying || !stOn.LastMove.ExactFinishBlocked || stOn.Positions[0] != board.FinishIndex-1 {
		t.Fatalf("expected exactFinishBlocked, got phase=%s pos=%d move=%+v", stOn.Phase, stOn.Positions[0], stOn.LastMove)
	}
	stOn.Turn = 0
	stOn.Deck = []Card{{ID: "fin-3", Kind: CardKindSingle, Color: board.ExactFinishColor, Shape: board.ExactFinishShape}}
	stOn, _, err = ApplyAction(stOn, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("exact win: %v", err)
	}
	if stOn.Phase != PhaseFinished || stOn.WinnerSeat != 0 {
		t.Fatalf("expected win with exact color, got phase=%s winner=%d", stOn.Phase, stOn.WinnerSeat)
	}
}

func TestDeckExhaustionReshufflesAndSnapshotRedactsDeck(t *testing.T) {
	st, err := NewGame(99, testSeats(2), DefaultOptions())
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	// Empty deck with 2 discards to force reshuffle on next draw.
	st.Deck = []Card{}
	st.Discard = []Card{
		{ID: "r1", Kind: CardKindSingle, Color: ColorRed, Shape: ShapeCircle},
		{ID: "r2", Kind: CardKindSingle, Color: ColorBlue, Shape: ShapeHeart},
	}
	st, _, err = ApplyAction(st, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("reshuffle draw: %v", err)
	}
	if !st.LastMove.Reshuffled || st.ReshuffleCount != 1 || len(st.Deck) != 1 || len(st.Discard) != 1 {
		t.Fatalf("unexpected reshuffle state: reshuffled=%v count=%d deck=%d discard=%d", st.LastMove.Reshuffled, st.ReshuffleCount, len(st.Deck), len(st.Discard))
	}

	snap := SnapshotForSeat(st, 0)
	b, err := json.Marshal(snap)
	if err != nil {
		t.Fatalf("marshal snapshot: %v", err)
	}
	js := string(b)
	if strings.Contains(js, `"deck":[`) || strings.Contains(js, `"discard":[`) {
		t.Fatalf("snapshot leaked deck/discard array: %s", js)
	}
	if snap.DeckCount != 1 || snap.DiscardCount != 1 {
		t.Fatalf("expected deckCount=1 discardCount=1, got %d/%d", snap.DeckCount, snap.DiscardCount)
	}
}

func TestFullFourPlayerDeterministicMatchAndSyncSeat(t *testing.T) {
	st, err := NewGame(20261229, testSeats(4), Options{Theme: ThemeStarlightSpaceway, ForwardOnlyLandmarks: true, StickySpaces: true})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.SyncSeat(2, cards.Seat{Kind: cards.SeatCPU, DisplayName: "Zorp"})
	if st.Seats[2].DisplayName != "Zorp" || st.Seats[2].Index != 2 {
		t.Fatalf("SyncSeat failed: %+v", st.Seats[2])
	}
	for i := range 200 {
		if st.Phase == PhaseFinished {
			break
		}
		seat := st.Turn
		act, err := ComputeBotAction(st, seat, cards.BotConfig{Difficulty: cards.DifficultyMedium})
		if err != nil {
			t.Fatalf("step %d bot: %v", i, err)
		}
		st, _, err = ApplyAction(st, seat, act)
		if err != nil {
			t.Fatalf("step %d apply: %v", i, err)
		}
	}
	if st.Phase != PhaseFinished || st.WinnerSeat < 0 || st.WinnerSeat >= 4 {
		t.Fatalf("expected match finish in 200 moves, got phase=%s winner=%d positions=%v", st.Phase, st.WinnerSeat, st.Positions)
	}
}

func TestClassicStickyMode(t *testing.T) {
	board := GetBoardDef(ThemeCandyKingdom)
	stickyIdx := board.StickySpaces[0]
	stickyColor := board.Tiles[stickyIdx].Color
	otherColor := ColorRed
	if stickyColor == ColorRed {
		otherColor = ColorBlue
	}

	opts := DefaultOptions()
	opts.StickyMode = "classic"
	st, err := NewGame(19, testSeats(2), opts)
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.Positions[0] = stickyIdx
	st.StickyTrapped[0] = true

	// Non-matching color keeps seat 0 trapped at stickyIdx.
	st.Deck = []Card{{ID: "c-1", Kind: CardKindSingle, Color: otherColor, Shape: ShapeForColor(otherColor)}}
	st, _, err = ApplyAction(st, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("classic stuck: %v", err)
	}
	if !st.StickyTrapped[0] || st.Positions[0] != stickyIdx || !st.LastMove.SkippedStickyTurn || st.Turn != 1 {
		t.Fatalf("expected stay trapped, got pos=%d trapped=%v turn=%d move=%+v", st.Positions[0], st.StickyTrapped[0], st.Turn, st.LastMove)
	}

	// Matching color escapes and advances forward!
	st.Turn = 0
	st.Deck = []Card{{ID: "c-2", Kind: CardKindSingle, Color: stickyColor, Shape: ShapeForColor(stickyColor)}}
	st, _, err = ApplyAction(st, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("classic escape: %v", err)
	}
	if st.StickyTrapped[0] || st.Positions[0] <= stickyIdx || st.StickyEscapes[0] != 1 {
		t.Fatalf("expected escape forward, got pos=%d trapped=%v escapes=%d", st.Positions[0], st.StickyTrapped[0], st.StickyEscapes[0])
	}
}

func TestSnapshotEmptyHopPathMarshalsAsArray(t *testing.T) {
	board := GetBoardDef(ThemeCandyKingdom)
	lm := board.Landmarks[0]

	opts := DefaultOptions()
	opts.ForwardOnlyLandmarks = true
	st, err := NewGame(42, testSeats(2), opts)
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	// Seat 0 already past landmark -> zero-hop move with ForwardOnlyLandmarks=true.
	st.Positions[0] = lm.Index + 2
	st.Deck = []Card{{
		ID:           "lm-stay",
		Kind:         CardKindLandmark,
		LandmarkID:   lm.ID,
		LandmarkName: lm.Name,
	}}
	st, _, err = ApplyAction(st, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("ApplyAction: %v", err)
	}
	if !st.LastMove.LandmarkStayedPut || len(st.LastMove.HopPath) != 0 {
		t.Fatalf("expected zero-hop landmark stay, got %+v", st.LastMove)
	}

	snap := SnapshotForSeat(st, 0)
	b, err := json.Marshal(snap)
	if err != nil {
		t.Fatalf("json.Marshal snapshot: %v", err)
	}
	js := string(b)
	if strings.Contains(js, `"hopPath":null`) {
		t.Fatalf("snapshot marshaled hopPath as null: %s", js)
	}
	if !strings.Contains(js, `"hopPath":[]`) {
		t.Fatalf("expected snapshot to contain \"hopPath\":[], got: %s", js)
	}
}

func TestAuditEdgeCasesDeckRebuildStickyBoundsAndNilSlices(t *testing.T) {
	// Empty deck AND empty discard rebuilds full deck without panic.
	st, err := NewGame(77, testSeats(2), DefaultOptions())
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.Deck = []Card{}
	st.Discard = []Card{}
	st, _, err = ApplyAction(st, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("empty deck+discard draw: %v", err)
	}
	if !st.LastMove.Reshuffled || len(st.Deck) != 57 || len(st.Discard) != 1 {
		t.Fatalf("expected rebuilt 58-card deck (57 left, 1 discarded), got reshuffled=%v deck=%d discard=%d", st.LastMove.Reshuffled, len(st.Deck), len(st.Discard))
	}

	// Classic sticky mode with corrupted trapped flag at StartPosition (-1) must not panic.
	optsClassic := DefaultOptions()
	optsClassic.StickyMode = "classic"
	stClassic, err := NewGame(5, testSeats(2), optsClassic)
	if err != nil {
		t.Fatalf("NewGame classic: %v", err)
	}
	stClassic.StickyTrapped[0] = true
	stClassic.Positions[0] = StartPosition
	stClassic.Deck = []Card{{ID: "safe", Kind: CardKindSingle, Color: ColorBlue, Shape: ShapeHeart}}
	stClassic, _, err = ApplyAction(stClassic, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("classic sticky at start pos: %v", err)
	}
	if !stClassic.LastMove.SkippedStickyTurn || stClassic.LastMove.StickyName != "" {
		t.Fatalf("expected safe skip with empty StickyName, got %+v", stClassic.LastMove)
	}

	// Four-player sticky skip & automatic release after 1 turn.
	board := GetBoardDef(ThemeCandyKingdom)
	stickyIdx := board.StickySpaces[0]
	stickyColor := board.Tiles[stickyIdx].Color
	st4, err := NewGame(13, testSeats(4), DefaultOptions())
	if err != nil {
		t.Fatalf("NewGame 4p: %v", err)
	}
	st4.Positions[0] = stickyIdx - 2
	st4.Deck = []Card{{ID: "s4-1", Kind: CardKindSingle, Color: stickyColor, Shape: ShapeForColor(stickyColor)}}
	st4, _, err = ApplyAction(st4, 0, Action{Type: ActionDrawCard})
	if err != nil {
		t.Fatalf("4p sticky land: %v", err)
	}
	// Seats 1, 2, 3 play; after seat 3, seat 0 must be skipped & freed so turn goes to seat 1.
	for _, wantSeat := range []int{1, 2, 3} {
		if st4.Turn != wantSeat {
			t.Fatalf("expected turn %d, got %d", wantSeat, st4.Turn)
		}
		st4.Deck = []Card{{ID: "safe-red", Kind: CardKindSingle, Color: ColorRed, Shape: ShapeCircle}}
		st4, _, err = ApplyAction(st4, wantSeat, Action{Type: ActionDrawCard})
		if err != nil {
			t.Fatalf("4p seat %d move: %v", wantSeat, err)
		}
	}
	if st4.Turn != 1 || st4.StickyTrapped[0] || !st4.LastMove.SkippedStickyTurn || st4.StickyEscapes[0] != 1 {
		t.Fatalf("expected seat 0 skipped & freed (turn=1), got turn=%d trapped=%v escapes=%v move=%+v", st4.Turn, st4.StickyTrapped, st4.StickyEscapes, st4.LastMove)
	}

	// Nil SnapshotForSeat & Summary emit [] for all slices (not null).
	nilSnap, err := json.Marshal(SnapshotForSeat(nil, 0))
	if err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{`"seats":[]`, `"seatPawns":[]`, `"positions":[]`, `"stickyTrapped":[]`, `"shortcutsTaken":[]`, `"landmarksHit":[]`, `"stickyEscapes":[]`} {
		if !strings.Contains(string(nilSnap), field) {
			t.Fatalf("SnapshotForSeat(nil) missing %s: %s", field, string(nilSnap))
		}
	}
	nilSum, err := json.Marshal(Summary(nil))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(nilSum), ":null") {
		t.Fatalf("Summary(nil) emitted null fields: %s", string(nilSum))
	}
}

func TestResolveSeatPawnsAndLegacyHydration(t *testing.T) {
	if !IsValidPawn(ThemeCandyKingdom, "cupcake") || IsValidPawn(ThemeCandyKingdom, "rocket") {
		t.Fatalf("IsValidPawn returned unexpected result for candy_kingdom")
	}
	if !IsValidPawn(ThemeStarlightSpaceway, "rocket") {
		t.Fatalf("IsValidPawn returned false for valid starlight pawn")
	}

	resolved := ResolveSeatPawns(ThemeEnchantedWoodland, 4, []string{"owl", "owl", "invalid", "fox"})
	want := []string{"owl", "bear", "hedgehog", "fox"}
	for i := range want {
		if resolved[i] != want[i] {
			t.Fatalf("ResolveSeatPawns mismatch at %d: got %v, want %v", i, resolved, want)
		}
	}

	st, err := NewGame(123, testSeats(3), Options{Theme: ThemeCandyKingdom})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	// Legacy save with empty SeatPawns.
	st.SeatPawns = nil
	snap := SnapshotForSeat(st, 0)
	if len(snap.SeatPawns) != 3 || snap.SeatPawns[0] != "gingerbread" || snap.SeatPawns[1] != "cupcake" || snap.SeatPawns[2] != "gummy_bear" {
		t.Fatalf("SnapshotForSeat did not hydrate empty SeatPawns: %v", snap.SeatPawns)
	}
	cloned := cloneState(st)
	if len(cloned.SeatPawns) != 3 || cloned.SeatPawns[0] != "gingerbread" {
		t.Fatalf("cloneState did not hydrate empty SeatPawns: %v", cloned.SeatPawns)
	}

	// Duplicate/invalid SeatPawns deduplication.
	st.SeatPawns = []string{"peppermint", "peppermint", "bogus"}
	dedupSnap := SnapshotForSeat(st, 0)
	if dedupSnap.SeatPawns[0] != "peppermint" || dedupSnap.SeatPawns[1] != "gingerbread" || dedupSnap.SeatPawns[2] != "cupcake" {
		t.Fatalf("SnapshotForSeat did not deduplicate SeatPawns: %v", dedupSnap.SeatPawns)
	}
	dedupClone := cloneState(st)
	if dedupClone.SeatPawns[0] != "peppermint" || dedupClone.SeatPawns[1] != "gingerbread" || dedupClone.SeatPawns[2] != "cupcake" {
		t.Fatalf("cloneState did not deduplicate SeatPawns: %v", dedupClone.SeatPawns)
	}
}
