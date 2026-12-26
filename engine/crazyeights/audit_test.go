package crazyeights

import (
	"encoding/json"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestAuditRegressionsStalemateTieSeat0AndRNGMask(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatCPU, CharacterID: cards.CharZorp, DisplayName: "Zorp", Difficulty: cards.DifficultyMedium},
	}

	// Single-round blocked stalemate tie -> WinnerSeat=-1, WinnerSeats=[0,1], IsTie=true.
	st, err := NewGame(101, seats, GameOptions{DrawRule: DrawOneThenPass})
	if err != nil {
		t.Fatalf("NewGame: %v", err)
	}
	if st.RNGState > cards.MaxSafeJSRNGState {
		t.Fatalf("RNGState exceeds JS safe int: %d", st.RNGState)
	}
	st.Hands[0] = []cards.Card{{Rank: cards.Two, Suit: cards.Clubs}, {Rank: cards.Ten, Suit: cards.Clubs}}    // 12 pts
	st.Hands[1] = []cards.Card{{Rank: cards.King, Suit: cards.Spades}, {Rank: cards.Two, Suit: cards.Spades}} // 12 pts
	st.Stock = []cards.Card{}
	st.Discard = []cards.Card{{Rank: cards.Five, Suit: cards.Hearts}}
	st.ActiveSuit = cards.Hearts
	st.ActiveSeatIndex = 0
	st.ConsecutivePasses = 0

	s1, _, err := ApplyAction(st, 0, Action{Kind: ActionPassTurn})
	if err != nil {
		t.Fatalf("pass 0: %v", err)
	}
	s2, _, err := ApplyAction(s1, 1, Action{Kind: ActionPassTurn})
	if err != nil {
		t.Fatalf("pass 1: %v", err)
	}
	if s2.Status != StatusFinished || s2.Phase != PhaseFinished || s2.WinnerSeat != -1 {
		t.Fatalf("expected finished stalemate tie, got status=%s phase=%s winnerSeat=%d", s2.Status, s2.Phase, s2.WinnerSeat)
	}
	if s2.FinishReason != "blocked_tie" || len(s2.WinnerSeats) != 2 || s2.WinnerSeats[0] != 0 || s2.WinnerSeats[1] != 1 {
		t.Fatalf("unexpected stalemate tie fields: reason=%s winners=%v", s2.FinishReason, s2.WinnerSeats)
	}
	sum := Summary(s2)
	if !sum.IsTie || len(sum.WinnerSeats) != 2 {
		t.Fatalf("expected Summary IsTie=true with 2 winners, got %+v", sum)
	}

	// Multi-round blocked stalemate tie -> PhaseHandSummary, 0 pts awarded, LastHandWinnerSeat=-1.
	mrTie, err := NewGame(102, seats, GameOptions{TargetScore: 100})
	if err != nil {
		t.Fatalf("NewGame mrTie: %v", err)
	}
	mrTie.Hands[0] = []cards.Card{{Rank: cards.King, Suit: cards.Clubs}}
	mrTie.Hands[1] = []cards.Card{{Rank: cards.Queen, Suit: cards.Diamonds}}
	mrTie.Stock = []cards.Card{}
	mrTie.Discard = []cards.Card{{Rank: cards.Three, Suit: cards.Hearts}}
	mrTie.ActiveSuit = cards.Hearts
	mrTie.ActiveSeatIndex = 0
	mr1, _, err := ApplyAction(mrTie, 0, Action{Kind: ActionPassTurn})
	if err != nil {
		t.Fatalf("mr pass 0: %v", err)
	}
	mr2, _, err := ApplyAction(mr1, 1, Action{Kind: ActionPassTurn})
	if err != nil {
		t.Fatalf("mr pass 1: %v", err)
	}
	if mr2.Phase != PhaseHandSummary || mr2.Status != StatusPlaying || mr2.LastHandWinnerSeat != -1 || mr2.HandPointsAwarded != 0 {
		t.Fatalf("expected multi-round tie hand_summary 0 pts, got phase=%s winner=%d awarded=%d", mr2.Phase, mr2.LastHandWinnerSeat, mr2.HandPointsAwarded)
	}
	if nextH, _, err := ApplyAction(mr2, 0, Action{Kind: ActionNextHand}); err != nil || nextH.Phase != PhasePlaying || nextH.HandNumber != 2 {
		t.Fatalf("expected next_hand after tie, got err=%v", err)
	}

	// Seat 0 winning Hand 1 preserves LastHandWinnerSeat=0 across JSON + TotalScore on PublicSeatSummary.
	mr, err := NewGame(103, seats, GameOptions{TargetScore: 100})
	if err != nil {
		t.Fatalf("NewGame mr: %v", err)
	}
	mr.Hands[0] = []cards.Card{{Rank: cards.Seven, Suit: cards.Hearts}}
	mr.Hands[1] = []cards.Card{{Rank: cards.King, Suit: cards.Spades}}
	mr.Discard = []cards.Card{{Rank: cards.Two, Suit: cards.Hearts}}
	mr.ActiveSuit = cards.Hearts
	mr.ActiveSeatIndex = 0

	hs, _, err := ApplyAction(mr, 0, Action{Kind: ActionPlayCard, Card: mr.Hands[0][0]})
	if err != nil {
		t.Fatalf("win hand 1: %v", err)
	}
	snap := SnapshotForSeat(hs, 0)
	raw, err := json.Marshal(snap)
	if err != nil {
		t.Fatalf("marshal snap: %v", err)
	}
	var decoded map[string]any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("unmarshal snap: %v", err)
	}
	if v, ok := decoded["lastHandWinnerSeat"]; !ok || int(v.(float64)) != 0 {
		t.Fatalf("expected lastHandWinnerSeat=0 present in JSON, got ok=%v v=%v", ok, v)
	}
	if snap.Seats[0].TotalScore != 10 {
		t.Fatalf("expected PublicSeatSummary.TotalScore=10 for seat 0, got %d", snap.Seats[0].TotalScore)
	}

	// During PhaseHandSummary: LegalActions empty and ComputeBotAction returns ActionNextHand.
	legal := LegalActions(hs, 0)
	if len(legal.PlayableCards) != 0 || legal.CanDraw || legal.CanPass {
		t.Fatalf("expected empty legal moves in hand_summary, got %+v", legal)
	}
	cfg, _ := cards.NewBotConfig(cards.CharZorp, cards.DifficultyMedium)
	botAct, err := ComputeBotAction(hs, 1, cfg)
	if err != nil || botAct.Kind != ActionNextHand {
		t.Fatalf("expected ActionNextHand from bot in hand_summary, got act=%+v err=%v", botAct, err)
	}
}
