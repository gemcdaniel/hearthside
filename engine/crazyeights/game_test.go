package crazyeights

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

func TestDealSizesAndNonEightStarter(t *testing.T) {
	for _, tc := range []struct {
		players  int
		wantHand int
	}{
		{2, 7},
		{3, 5},
		{4, 5},
	} {
		for seed := uint64(1); seed <= 25; seed++ {
			st, err := NewGame(seed, makeSeats(tc.players), GameOptions{})
			if err != nil {
				t.Fatalf("NewGame(%d, %d): %v", seed, tc.players, err)
			}
			for i, h := range st.Hands {
				if len(h) != tc.wantHand {
					t.Fatalf("players=%d seed=%d seat=%d hand=%d, want %d", tc.players, seed, i, len(h), tc.wantHand)
				}
			}
			if len(st.Discard) != 1 || st.Discard[0].Rank == cards.Eight {
				t.Fatalf("players=%d seed=%d invalid starter discard: %+v", tc.players, seed, st.Discard)
			}
			if st.ActiveSuit != st.Discard[0].Suit {
				t.Fatalf("activeSuit=%s != starter suit=%s", st.ActiveSuit, st.Discard[0].Suit)
			}
			total := len(st.Stock) + len(st.Discard)
			for _, h := range st.Hands {
				total += len(h)
			}
			if total != 52 {
				t.Fatalf("card conservation failed: total=%d, want 52", total)
			}
		}
	}
}

func TestPlayValidationWildEightAndScoring(t *testing.T) {
	if got := CardPoints(cards.Card{Rank: cards.Eight, Suit: cards.Spades}); got != 50 {
		t.Fatalf("Eight points = %d, want 50", got)
	}
	if got := CardPoints(cards.Card{Rank: cards.King, Suit: cards.Hearts}); got != 10 {
		t.Fatalf("King points = %d, want 10", got)
	}
	if got := CardPoints(cards.Card{Rank: cards.Ace, Suit: cards.Clubs}); got != 1 {
		t.Fatalf("Ace points = %d, want 1", got)
	}
	if got := CardPoints(cards.Card{Rank: cards.Seven, Suit: cards.Diamonds}); got != 7 {
		t.Fatalf("Seven points = %d, want 7", got)
	}

	st := &GameState{
		Seats: makeSeats(2),
		Hands: [][]cards.Card{
			{{Rank: cards.Eight, Suit: cards.Clubs}, {Rank: cards.Three, Suit: cards.Diamonds}},
			{{Rank: cards.King, Suit: cards.Hearts}, {Rank: cards.Two, Suit: cards.Spades}},
		},
		Stock:           []cards.Card{{Rank: cards.Four, Suit: cards.Clubs}},
		Discard:         []cards.Card{{Rank: cards.Five, Suit: cards.Hearts}},
		ActiveSuit:      cards.Hearts,
		ActiveSeatIndex: 0,
		DrawRule:        DrawOneThenPass,
		WinnerSeat:      -1,
		Scores:          make([]int, 2),
		Status:          StatusPlaying,
		VoidSuits:       make(map[int][]cards.Suit),
	}

	// Non-matching card rejected.
	if _, _, err := ApplyAction(st, 0, Action{
		Kind: ActionPlayCard,
		Card: cards.Card{Rank: cards.Three, Suit: cards.Diamonds},
	}); err == nil {
		t.Fatal("expected illegal non-matching play to fail")
	}

	// Wild 8 without declaredSuit rejected.
	if _, _, err := ApplyAction(st, 0, Action{
		Kind: ActionPlayCard,
		Card: cards.Card{Rank: cards.Eight, Suit: cards.Clubs},
	}); err == nil {
		t.Fatal("expected wild 8 without declaredSuit to fail")
	}

	// Wild 8 with declaredSuit succeeds and emits EventBigPlay.
	next, events, err := ApplyAction(st, 0, Action{
		Kind:         ActionPlayCard,
		Card:         cards.Card{Rank: cards.Eight, Suit: cards.Clubs},
		DeclaredSuit: cards.Spades,
	})
	if err != nil {
		t.Fatalf("wild 8 play failed: %v", err)
	}
	if next.ActiveSuit != cards.Spades || next.ActiveSeatIndex != 1 {
		t.Fatalf("unexpected state after wild 8: suit=%s active=%d", next.ActiveSuit, next.ActiveSeatIndex)
	}
	if len(events) == 0 || events[0] != cards.EventBigPlay {
		t.Fatalf("expected EventBigPlay, got %v", events)
	}
}

