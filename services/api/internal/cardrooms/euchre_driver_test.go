package cardrooms

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/euchre"
)

func TestEuchreRoomMixedHumanCPUBiddingAndReconnect(t *testing.T) {
	mgr := NewManager(ManagerOptions{
		BotTurnDelay:   5 * time.Millisecond,
		ReconnectGrace: 200 * time.Millisecond,
		SeedFunc:       func() uint64 { return 202605 },
	})
	defer mgr.Close()

	host := PlayerIdentity{UserID: "u-host", Nickname: "Alice"}
	summary, err := mgr.CreateRoom(host, CreateRoomOptions{
		GameID:    "euchre",
		SeatCount: 4,
		Options:   json.RawMessage(`{"targetScore":5,"stickTheDealer":true}`),
	})
	if err != nil {
		t.Fatalf("CreateRoom euchre: %v", err)
	}

	sub, err := mgr.JoinOrReconnect(summary.Code, host)
	if err != nil {
		t.Fatalf("JoinOrReconnect: %v", err)
	}
	_ = waitForMsg(t, sub, 2*time.Second)

	if err := mgr.HandleMessage(summary.Code, host.UserID, sub.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("start_game: %v", err)
	}

	// Drive human actions (dealer discard, bidding, or card play) until at least 1 card played.
	var snap euchre.SeatSnapshot
	playedOnce := false
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) && !playedOnce {
		msg := waitForMsg(t, sub, 2*time.Second)
		if msg.Type != ServerMsgStateSnapshot || msg.Room == nil || len(msg.Room.DriverState) == 0 {
			continue
		}
		if err := json.Unmarshal(msg.Room.DriverState, &snap); err != nil {
			t.Fatalf("unmarshal snapshot: %v", err)
		}
		if snap.ActiveSeat != 0 {
			continue
		}
		var act euchre.Action
		switch snap.Phase {
		case euchre.PhaseBidRound1:
			act = euchre.Action{Kind: euchre.ActionOrderUp}
		case euchre.PhaseDealerDiscard:
			c := snap.MyHand[0]
			act = euchre.Action{Kind: euchre.ActionDiscard, Card: &c}
		case euchre.PhaseBidRound2:
			act = euchre.Action{Kind: euchre.ActionCallTrump, Suit: snap.LegalCallSuits[0]}
		case euchre.PhasePlaying:
			c := snap.LegalCards[0]
			act = euchre.Action{Kind: euchre.ActionPlayCard, Card: &c}
			playedOnce = true
		default:
			continue
		}
		rawAct, _ := json.Marshal(act)
		if err := mgr.HandleMessage(summary.Code, host.UserID, sub.ConnID, ClientMessage{
			Type:   ClientMsgAction,
			Action: rawAct,
		}); err != nil {
			t.Fatalf("action %s failed: %v", act.Kind, err)
		}
	}
	if !playedOnce {
		t.Fatalf("expected human to reach playing phase and play a card (last phase=%s)", snap.Phase)
	}

	// Verify disconnect & reconnect within grace window.
	mgr.Disconnect(summary.Code, host.UserID, sub.ConnID)
	reSub, err := mgr.JoinOrReconnect(summary.Code, host)
	if err != nil {
		t.Fatalf("reconnect: %v", err)
	}
	reMsg := waitForMsg(t, reSub, 2*time.Second)
	if reMsg.Room == nil || len(reMsg.Room.DriverState) == 0 {
		t.Fatalf("expected snapshot after reconnect")
	}

	// Confirm driver rejects non-4 seat counts.
	if _, err := NewEuchreDriver().Init(1, []cards.Seat{{Index: 0}, {Index: 1}}, nil); err == nil {
		t.Fatalf("expected error for 2-seat Euchre game")
	}
}
