package gofish

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func makeSeats(count int) []cards.Seat {
	roster := cards.Characters()
	seats := make([]cards.Seat, count)
	for i := range count {
		seats[i] = cards.Seat{
			Index:       i,
			Kind:        cards.SeatCPU,
			CharacterID: roster[i%len(roster)].ID,
			DisplayName: roster[i%len(roster)].Name,
			Difficulty:  cards.DifficultyMedium,
		}
	}
	return seats
}

func TestDealSizesAndCardConservation(t *testing.T) {
	for _, tc := range []struct {
		players  int
		wantHand int
	}{
		{2, 7},
		{3, 5},
		{4, 5},
	} {
		for seed := uint64(1); seed <= 20; seed++ {
			st, err := NewGame(seed, makeSeats(tc.players))
			if err != nil {
				t.Fatalf("NewGame(%d, %d): %v", seed, tc.players, err)
			}
			total := len(st.Pond)
			for i, h := range st.Hands {
				total += len(h)
				if len(st.Books[i]) == 0 && len(h) != tc.wantHand {
					t.Fatalf("players=%d seed=%d seat=%d hand=%d, want %d", tc.players, seed, i, len(h), tc.wantHand)
				}
			}
			for _, b := range st.Books {
				total += len(b) * 4
			}
			if total != 52 {
				t.Fatalf("card conservation failed: total=%d, want 52", total)
			}
		}
	}
}

func TestHitTransferBookCompletionAndGoAgain(t *testing.T) {
	st := &GameState{
		Seats: makeSeats(2),
		Hands: [][]cards.Card{
			{
				{Rank: cards.Seven, Suit: cards.Clubs},
				{Rank: cards.Seven, Suit: cards.Diamonds},
				{Rank: cards.Ace, Suit: cards.Spades},
			},
			{
				{Rank: cards.Seven, Suit: cards.Hearts},
				{Rank: cards.Seven, Suit: cards.Spades},
				{Rank: cards.Two, Suit: cards.Clubs},
			},
		},
		Books:           [][]cards.Rank{{}, {}},
		Pond:            []cards.Card{{Rank: cards.King, Suit: cards.Hearts}},
		ActiveSeatIndex: 0,
		WinnerSeats:     []int{},
		Status:          StatusPlaying,
		GoAgainOnWish:   true,
		AskHistory:      []AskRecord{},
	}

	next, banter, err := ApplyAction(st, 0, AskAction{TargetSeat: 1, Rank: cards.Seven})
	if err != nil {
		t.Fatalf("ApplyAction hit failed: %v", err)
	}
	if next.ActiveSeatIndex != 0 {
		t.Fatalf("expected asker to go again on hit, got activeSeat=%d", next.ActiveSeatIndex)
	}
	if len(next.Books[0]) != 1 || next.Books[0][0] != cards.Seven {
		t.Fatalf("expected completed book of 7s for seat 0, got %+v", next.Books[0])
	}
	if next.LastEvent == nil || next.LastEvent.CardsTransferred != 2 || next.LastEvent.WentFishing {
		t.Fatalf("unexpected LastEvent: %+v", next.LastEvent)
	}
	if len(banter) == 0 {
		t.Fatal("expected banter events on hit + book completion")
	}
}

func TestGoFishFishedWishAndEmptyHandRefill(t *testing.T) {
	// Fished your wish keeps turn.
	wishState := &GameState{
		Seats: makeSeats(2),
		Hands: [][]cards.Card{
			{{Rank: cards.Queen, Suit: cards.Clubs}},
			{{Rank: cards.Two, Suit: cards.Hearts}},
		},
		Books:           [][]cards.Rank{{}, {}},
		Pond:            []cards.Card{{Rank: cards.Queen, Suit: cards.Spades}},
		ActiveSeatIndex: 0,
		WinnerSeats:     []int{},
		Status:          StatusPlaying,
		GoAgainOnWish:   true,
		AskHistory:      []AskRecord{},
	}
	afterWish, _, err := ApplyAction(wishState, 0, AskAction{TargetSeat: 1, Rank: cards.Queen})
	if err != nil {
		t.Fatalf("wish ApplyAction failed: %v", err)
	}
	if afterWish.ActiveSeatIndex != 0 || afterWish.LastEvent == nil || !afterWish.LastEvent.FishedWish {
		t.Fatalf("expected fishedWish extra turn, got active=%d ev=%+v", afterWish.ActiveSeatIndex, afterWish.LastEvent)
	}

	// Emptying a hand refills 1 card from pond while pond is non-empty.
	refillState := &GameState{
		Seats: makeSeats(2),
		Hands: [][]cards.Card{
			{
				{Rank: cards.Four, Suit: cards.Clubs},
				{Rank: cards.Four, Suit: cards.Diamonds},
				{Rank: cards.Four, Suit: cards.Hearts},
			},
			{{Rank: cards.Four, Suit: cards.Spades}},
		},
		Books:           [][]cards.Rank{{}, {}},
		Pond:            []cards.Card{{Rank: cards.Nine, Suit: cards.Clubs}, {Rank: cards.Ten, Suit: cards.Hearts}},
		ActiveSeatIndex: 0,
		WinnerSeats:     []int{},
		Status:          StatusPlaying,
		GoAgainOnWish:   true,
		AskHistory:      []AskRecord{},
	}
	afterRefill, _, err := ApplyAction(refillState, 0, AskAction{TargetSeat: 1, Rank: cards.Four})
	if err != nil {
		t.Fatalf("refill ApplyAction failed: %v", err)
	}
	if len(afterRefill.Hands[0]) != 1 || len(afterRefill.Hands[1]) != 1 || len(afterRefill.Pond) != 0 {
		t.Fatalf("expected both emptied hands to refill 1 card from pond: h0=%d h1=%d pond=%d",
			len(afterRefill.Hands[0]), len(afterRefill.Hands[1]), len(afterRefill.Pond))
	}
}

