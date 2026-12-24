package spades

import (
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func testSeats() []cards.Seat {
	chars := cards.Characters()
	return []cards.Seat{
		{Index: 0, Kind: cards.SeatCPU, CharacterID: chars[0].ID, DisplayName: chars[0].Name, Difficulty: cards.DifficultyEasy, Connected: true},
		{Index: 1, Kind: cards.SeatCPU, CharacterID: chars[1].ID, DisplayName: chars[1].Name, Difficulty: cards.DifficultyMedium, Connected: true},
		{Index: 2, Kind: cards.SeatCPU, CharacterID: chars[2].ID, DisplayName: chars[2].Name, Difficulty: cards.DifficultyHard, Connected: true},
		{Index: 3, Kind: cards.SeatCPU, CharacterID: chars[3].ID, DisplayName: chars[3].Name, Difficulty: cards.DifficultyHard, Connected: true},
	}
}

func intPtr(v int) *int { return &v }

func TestDealBiddingAndSpadesBrokenRules(t *testing.T) {
	st, err := NewGame(42, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.Phase != PhaseBidding || st.ActiveSeat() != 1 {
		t.Fatalf("expected bidding starting at seat 1, got %s/%d", st.Phase, st.ActiveSeat())
	}
	for i := range 4 {
		if len(st.Hands[i]) != 13 {
			t.Fatalf("seat %d expected 13 cards, got %d", i, len(st.Hands[i]))
		}
	}

	// Complete bidding order: 1 -> 2 -> 3 -> 0.
	for _, b := range []struct {
		seat int
		bid  int
	}{{1, 3}, {2, 2}, {3, 4}, {0, 4}} {
		st, _, err = ApplyAction(st, b.seat, Action{Kind: ActionBid, Bid: intPtr(b.bid)})
		if err != nil {
			t.Fatalf("bid seat %d: %v", b.seat, err)
		}
	}
	if st.Phase != PhasePlaying || st.ActiveSeat() != 1 || st.TrickNumber != 1 {
		t.Fatalf("expected playing trick 1 at seat 1, got %s/%d/%d", st.Phase, st.ActiveSeat(), st.TrickNumber)
	}

	// Unbroken Spades: cannot lead a Spade if holding non-Spades.
	st.SpadesBroken = false
	st.CurrentTrick = Trick{LeadSeat: 1, Cards: []TrickPlay{}, WinnerSeat: -1}
	st.Hands[1] = []cards.Card{
		{Rank: cards.Ace, Suit: cards.Spades},
		{Rank: cards.Two, Suit: cards.Clubs},
	}
	legal := LegalCards(st, 1)
	if len(legal) != 1 || legal[0].Suit != cards.Clubs {
		t.Fatalf("expected only non-Spade legal before broken, got %+v", legal)
	}

	// All-Spades edge case: leading a Spade IS allowed.
	st.Hands[1] = []cards.Card{
		{Rank: cards.Ace, Suit: cards.Spades},
		{Rank: cards.King, Suit: cards.Spades},
	}
	if got := LegalCards(st, 1); len(got) != 2 {
		t.Fatalf("expected Spades legal when holding only Spades, got %+v", got)
	}
}

func TestNilBagsSandbaggingAndTieContinuation(t *testing.T) {
	// Test successful Nil (+100), failed Nil (-100 + bags not counted toward partner's bid),
	// exact contract, team set, and 10-bag sandbagging penalty (-100, bags -= 10).
	st, err := NewGame(99, testSeats(), Options{TargetScore: 250})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.Phase = PhasePlaying
	st.TrickNumber = 13
	st.SpadesBroken = true
	st.ActiveSeatIndex = 0
	// Team 0: seat 0 bid Nil (0) and already took 1 trick (failed Nil!), seat 2 bid 4 and took 4 (exact!).
	// Team 1: seat 1 bid 3 and took 3, seat 3 bid 5 and took 4 (will fall short -> Set!).
	st.Bids = [4]int{0, 3, 4, 5}
	st.TricksWon = [4]int{1, 3, 4, 4}
	// Team 0 starts with 9 bags -> +1 failed-Nil bag triggers 10-bag penalty (-100, bags -> 0)!
	st.TeamBags = [2]int{9, 0}
	st.TeamScores = [2]int{300, 300}
	st.CurrentTrick = Trick{LeadSeat: 0, Cards: []TrickPlay{}, WinnerSeat: -1}
	st.Hands[0] = []cards.Card{{Rank: cards.Two, Suit: cards.Clubs}}
	st.Hands[1] = []cards.Card{{Rank: cards.Three, Suit: cards.Clubs}}
	st.Hands[2] = []cards.Card{{Rank: cards.Ace, Suit: cards.Clubs}} // seat 2 wins trick 13 -> 5 tricks (+1 overtrick bag too!)
	st.Hands[3] = []cards.Card{{Rank: cards.Four, Suit: cards.Clubs}}

	for seat := range 4 {
		c := st.Hands[seat][0]
		st, _, err = ApplyAction(st, seat, Action{Kind: ActionPlayCard, Card: &c})
		if err != nil {
			t.Fatalf("seat %d play: %v", seat, err)
		}
	}

	b0 := st.LastHandBreakdown[0]
	// Team 0: contract bid=4, tricks=5 (+40+1=41), failed Nil (-100 + 1 bag), total bags = 9+1+1 = 11 -> -100 penalty, bags left=1.
	if b0.NilBonus != -100 || b0.BagPenalty != -100 || b0.BagsGained != 2 || st.TeamBags[0] != 1 {
		t.Fatalf("unexpected team 0 breakdown=%+v bags=%d", b0, st.TeamBags[0])
	}
	b1 := st.LastHandBreakdown[1]
	// Team 1: contract bid=8, tricks=7 -> Set (-80).
	if !b1.Set || b1.ContractPoints != -80 {
		t.Fatalf("expected team 1 set (-80), got %+v", b1)
	}

	// Verify tie continuation at targetScore: if TeamScores[0] == TeamScores[1] >= TargetScore, phase is hand_summary!
	tie, err := NewGame(100, testSeats(), Options{TargetScore: 250})
	if err != nil {
		t.Fatalf("NewGame tie: %v", err)
	}
	tie.Phase = PhasePlaying
	tie.TrickNumber = 13
	tie.SpadesBroken = true
	tie.ActiveSeatIndex = 0
	tie.Bids = [4]int{3, 3, 3, 3}
	tie.TricksWon = [4]int{3, 3, 3, 3}
	tie.TeamScores = [2]int{240, 240}
	tie.CurrentTrick = Trick{LeadSeat: 0, Cards: []TrickPlay{}, WinnerSeat: -1}
	tie.Hands[0] = []cards.Card{{Rank: cards.Ace, Suit: cards.Spades}} // team 0 gets 7 tricks (+61)
	tie.Hands[1] = []cards.Card{{Rank: cards.Two, Suit: cards.Clubs}}
	tie.Hands[2] = []cards.Card{{Rank: cards.Three, Suit: cards.Clubs}}
	tie.Hands[3] = []cards.Card{{Rank: cards.Four, Suit: cards.Clubs}}
	tie.TeamScores = [2]int{239, 240} // after hand: team 0 = 239+61 = 300, team 1 = 240+60 = 300 (TIE >= 250!)
	for seat := range 4 {
		c := tie.Hands[seat][0]
		tie, _, err = ApplyAction(tie, seat, Action{Kind: ActionPlayCard, Card: &c})
		if err != nil {
			t.Fatalf("tie seat %d play: %v", seat, err)
		}
	}
	if tie.TeamScores[0] != 300 || tie.TeamScores[1] != 300 || tie.Phase != PhaseHandSummary {
		t.Fatalf("expected tied 300-300 to continue in hand_summary, got scores=%+v phase=%s", tie.TeamScores, tie.Phase)
	}
}

func TestSnapshotRedactionZeroLeakage(t *testing.T) {
	st, err := NewGame(555, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	for viewer := range 4 {
		snap := SnapshotForSeat(st, viewer)
		if len(snap.MyHand) != 13 {
			t.Fatalf("viewer %d expected 13 cards, got %d", viewer, len(snap.MyHand))
		}
		mySet := make(map[cards.Card]bool)
		for _, c := range snap.MyHand {
			mySet[c] = true
		}
		for other := range 4 {
			if other == viewer {
				continue
			}
			for _, oc := range st.Hands[other] {
				if mySet[oc] {
					t.Fatalf("viewer %d hand contains opponent card %s", viewer, oc.String())
				}
			}
		}
	}
}

func TestFullFourBotMatchesAllCharactersAndDifficulties(t *testing.T) {
	chars := cards.Characters()
	difficulties := []cards.Difficulty{cards.DifficultyEasy, cards.DifficultyMedium, cards.DifficultyHard}

	for g := range 6 {
		seats := make([]cards.Seat, 4)
		for i := range 4 {
			ch := chars[(g*3+i)%len(chars)]
			diff := difficulties[(g+i)%len(difficulties)]
			seats[i] = cards.Seat{
				Index:       i,
				Kind:        cards.SeatCPU,
				CharacterID: ch.ID,
				DisplayName: ch.Name,
				Difficulty:  diff,
				Connected:   true,
			}
		}
		st, err := NewGame(uint64(3000+g*53), seats, Options{TargetScore: 500})
		if err != nil {
			t.Fatalf("game %d NewGame: %v", g, err)
		}
		steps := 0
		for st.Phase != PhaseFinished && steps < 8000 {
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
		if st.Phase != PhaseFinished || (st.WinnerTeam != 0 && st.WinnerTeam != 1) {
			t.Fatalf("game %d did not finish cleanly (phase=%s winner=%d scores=%+v)", g, st.Phase, st.WinnerTeam, st.TeamScores)
		}
	}
}
