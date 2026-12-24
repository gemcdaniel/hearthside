package cardrooms

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/ginrummy"
)

func TestGinRummyRoom1v1PlayAndReconnect(t *testing.T) {
	mgr := NewManager(ManagerOptions{
		BotTurnDelay:   5 * time.Millisecond,
		ReconnectGrace: 200 * time.Millisecond,
		SeedFunc:       func() uint64 { return 202607 },
	})
	defer mgr.Close()

	host := PlayerIdentity{UserID: "u-host", Nickname: "Alice"}
	summary, err := mgr.CreateRoom(host, CreateRoomOptions{
		GameID:    "ginrummy",
		SeatCount: 2,
		Options:   json.RawMessage(`{"targetScore":50}`),
	})
	if err != nil {
		t.Fatalf("CreateRoom ginrummy: %v", err)
	}

	sub, err := mgr.JoinOrReconnect(summary.Code, host)
	if err != nil {
		t.Fatalf("JoinOrReconnect: %v", err)
	}
	_ = waitForMsg(t, sub, 2*time.Second)

	if err := mgr.HandleMessage(summary.Code, host.UserID, sub.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("start_game: %v", err)
	}

	var snap ginrummy.SeatSnapshot
	discardedOnce := false
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) && !discardedOnce {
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
		var act ginrummy.Action
		switch snap.Phase {
		case ginrummy.PhaseFirstDraw:
			act = ginrummy.Action{Kind: ginrummy.ActionPassUpcard}
		case ginrummy.PhaseDraw:
			act = ginrummy.Action{Kind: ginrummy.ActionDrawStock}
		case ginrummy.PhaseDiscard:
			c := snap.LegalDiscards[0]
			act = ginrummy.Action{Kind: ginrummy.ActionDiscard, Card: &c}
			discardedOnce = true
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
	if !discardedOnce {
		t.Fatalf("expected human to draw and discard (last phase=%s)", snap.Phase)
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

	// Confirm driver rejects non-2 seat counts.
	if _, err := NewGinRummyDriver().Init(1, []cards.Seat{{Index: 0}, {Index: 1}, {Index: 2}}, nil); err == nil {
		t.Fatalf("expected error for 3-seat Gin Rummy game")
	}
}