func TestTieWinnersSupported(t *testing.T) {
	st := &GameState{
		Seats: makeSeats(2),
		Hands: [][]cards.Card{
			{{Rank: cards.Ace, Suit: cards.Clubs}},
			{{Rank: cards.Ace, Suit: cards.Diamonds}},
		},
		Books: [][]cards.Rank{
			{cards.Two, cards.Three, cards.Four, cards.Five, cards.Six, cards.Seven},
			{cards.Eight, cards.Nine, cards.Ten, cards.Jack, cards.Queen, cards.King},
		},
		Pond:            []cards.Card{},
		ActiveSeatIndex: 0,
		WinnerSeats:     []int{},
		Status:          StatusPlaying,
		GoAgainOnWish:   true,
		AskHistory:      []AskRecord{},
	}
	// Fake a tie check directly.
	st.computeWinners()
	if st.Status != StatusFinished || len(st.WinnerSeats) != 2 {
		t.Fatalf("expected 2 tied winners, got status=%s winners=%v", st.Status, st.WinnerSeats)
	}
}

func TestSnapshotForSeatRedaction(t *testing.T) {
	st, err := NewGame(404, makeSeats(4))
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	snap := SnapshotForSeat(st, 0)
	raw, err := json.Marshal(snap)
	if err != nil {
		t.Fatalf("marshal snapshot: %v", err)
	}
	rawStr := string(raw)
	for seat := 1; seat < 4; seat++ {
		for _, c := range st.Hands[seat] {
			if strings.Contains(rawStr, `"`+c.String()+`"`) {
				t.Fatalf("hidden-hand leak: seat 0 snapshot contained seat %d card %s", seat, c.String())
			}
		}
	}
}

func TestFullFourBotSimulationsAllCharactersAndDifficulties(t *testing.T) {
	roster := cards.Characters()
	diffs := []cards.Difficulty{cards.DifficultyEasy, cards.DifficultyMedium, cards.DifficultyHard}

	for dIdx, diff := range diffs {
		for group := range 2 {
			seats := make([]cards.Seat, 4)
			cfgs := make([]cards.BotConfig, 4)
			for i := range 4 {
				ch := roster[(group*4+i)%len(roster)]
				seats[i] = cards.Seat{
					Index:       i,
					Kind:        cards.SeatCPU,
					CharacterID: ch.ID,
					DisplayName: ch.Name,
					Difficulty:  diff,
				}
				cfg, err := cards.NewBotConfig(ch.ID, diff)
				if err != nil {
					t.Fatalf("NewBotConfig: %v", err)
				}
				cfgs[i] = cfg
			}

			seed := uint64(2000 + dIdx*20 + group)
			st, err := NewGame(seed, seats)
			if err != nil {
				t.Fatalf("NewGame: %v", err)
			}
			steps := 0
			for st.Status == StatusPlaying && steps < 600 {
				actor := st.ActiveSeat()
				act, err := ComputeBotAction(st, actor, cfgs[actor])
				if err != nil {
					t.Fatalf("ComputeBotAction diff=%s step=%d: %v", diff, steps, err)
				}
				st, _, err = ApplyAction(st, actor, act)
				if err != nil {
					t.Fatalf("ApplyAction diff=%s step=%d act=%+v: %v", diff, steps, act, err)
				}
				steps++
			}
			if st.Status != StatusFinished {
				t.Fatalf("game did not finish: diff=%s group=%d steps=%d books=%d", diff, group, steps, st.totalCompletedBooks())
			}
			if st.totalCompletedBooks() != totalBooks {
				t.Fatalf("expected %d total books, got %d", totalBooks, st.totalCompletedBooks())
			}
		}
	}
}

func TestWASMAPIHelpers(t *testing.T) {
	rawNew := NewGameJSON(`{"seed":12,"seats":[{"kind":"human","displayName":"A"},{"kind":"cpu","characterId":"maya","difficulty":"hard"}]}`)
	var created stateResponse
	if err := json.Unmarshal([]byte(rawNew), &created); err != nil || !created.OK || created.State == nil {
		t.Fatalf("NewGameJSON failed: %s", rawNew)
	}
	rawSnap := SnapshotForSeatJSON(`{"state":` + mustMarshal(t, created.State) + `,"viewerSeat":0}`)
	var snapResp snapshotResponse
	if err := json.Unmarshal([]byte(rawSnap), &snapResp); err != nil || !snapResp.OK || snapResp.Snapshot.ViewerSeat != 0 {
		t.Fatalf("SnapshotForSeatJSON failed: %s", rawSnap)
	}
	rawBot := ComputeBotActionJSON(`{"state":` + mustMarshal(t, created.State) + `,"seatIndex":0,"characterId":"zorp","difficulty":"medium"}`)
	var botResp botActionResponse
	if err := json.Unmarshal([]byte(rawBot), &botResp); err != nil || !botResp.OK {
		t.Fatalf("ComputeBotActionJSON failed: %s", rawBot)
	}
	rawApply := ApplyActionJSON(`{"state":` + mustMarshal(t, created.State) + `,"seatIndex":0,"action":` + mustMarshal(t, botResp.Action) + `}`)
	var applied stateResponse
	if err := json.Unmarshal([]byte(rawApply), &applied); err != nil || !applied.OK {
		t.Fatalf("ApplyActionJSON failed: %s", rawApply)
	}
}

func mustMarshal(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("json.Marshal: %v", err)
	}
	return string(b)
}
