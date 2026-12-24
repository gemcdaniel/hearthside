package ginrummy

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func testSeats() []cards.Seat {
	chars := cards.Characters()
	return []cards.Seat{
		{Index: 0, Kind: cards.SeatCPU, CharacterID: chars[0].ID, DisplayName: chars[0].Name, Difficulty: cards.DifficultyMedium, Connected: true},
		{Index: 1, Kind: cards.SeatCPU, CharacterID: chars[1].ID, DisplayName: chars[1].Name, Difficulty: cards.DifficultyHard, Connected: true},
	}
}

func TestEvaluateHandMeldsAndBigGin(t *testing.T) {
	// Overlapping set vs. run: 4♥-5♥-6♥ + 7♥-7♣-7♦ gives 0 deadwood if 7♥ joins set instead of run,
	// whereas 4♥-5♥-6♥-7♥ leaves 7♣-7♦ (14 deadwood). Exact solver MUST pick 0 deadwood!
	overlap := []cards.Card{
		{Rank: cards.Four, Suit: cards.Hearts},
		{Rank: cards.Five, Suit: cards.Hearts},
		{Rank: cards.Six, Suit: cards.Hearts},
		{Rank: cards.Seven, Suit: cards.Hearts},
		{Rank: cards.Seven, Suit: cards.Clubs},
		{Rank: cards.Seven, Suit: cards.Diamonds},
	}
	ev := EvaluateHand(overlap)
	if ev.DeadwoodPoints != 0 || len(ev.Melds) != 2 {
		t.Fatalf("expected optimal 0 deadwood with 2 melds, got dw=%d melds=%+v", ev.DeadwoodPoints, ev.Melds)
	}

	// Ace-low run A-2-3 is valid; Q-K-A is invalid!
	aceLow := EvaluateHand([]cards.Card{
		{Rank: cards.Ace, Suit: cards.Clubs},
		{Rank: cards.Two, Suit: cards.Clubs},
		{Rank: cards.Three, Suit: cards.Clubs},
	})
	if aceLow.DeadwoodPoints != 0 || len(aceLow.Melds) != 1 {
		t.Fatalf("expected A-2-3 valid run with 0 deadwood, got %+v", aceLow)
	}
	aceHigh := EvaluateHand([]cards.Card{
		{Rank: cards.Queen, Suit: cards.Spades},
		{Rank: cards.King, Suit: cards.Spades},
		{Rank: cards.Ace, Suit: cards.Spades},
	})
	if aceHigh.DeadwoodPoints != 21 || len(aceHigh.Melds) != 0 {
		t.Fatalf("expected Q-K-A invalid (21 deadwood), got %+v", aceHigh)
	}

	// Big Gin: 11 cards all melded -> 0 deadwood, no discard needed.
	bigGinHand := []cards.Card{
		{Rank: cards.Ace, Suit: cards.Hearts},
		{Rank: cards.Two, Suit: cards.Hearts},
		{Rank: cards.Three, Suit: cards.Hearts},
		{Rank: cards.Five, Suit: cards.Clubs},
		{Rank: cards.Five, Suit: cards.Diamonds},
		{Rank: cards.Five, Suit: cards.Spades},
		{Rank: cards.Five, Suit: cards.Hearts},
		{Rank: cards.Nine, Suit: cards.Spades},
		{Rank: cards.Ten, Suit: cards.Spades},
		{Rank: cards.Jack, Suit: cards.Spades},
		{Rank: cards.Queen, Suit: cards.Spades},
	}
	disc, bgEval, canKnock, isGin, isBigGin := BestKnockDiscard(bigGinHand, nil)
	if !canKnock || !isGin || !isBigGin || disc != nil || bgEval.DeadwoodPoints != 0 {
		t.Fatalf("expected Big Gin, got canKnock=%v gin=%v bigGin=%v disc=%v dw=%d", canKnock, isGin, isBigGin, disc, bgEval.DeadwoodPoints)
	}
}

