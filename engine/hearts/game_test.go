package hearts

import (
	"encoding/json"
	"strings"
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

func TestPassRotationAndSimultaneousPrivacy(t *testing.T) {
	if got := []PassDirection{
		PassDirectionForHand(1),
		PassDirectionForHand(2),
		PassDirectionForHand(3),
		PassDirectionForHand(4),
		PassDirectionForHand(5),
	}; got[0] != PassLeft || got[1] != PassRight || got[2] != PassAcross || got[3] != PassHold || got[4] != PassLeft {
		t.Fatalf("unexpected pass rotation: %+v", got)
	}

	st, err := NewGame(42, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.Phase != PhasePassing || st.PassDirection != PassLeft {
		t.Fatalf("expected passing/left, got %s/%s", st.Phase, st.PassDirection)
	}

	// Seat 0 submits pass -> still passing, and seat 1 snapshot must NOT leak seat 0's pass cards or hand.
	pass0 := []cards.Card{st.Hands[0][0], st.Hands[0][1], st.Hands[0][2]}
	st, _, err = ApplyAction(st, 0, Action{Kind: ActionSubmitPass, Cards: pass0})
	if err != nil {
		t.Fatalf("seat 0 pass: %v", err)
	}
	if st.Phase != PhasePassing {
		t.Fatalf("expected passing after 1 submit, got %s", st.Phase)
	}
	snap1 := SnapshotForSeat(st, 1)
	raw1, _ := json.Marshal(snap1)
	if strings.Contains(string(raw1), `"pendingPasses"`) {
		t.Fatalf("snapshot leaked pendingPasses field: %s", raw1)
	}
	if snap1.HasSubmittedPass || !snap1.Seats[0].HasSubmittedPass {
		t.Fatalf("expected seat 0 submitted and seat 1 not submitted")
	}
	if len(snap1.ReceivedPass) != 0 {
		t.Fatalf("received pass should be empty before all 4 submit")
	}

	// Duplicate submit must fail.
	if _, _, err := ApplyAction(st, 0, Action{Kind: ActionSubmitPass, Cards: st.Hands[0][3:6]}); err == nil {
		t.Fatalf("expected error on duplicate pass submission")
	}

	// Remaining 3 seats submit.
	passSent := [][]cards.Card{pass0, nil, nil, nil}
	for seat := 1; seat < 4; seat++ {
		p := []cards.Card{st.Hands[seat][0], st.Hands[seat][1], st.Hands[seat][2]}
		passSent[seat] = p
		st, _, err = ApplyAction(st, seat, Action{Kind: ActionSubmitPass, Cards: p})
		if err != nil {
			t.Fatalf("seat %d pass: %v", seat, err)
		}
	}

	if st.Phase != PhasePlaying || st.TrickNumber != 1 {
		t.Fatalf("expected playing trick 1 after all passes, got %s trick %d", st.Phase, st.TrickNumber)
	}
	// Verify left rotation: seat 1 receives seat 0's pass.
	snap1After := SnapshotForSeat(st, 1)
	if len(snap1After.ReceivedPass) != 3 {
		t.Fatalf("expected 3 received cards, got %d", len(snap1After.ReceivedPass))
	}
	for _, c := range passSent[0] {
		if indexOfCard(snap1After.ReceivedPass, c) < 0 {
			t.Fatalf("expected seat 1 to receive %s from seat 0", c.String())
		}
	}
	// Holder of 2♣ leads Trick 1.
	legal := LegalCards(st, st.ActiveSeat())
	if len(legal) != 1 || legal[0] != twoOfClubs {
		t.Fatalf("expected only 2C legal on Trick 1 lead, got %+v", legal)
	}
}

func TestTrickOneNoPointsAndAllPointsEdgeCase(t *testing.T) {
	st, err := NewGame(7, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.Phase = PhasePlaying
	st.TrickNumber = 1
	st.ActiveSeatIndex = 1
	st.CurrentTrick = Trick{
		LeadSeat:   0,
		LeadSuit:   cards.Clubs,
		Cards:      []TrickPlay{{Seat: 0, Card: twoOfClubs}},
		WinnerSeat: -1,
	}
	// Seat 1 is void in clubs, holds Q♠ + hearts + one safe diamond.
	st.Hands[1] = []cards.Card{
		queenOfSpades,
		{Rank: cards.Ace, Suit: cards.Hearts},
		{Rank: cards.Four, Suit: cards.Diamonds},
	}
	legal := LegalCards(st, 1)
	if len(legal) != 1 || legal[0] != (cards.Card{Rank: cards.Four, Suit: cards.Diamonds}) {
		t.Fatalf("expected only non-point card legal on Trick 1, got %+v", legal)
	}

	// Edge case: seat 1 holds ONLY point cards on Trick 1 -> all are legal.
	st.Hands[1] = []cards.Card{
		queenOfSpades,
		{Rank: cards.Ace, Suit: cards.Hearts},
		{Rank: cards.Two, Suit: cards.Hearts},
	}
	legal = LegalCards(st, 1)
	if len(legal) != 3 {
		t.Fatalf("expected all 3 point cards legal when hand is only points, got %+v", legal)
	}
}

func TestBreakingHeartsAndFollowSuit(t *testing.T) {
	st, err := NewGame(11, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.Phase = PhasePlaying
	st.TrickNumber = 2
	st.HeartsBroken = false
	st.ActiveSeatIndex = 0
	st.CurrentTrick = Trick{LeadSeat: 0, Cards: []TrickPlay{}, WinnerSeat: -1}
	st.Hands[0] = []cards.Card{
		{Rank: cards.Two, Suit: cards.Hearts},
		{Rank: cards.Five, Suit: cards.Clubs},
	}
	legal := LegalCards(st, 0)
	if len(legal) != 1 || legal[0].Suit != cards.Clubs {
		t.Fatalf("hearts should not be leadable before broken, got %+v", legal)
	}

	// Only hearts in hand -> hearts allowed.
	st.Hands[0] = []cards.Card{
		{Rank: cards.Two, Suit: cards.Hearts},
		{Rank: cards.King, Suit: cards.Hearts},
	}
	if got := LegalCards(st, 0); len(got) != 2 {
		t.Fatalf("expected hearts legal when holding only hearts, got %+v", got)
	}
}

func TestShootTheMoonScoringAndMatchEnd(t *testing.T) {
	st, err := NewGame(99, testSeats(), Options{TargetScore: 50})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.Phase = PhasePlaying
	st.TrickNumber = 13
	st.HeartsBroken = true
	st.ActiveSeatIndex = 0
	st.HandPoints = []int{25, 0, 0, 0} // seat 0 already has 25 pts (missing 1 heart)
	st.TotalScores = []int{10, 30, 30, 30}
	st.CurrentTrick = Trick{LeadSeat: 0, Cards: []TrickPlay{}, WinnerSeat: -1}
	st.Hands[0] = []cards.Card{{Rank: cards.Ace, Suit: cards.Hearts}}
	st.Hands[1] = []cards.Card{{Rank: cards.Two, Suit: cards.Hearts}}
	st.Hands[2] = []cards.Card{{Rank: cards.Three, Suit: cards.Hearts}}
	st.Hands[3] = []cards.Card{{Rank: cards.Four, Suit: cards.Hearts}}
	// Set HandPoints so this final trick brings seat 0 to exactly 26.
	st.HandPoints[0] = 22

	for seat := range 4 {
		c := st.Hands[seat][0]
		st, _, err = ApplyAction(st, seat, Action{Kind: ActionPlayCard, Card: &c})
		if err != nil {
			t.Fatalf("seat %d play: %v", seat, err)
		}
	}

	if st.MoonShooterSeat != 0 {
		t.Fatalf("expected seat 0 moon shooter, got %d", st.MoonShooterSeat)
	}
	// Seat 0 keeps 10; opponents get +26 -> 56 (>= target 50).
	wantScores := []int{10, 56, 56, 56}
	for i, want := range wantScores {
		if st.TotalScores[i] != want {
			t.Fatalf("seat %d score: got %d want %d", i, st.TotalScores[i], want)
		}
	}
	if st.Phase != PhaseFinished {
		t.Fatalf("expected finished phase, got %s", st.Phase)
	}
	if len(st.WinnerSeats) != 1 || st.WinnerSeats[0] != 0 {
		t.Fatalf("expected winner seat 0, got %+v", st.WinnerSeats)
	}
}

func TestSnapshotRedactionZeroLeakage(t *testing.T) {
	st, err := NewGame(12345, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	// Verify every seat's snapshot contains only its own hand cards and exact handCount for others.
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
			if snap.Seats[other].HandCount != 13 {
				t.Fatalf("expected handCount 13 for seat %d, got %d", other, snap.Seats[other].HandCount)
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
			ch := chars[(g*4+i)%len(chars)]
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
		st, err := NewGame(uint64(1000+g*37), seats, Options{TargetScore: 100})
		if err != nil {
			t.Fatalf("game %d NewGame: %v", g, err)
		}

		steps := 0
		for st.Phase != PhaseFinished && steps < 5000 {
			steps++
			var seat int
			switch st.Phase {
			case PhasePassing:
				for i := range 4 {
					if !st.PassSubmitted[i] {
						seat = i
						break
					}
				}
			case PhasePlaying:
				seat = st.ActiveSeat()
			case PhaseHandSummary:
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

		if st.Phase != PhaseFinished {
			t.Fatalf("game %d did not finish within %d steps (phase=%s hand=%d scores=%+v)", g, steps, st.Phase, st.HandNumber, st.TotalScores)
		}
		if len(st.WinnerSeats) == 0 {
			t.Fatalf("game %d finished without winners", g)
		}
	}
}