func TestStockReshuffleAndBlockedLowestPointsFinish(t *testing.T) {
	// Reshuffle discard (keeping top card) when stock is empty on draw.
	st := &GameState{
		Seats: makeSeats(2),
		Hands: [][]cards.Card{
			{{Rank: cards.Two, Suit: cards.Clubs}},
			{{Rank: cards.Three, Suit: cards.Clubs}},
		},
		Stock: []cards.Card{},
		Discard: []cards.Card{
			{Rank: cards.Nine, Suit: cards.Spades},
			{Rank: cards.Four, Suit: cards.Hearts},
		},
		ActiveSuit:      cards.Hearts,
		ActiveSeatIndex: 0,
		DrawRule:        DrawOneThenPass,
		WinnerSeat:      -1,
		Scores:          make([]int, 2),
		Status:          StatusPlaying,
		VoidSuits:       make(map[int][]cards.Suit),
	}
	drawn, _, err := ApplyAction(st, 0, Action{Kind: ActionDrawCard})
	if err != nil {
		t.Fatalf("draw with empty stock + reshuffleable discard failed: %v", err)
	}
	if len(drawn.Hands[0]) != 2 || len(drawn.Discard) != 1 || drawn.Discard[0].Rank != cards.Four {
		t.Fatalf("unexpected reshuffle result: hand=%d discard=%+v", len(drawn.Hands[0]), drawn.Discard)
	}

	// Deadlock prevention: when stock is empty and discard has only 1 card, consecutive passes finish by lowest points.
	blocked := &GameState{
		Seats: makeSeats(2),
		Hands: [][]cards.Card{
			{{Rank: cards.King, Suit: cards.Clubs}}, // 10 pts
			{{Rank: cards.Two, Suit: cards.Clubs}},  // 2 pts (winner)
		},
		Stock:           []cards.Card{},
		Discard:         []cards.Card{{Rank: cards.Five, Suit: cards.Hearts}},
		ActiveSuit:      cards.Hearts,
		ActiveSeatIndex: 0,
		DrawRule:        DrawOneThenPass,
		WinnerSeat:      -1,
		Scores:          make([]int, 2),
		Status:          StatusPlaying,
		VoidSuits:       make(map[int][]cards.Suit),
	}
	after1, _, err := ApplyAction(blocked, 0, Action{Kind: ActionPassTurn})
	if err != nil {
		t.Fatalf("first blocked pass failed: %v", err)
	}
	after2, _, err := ApplyAction(after1, 1, Action{Kind: ActionPassTurn})
	if err != nil {
		t.Fatalf("second blocked pass failed: %v", err)
	}
	if after2.Status != StatusFinished || after2.WinnerSeat != 1 || after2.FinishReason != "blocked_lowest_points" {
		t.Fatalf("unexpected blocked finish: status=%s winner=%d reason=%s", after2.Status, after2.WinnerSeat, after2.FinishReason)
	}
}

func TestSnapshotForSeatRedaction(t *testing.T) {
	st, err := NewGame(777, makeSeats(4), GameOptions{})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	snap0 := SnapshotForSeat(st, 0)
	raw0, err := json.Marshal(snap0)
	if err != nil {
		t.Fatalf("marshal snap0: %v", err)
	}
	if len(snap0.MyHand) != 5 {
		t.Fatalf("expected 5 cards in seat 0 hand, got %d", len(snap0.MyHand))
	}
	rawStr := string(raw0)
	// Ensure no card from seats 1, 2, or 3 appears in seat 0's snapshot (unless it's the top discard).
	for seat := 1; seat < 4; seat++ {
		for _, c := range st.Hands[seat] {
			if c == snap0.TopDiscard {
				continue
			}
			if strings.Contains(rawStr, `"`+c.String()+`"`) {
				t.Fatalf("hidden-hand leak: seat 0 snapshot contained seat %d card %s", seat, c.String())
			}
		}
	}
}

func TestFullFourBotSimulationsAllCharactersAndDifficulties(t *testing.T) {
	roster := cards.Characters()
	diffs := []cards.Difficulty{cards.DifficultyEasy, cards.DifficultyMedium, cards.DifficultyHard}
	rules := []DrawRule{DrawOneThenPass, DrawUntilPlayable}

	for rIdx, rule := range rules {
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

				seed := uint64(1000 + rIdx*100 + dIdx*10 + group)
				st, err := NewGame(seed, seats, GameOptions{DrawRule: rule})
				if err != nil {
					t.Fatalf("NewGame: %v", err)
				}
				steps := 0
				for st.Status == StatusPlaying && steps < 400 {
					actor := st.ActiveSeat()
					act, err := ComputeBotAction(st, actor, cfgs[actor])
					if err != nil {
						t.Fatalf("ComputeBotAction rule=%s diff=%s step=%d: %v", rule, diff, steps, err)
					}
					st, _, err = ApplyAction(st, actor, act)
					if err != nil {
						t.Fatalf("ApplyAction rule=%s diff=%s step=%d act=%+v: %v", rule, diff, steps, act, err)
					}
					steps++
				}
				if st.Status != StatusFinished {
					t.Fatalf("game did not terminate: rule=%s diff=%s group=%d steps=%d", rule, diff, group, steps)
				}
			}
		}
	}
}

func TestWASMAPIHelpers(t *testing.T) {
	newRespRaw := NewGameJSON(`{"seed":42,"seats":[{"kind":"human","displayName":"A"},{"kind":"cpu","characterId":"zorp","difficulty":"hard"}]}`)
	var created stateResponse
	if err := json.Unmarshal([]byte(newRespRaw), &created); err != nil || !created.OK || created.State == nil {
		t.Fatalf("NewGameJSON failed: %s", newRespRaw)
	}

	snapRaw := SnapshotForSeatJSON(`{"state":` + mustMarshal(t, created.State) + `,"viewerSeat":0}`)
	var snapResp snapshotResponse
	if err := json.Unmarshal([]byte(snapRaw), &snapResp); err != nil || !snapResp.OK || len(snapResp.Snapshot.MyHand) != 7 {
		t.Fatalf("SnapshotForSeatJSON failed: %s", snapRaw)
	}

	botRaw := ComputeBotActionJSON(`{"state":` + mustMarshal(t, created.State) + `,"seatIndex":0,"characterId":"pip","difficulty":"easy"}`)
	var botResp botActionResponse
	if err := json.Unmarshal([]byte(botRaw), &botResp); err != nil || !botResp.OK {
		t.Fatalf("ComputeBotActionJSON failed: %s", botRaw)
	}

	applyRaw := ApplyActionJSON(`{"state":` + mustMarshal(t, created.State) + `,"seatIndex":0,"action":` + mustMarshal(t, botResp.Action) + `}`)
	var applied stateResponse
	if err := json.Unmarshal([]byte(applyRaw), &applied); err != nil || !applied.OK {
		t.Fatalf("ApplyActionJSON failed: %s", applyRaw)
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