func TestApplyLayoffsChainedRunsAndSets(t *testing.T) {
	knockerMelds := [][]cards.Card{
		{
			{Rank: cards.Three, Suit: cards.Hearts},
			{Rank: cards.Four, Suit: cards.Hearts},
			{Rank: cards.Five, Suit: cards.Hearts},
		},
		{
			{Rank: cards.Eight, Suit: cards.Clubs},
			{Rank: cards.Eight, Suit: cards.Diamonds},
			{Rank: cards.Eight, Suit: cards.Spades},
		},
	}
	defenderDW := []cards.Card{
		{Rank: cards.Seven, Suit: cards.Hearts}, // chains after 6♥!
		{Rank: cards.Six, Suit: cards.Hearts},
		{Rank: cards.Eight, Suit: cards.Hearts}, // extends 3-card set of 8s
		{Rank: cards.King, Suit: cards.Clubs},   // stays deadwood
	}
	_, rem, laidOff := ApplyLayoffs(knockerMelds, defenderDW)
	if len(laidOff) != 3 || len(rem) != 1 || rem[0].Rank != cards.King {
		t.Fatalf("expected 3 chained lay-offs and 1 King remaining, got laidOff=%+v rem=%+v", laidOff, rem)
	}
}

func TestFirstDrawPassAntiReDiscardScoringAndWallDraw(t *testing.T) {
	st, err := NewGame(42, testSeats(), Options{TargetScore: 100})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.Phase != PhaseFirstDraw || st.ActiveSeat() != 1 {
		t.Fatalf("expected first_draw at non-dealer seat 1, got %s/%d", st.Phase, st.ActiveSeat())
	}
	// Both pass -> non-dealer must draw from stock.
	st, _, err = ApplyAction(st, 1, Action{Kind: ActionPassUpcard})
	if err != nil {
		t.Fatalf("seat 1 pass: %v", err)
	}
	st, _, err = ApplyAction(st, 0, Action{Kind: ActionPassUpcard})
	if err != nil {
		t.Fatalf("seat 0 pass: %v", err)
	}
	if st.Phase != PhaseDraw || !st.MustDrawStock || st.ActiveSeat() != 1 {
		t.Fatalf("expected draw/mustDrawStock at seat 1")
	}
	if _, _, err := ApplyAction(st, 1, Action{Kind: ActionDrawDiscard}); err == nil {
		t.Fatalf("expected error drawing discard when mustDrawStock=true")
	}

	// Anti-re-discard rule.
	st2, err := NewGame(43, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame st2: %v", err)
	}
	up := st2.Discard[len(st2.Discard)-1]
	st2, _, err = ApplyAction(st2, 1, Action{Kind: ActionDrawDiscard})
	if err != nil {
		t.Fatalf("draw upcard: %v", err)
	}
	if _, _, err := ApplyAction(st2, 1, Action{Kind: ActionDiscard, Card: &up}); err == nil {
		t.Fatalf("expected error immediately discarding card drawn from discard pile")
	}

	// Wall draw when stock <= 2 after discard.
	st2.Stock = st2.Stock[:2]
	legal := LegalDiscards(st2, 1)
	d := legal[0]
	st2, _, err = ApplyAction(st2, 1, Action{Kind: ActionDiscard, Card: &d})
	if err != nil {
		t.Fatalf("wall discard: %v", err)
	}
	if st2.Phase != PhaseHandSummary || st2.LastHandResult == nil || st2.LastHandResult.Outcome != OutcomeWallDraw {
		t.Fatalf("expected wall_draw hand_summary, got phase=%s res=%+v", st2.Phase, st2.LastHandResult)
	}

	// Undercut scoring (+25 + diff).
	u, err := NewGame(77, testSeats(), Options{TargetScore: 100})
	if err != nil {
		t.Fatalf("NewGame undercut: %v", err)
	}
	u.Phase = PhaseDiscard
	u.ActiveSeatIndex = 0
	u.Hands[0] = []cards.Card{
		{Rank: cards.Ace, Suit: cards.Clubs}, {Rank: cards.Two, Suit: cards.Clubs}, {Rank: cards.Three, Suit: cards.Clubs},
		{Rank: cards.Four, Suit: cards.Diamonds}, {Rank: cards.Five, Suit: cards.Diamonds}, {Rank: cards.Six, Suit: cards.Diamonds},
		{Rank: cards.Seven, Suit: cards.Hearts}, {Rank: cards.Eight, Suit: cards.Hearts}, {Rank: cards.Nine, Suit: cards.Hearts},
		{Rank: cards.Eight, Suit: cards.Spades}, {Rank: cards.King, Suit: cards.Spades}, // discard K♠ -> 8 DW
	}
	u.Hands[1] = []cards.Card{
		{Rank: cards.Ace, Suit: cards.Diamonds}, {Rank: cards.Two, Suit: cards.Diamonds}, {Rank: cards.Three, Suit: cards.Diamonds},
		{Rank: cards.Four, Suit: cards.Clubs}, {Rank: cards.Five, Suit: cards.Clubs}, {Rank: cards.Six, Suit: cards.Clubs},
		{Rank: cards.Seven, Suit: cards.Spades}, {Rank: cards.Eight, Suit: cards.Clubs}, {Rank: cards.Nine, Suit: cards.Clubs},
		{Rank: cards.Three, Suit: cards.Spades}, // Wait: use 4-card run so defender DW <= 8
	}
	u.Hands[1] = []cards.Card{
		{Rank: cards.Ace, Suit: cards.Diamonds}, {Rank: cards.Two, Suit: cards.Diamonds}, {Rank: cards.Three, Suit: cards.Diamonds},
		{Rank: cards.Four, Suit: cards.Clubs}, {Rank: cards.Five, Suit: cards.Clubs}, {Rank: cards.Six, Suit: cards.Clubs},
		{Rank: cards.Seven, Suit: cards.Clubs}, {Rank: cards.Nine, Suit: cards.Spades}, {Rank: cards.Ten, Suit: cards.Spades},
		{Rank: cards.Jack, Suit: cards.Spades}, // 0 DW! (Undercut by 8 -> +25 + 8 = +33!)
	}
	ks := cards.Card{Rank: cards.King, Suit: cards.Spades}
	u, _, err = ApplyAction(u, 0, Action{Kind: ActionKnock, Card: &ks})
	if err != nil {
		t.Fatalf("knock: %v", err)
	}
	if u.LastHandResult.Outcome != OutcomeUndercut || u.Scores[1] != 33 {
		t.Fatalf("expected undercut +33 for seat 1, got res=%+v scores=%+v", u.LastHandResult, u.Scores)
	}
}

