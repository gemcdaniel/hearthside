package euchre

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

func TestBowersEffectiveSuitAndRanking(t *testing.T) {
	trump := cards.Spades
	right := cards.Card{Rank: cards.Jack, Suit: cards.Spades}
	left := cards.Card{Rank: cards.Jack, Suit: cards.Clubs}
	aceTrump := cards.Card{Rank: cards.Ace, Suit: cards.Spades}
	aceClubs := cards.Card{Rank: cards.Ace, Suit: cards.Clubs}

	if !IsRightBower(right, trump) || !IsLeftBower(left, trump) {
		t.Fatalf("expected J♠ right bower and J♣ left bower when trump=Spades")
	}
	if EffectiveSuit(left, trump) != cards.Spades {
		t.Fatalf("Left Bower effective suit must be trump (Spades), got %s", EffectiveSuit(left, trump))
	}
	if CardStrength(right, cards.Spades, trump) <= CardStrength(left, cards.Spades, trump) {
		t.Fatalf("Right Bower must outrank Left Bower")
	}
	if CardStrength(left, cards.Spades, trump) <= CardStrength(aceTrump, cards.Spades, trump) {
		t.Fatalf("Left Bower must outrank Ace of trump")
	}
	if CardStrength(left, cards.Clubs, trump) <= CardStrength(aceClubs, cards.Clubs, trump) {
		t.Fatalf("Left Bower must beat Ace of its printed suit as trump")
	}

	// Verify Left Bower MUST follow trump lead and does NOT follow its printed suit (Clubs).
	st, err := NewGame(42, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.Phase = PhasePlaying
	st.TrumpSuit = cards.Spades
	st.ActiveSeatIndex = 1
	st.Hands[1] = []cards.Card{
		left, // printed Clubs, effective Spades!
		{Rank: cards.Nine, Suit: cards.Diamonds},
	}
	// Trump led -> must play Left Bower.
	st.CurrentTrick = Trick{LeadSeat: 0, LeadSuit: cards.Spades, Cards: []TrickPlay{{Seat: 0, Card: aceTrump}}, WinnerSeat: -1}
	legal := LegalCards(st, 1)
	if len(legal) != 1 || legal[0] != left {
		t.Fatalf("expected Left Bower forced to follow trump lead, got %+v", legal)
	}
	// Clubs led -> seat 1 is effectively VOID in Clubs, so both cards are legal!
	st.CurrentTrick = Trick{LeadSeat: 0, LeadSuit: cards.Clubs, Cards: []TrickPlay{{Seat: 0, Card: aceClubs}}, WinnerSeat: -1}
	legal = LegalCards(st, 1)
	if len(legal) != 2 {
		t.Fatalf("expected both cards legal when Clubs led (Left Bower is trump), got %+v", legal)
	}
}

func TestDealOrderUpDiscardAndRound2StickTheDealer(t *testing.T) {
	st, err := NewGame(77, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.Phase != PhaseBidRound1 || st.ActiveSeat() != 1 {
		t.Fatalf("expected bid_round_1 active=1, got %s/%d", st.Phase, st.ActiveSeat())
	}
	if len(st.Kitty) != 3 {
		t.Fatalf("expected 3 hidden kitty cards + 1 turned card, got %d", len(st.Kitty))
	}

	// Order up in Round 1 -> dealer gets 6 cards and must discard 1.
	ordered, _, err := ApplyAction(st, 1, Action{Kind: ActionOrderUp})
	if err != nil {
		t.Fatalf("order_up: %v", err)
	}
	if ordered.Phase != PhaseDealerDiscard || ordered.ActiveSeat() != 0 || len(ordered.Hands[0]) != 6 {
		t.Fatalf("expected dealer_discard seat 0 with 6 cards, got phase=%s active=%d len=%d", ordered.Phase, ordered.ActiveSeat(), len(ordered.Hands[0]))
	}
	discard := ordered.Hands[0][0]
	playing, _, err := ApplyAction(ordered, 0, Action{Kind: ActionDiscard, Card: &discard})
	if err != nil {
		t.Fatalf("discard: %v", err)
	}
	if playing.Phase != PhasePlaying || len(playing.Hands[0]) != 5 || playing.ActiveSeat() != 1 {
		t.Fatalf("expected playing seat 1 with 5 cards, got phase=%s active=%d len=%d", playing.Phase, playing.ActiveSeat(), len(playing.Hands[0]))
	}

	// Round 2 with StickTheDealer=true: dealer cannot pass 4th time and cannot call turned suit.
	r2 := st.Clone()
	for range 4 {
		r2, _, err = ApplyAction(r2, r2.ActiveSeat(), Action{Kind: ActionPass})
		if err != nil {
			t.Fatalf("round 1 pass: %v", err)
		}
	}
	if r2.Phase != PhaseBidRound2 {
		t.Fatalf("expected bid_round_2, got %s", r2.Phase)
	}
	for range 3 {
		r2, _, err = ApplyAction(r2, r2.ActiveSeat(), Action{Kind: ActionPass})
		if err != nil {
			t.Fatalf("round 2 pass: %v", err)
		}
	}
	if CanPassBid(r2, r2.DealerSeat) {
		t.Fatalf("dealer should be stuck in round 2 with stickTheDealer=true")
	}
	if _, _, err := ApplyAction(r2, r2.DealerSeat, Action{Kind: ActionPass}); err == nil {
		t.Fatalf("expected error when stuck dealer tries to pass")
	}
	if _, _, err := ApplyAction(r2, r2.DealerSeat, Action{Kind: ActionCallTrump, Suit: r2.TurnedCard.Suit}); err == nil {
		t.Fatalf("expected error calling turned-down suit in round 2")
	}

	// StickTheDealer=false: 4th pass redeals with rotated dealer.
	noStick := false
	ns, err := NewGame(77, testSeats(), Options{StickTheDealer: &noStick})
	if err != nil {
		t.Fatalf("NewGame noStick: %v", err)
	}
	for range 8 {
		ns, _, err = ApplyAction(ns, ns.ActiveSeat(), Action{Kind: ActionPass})
		if err != nil {
			t.Fatalf("noStick pass: %v", err)
		}
	}
	if ns.HandNumber != 2 || ns.DealerSeat != 1 || ns.Phase != PhaseBidRound1 {
		t.Fatalf("expected redeal hand 2 dealer 1, got hand=%d dealer=%d phase=%s", ns.HandNumber, ns.DealerSeat, ns.Phase)
	}
}

func TestGoingAloneMarchAndEuchreScoring(t *testing.T) {
	st, err := NewGame(5, testSeats(), Options{TargetScore: 10})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	st.Phase = PhasePlaying
	st.TrumpSuit = cards.Hearts
	st.MakerSeat = 0
	st.MakerTeam = 0
	st.GoingAlone = true
	st.SittingOutSeat = 2 // partner sits out
	st.TrickNumber = 5
	st.TricksWon = [2]int{4, 0}
	st.ActiveSeatIndex = 0
	st.CurrentTrick = Trick{LeadSeat: 0, Cards: []TrickPlay{}, WinnerSeat: -1}
	st.Hands[0] = []cards.Card{{Rank: cards.Jack, Suit: cards.Hearts}} // Right Bower wins trick 5!
	st.Hands[1] = []cards.Card{{Rank: cards.Nine, Suit: cards.Hearts}}
	st.Hands[2] = []cards.Card{{Rank: cards.Ten, Suit: cards.Clubs}} // sits out
	st.Hands[3] = []cards.Card{{Rank: cards.Ten, Suit: cards.Hearts}}

	for _, seat := range []int{0, 1, 3} {
		c := st.Hands[seat][0]
		st, _, err = ApplyAction(st, seat, Action{Kind: ActionPlayCard, Card: &c})
		if err != nil {
			t.Fatalf("seat %d play: %v", seat, err)
		}
	}
	if st.TeamScores[0] != 4 || st.LastHandResult == nil || !st.LastHandResult.March {
		t.Fatalf("expected Going Alone march +4 for team 0, got scores=%+v res=%+v", st.TeamScores, st.LastHandResult)
	}

	// Verify Euchre (+2 for defenders).
	eu, err := NewGame(6, testSeats(), Options{TargetScore: 10})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	eu.Phase = PhasePlaying
	eu.TrumpSuit = cards.Clubs
	eu.MakerSeat = 0
	eu.MakerTeam = 0
	eu.TrickNumber = 5
	eu.TricksWon = [2]int{2, 2}
	eu.ActiveSeatIndex = 0
	eu.CurrentTrick = Trick{LeadSeat: 0, Cards: []TrickPlay{}, WinnerSeat: -1}
	eu.Hands[0] = []cards.Card{{Rank: cards.Nine, Suit: cards.Diamonds}}
	eu.Hands[1] = []cards.Card{{Rank: cards.Ace, Suit: cards.Clubs}}
	eu.Hands[2] = []cards.Card{{Rank: cards.Ten, Suit: cards.Diamonds}}
	eu.Hands[3] = []cards.Card{{Rank: cards.King, Suit: cards.Diamonds}}
	for seat := range 4 {
		c := eu.Hands[seat][0]
		eu, _, err = ApplyAction(eu, seat, Action{Kind: ActionPlayCard, Card: &c})
		if err != nil {
			t.Fatalf("euchre seat %d play: %v", seat, err)
		}
	}
	if eu.TeamScores[1] != 2 || eu.LastHandResult == nil || !eu.LastHandResult.Euchred {
		t.Fatalf("expected defenders Euchre +2 for team 1, got scores=%+v res=%+v", eu.TeamScores, eu.LastHandResult)
	}
}

func TestSnapshotRedactionZeroLeakage(t *testing.T) {
	st, err := NewGame(909, testSeats(), Options{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	for viewer := range 4 {
		snap := SnapshotForSeat(st, viewer)
		raw, _ := json.Marshal(snap)
		if strings.Contains(string(raw), `"kitty"`) {
			t.Fatalf("snapshot leaked hidden kitty: %s", raw)
		}
		if len(snap.MyHand) != 5 {
			t.Fatalf("expected 5 cards in viewer hand, got %d", len(snap.MyHand))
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

	for g := range 8 {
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
		st, err := NewGame(uint64(2000+g*41), seats, Options{TargetScore: 10})
		if err != nil {
			t.Fatalf("game %d NewGame: %v", g, err)
		}
		steps := 0
		for st.Phase != PhaseFinished && steps < 4000 {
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