func TestSnapshotRedactionZeroLeakage(t *testing.T) {
	st, err := NewGame(888, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	for viewer := range 2 {
		snap := SnapshotForSeat(st, viewer)
		if len(snap.MyHand) != 10 {
			t.Fatalf("viewer %d expected 10 cards, got %d", viewer, len(snap.MyHand))
		}
		if snap.LastHandResult != nil {
			t.Fatalf("lastHandResult must be nil during play")
		}
		mySet := make(map[cards.Card]bool)
		for _, c := range snap.MyHand {
			mySet[c] = true
		}
		for _, oc := range st.Hands[1-viewer] {
			if mySet[oc] {
				t.Fatalf("viewer %d hand contains opponent card %s", viewer, oc.String())
			}
		}
	}
}

func TestFullTwoBotMatchesAllCharactersAndDifficulties(t *testing.T) {
	chars := cards.Characters()
	difficulties := []cards.Difficulty{cards.DifficultyEasy, cards.DifficultyMedium, cards.DifficultyHard}

	for g := range 8 {
		seats := []cards.Seat{
			{
				Index:       0,
				Kind:        cards.SeatCPU,
				CharacterID: chars[g%len(chars)].ID,
				DisplayName: chars[g%len(chars)].Name,
				Difficulty:  difficulties[g%len(difficulties)],
				Connected:   true,
			},
			{
				Index:       1,
				Kind:        cards.SeatCPU,
				CharacterID: chars[(g+3)%len(chars)].ID,
				DisplayName: chars[(g+3)%len(chars)].Name,
				Difficulty:  difficulties[(g+1)%len(difficulties)],
				Connected:   true,
			},
		}
		st, err := NewGame(uint64(4000+g*61), seats, Options{TargetScore: 100})
		if err != nil {
			t.Fatalf("game %d NewGame: %v", g, err)
		}
		steps := 0
		for st.Phase != PhaseFinished && steps < 6000 {
			steps++
			seat := st.ActiveSeat()
			if st.Phase == PhaseHandSummary {
				seat = 0
			}
			cfg, err := cards.NewBotConfig(seats[seat].CharacterID, seats[seat].Difficulty)
			if err != nil {
				t.Fatalf("game %d bot config: %v", g, err)
			}
			act, err := ComputeBotAction(st, seat, cfg)
			if err != nil {
				t.Fatalf("game %d step %d ComputeBotAction(phase=%s seat=%d): %v", g, steps, st.Phase, seat, err)
			}
			st, _, err = ApplyAction(st, seat, act)
			if err != nil {
				t.Fatalf("game %d step %d ApplyAction(phase=%s seat=%d act=%+v): %v", g, steps, st.Phase, seat, act, err)
			}
		}
		if st.Phase != PhaseFinished || (st.WinnerSeat != 0 && st.WinnerSeat != 1) {
			t.Fatalf("game %d did not finish cleanly (phase=%s winner=%d scores=%+v)", g, st.Phase, st.WinnerSeat, st.Scores)
		}
	}
}
