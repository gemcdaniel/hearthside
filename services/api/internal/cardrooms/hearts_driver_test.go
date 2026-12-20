package cardrooms

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/hearts"
)

func TestHeartsRoomMixedHumanCPUPassAndReconnect(t *testing.T) {
	mgr := NewManager(ManagerOptions{
		BotTurnDelay:   5 * time.Millisecond,
		ReconnectGrace: 200 * time.Millisecond,
		SeedFunc:       func() uint64 { return 202604 },
	})
	defer mgr.Close()

	host := PlayerIdentity{UserID: "u-host", Nickname: "Alice"}
	summary, err := mgr.CreateRoom(host, CreateRoomOptions{
		GameID:    "hearts",
		SeatCount: 4,
		Options:   json.RawMessage(`{"targetScore":50}`),
	})
	if err != nil {
		t.Fatalf("CreateRoom hearts: %v", err)
	}

	sub, err := mgr.JoinOrReconnect(summary.Code, host)
	if err != nil {
		t.Fatalf("JoinOrReconnect: %v", err)
	}
	_ = waitForMsg(t, sub, 2*time.Second)

	// Start game: 1 human + 3 CPUs in simultaneous passing phase.
	if err := mgr.HandleMessage(summary.Code, host.UserID, sub.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("start_game: %v", err)
	}

	// Wait until all 3 CPUs have auto-submitted their passes.
	var snap hearts.SeatSnapshot
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		msg := waitForMsg(t, sub, 2*time.Second)
		if msg.Type != ServerMsgStateSnapshot || msg.Room == nil || len(msg.Room.DriverState) == 0 {
			continue
		}
		if err := json.Unmarshal(msg.Room.DriverState, &snap); err != nil {
			t.Fatalf("unmarshal snapshot: %v", err)
		}
		if snap.Seats[1].HasSubmittedPass && snap.Seats[2].HasSubmittedPass && snap.Seats[3].HasSubmittedPass {
			break
		}
	}
	if !snap.Seats[1].HasSubmittedPass || !snap.Seats[2].HasSubmittedPass || !snap.Seats[3].HasSubmittedPass {
		t.Fatalf("expected all 3 CPUs to auto-submit pass, got %+v", snap.Seats)
	}
	if snap.Phase != hearts.PhasePassing || len(snap.MyHand) != 13 {
		t.Fatalf("expected passing with 13 cards, got phase=%s len=%d", snap.Phase, len(snap.MyHand))
	}

	// Human submits 3-card pass -> transitions to playing phase.
	passAction, _ := json.Marshal(hearts.Action{
		Kind:  hearts.ActionSubmitPass,
		Cards: snap.MyHand[:3],
	})
	if err := mgr.HandleMessage(summary.Code, host.UserID, sub.ConnID, ClientMessage{
		Type:   ClientMsgAction,
		Action: passAction,
	}); err != nil {
		t.Fatalf("submit_pass: %v", err)
	}

	// Wait until it's the human's turn to play a card in PhasePlaying.
	deadline = time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		msg := waitForMsg(t, sub, 2*time.Second)
		if msg.Type != ServerMsgStateSnapshot || msg.Room == nil || len(msg.Room.DriverState) == 0 {
			continue
		}
		if err := json.Unmarshal(msg.Room.DriverState, &snap); err != nil {
			t.Fatalf("unmarshal snapshot: %v", err)
		}
		if snap.Phase == hearts.PhasePlaying && snap.ActiveSeat == 0 && len(snap.LegalCards) > 0 {
			break
		}
	}
	if snap.Phase != hearts.PhasePlaying || snap.ActiveSeat != 0 || len(snap.LegalCards) == 0 {
		t.Fatalf("expected human turn in playing phase, got phase=%s active=%d legal=%d", snap.Phase, snap.ActiveSeat, len(snap.LegalCards))
	}

	// Simulate disconnect & reconnect within grace window.
	mgr.Disconnect(summary.Code, host.UserID, sub.ConnID)
	reSub, err := mgr.JoinOrReconnect(summary.Code, host)
	if err != nil {
		t.Fatalf("reconnect: %v", err)
	}
	reSnapMsg := waitForMsg(t, reSub, 2*time.Second)
	if reSnapMsg.Room == nil || len(reSnapMsg.Room.DriverState) == 0 {
		t.Fatalf("expected snapshot on reconnect")
	}
	if err := json.Unmarshal(reSnapMsg.Room.DriverState, &snap); err != nil {
		t.Fatalf("unmarshal reconnect snapshot: %v", err)
	}
	if snap.Phase != hearts.PhasePlaying || len(snap.LegalCards) == 0 {
		t.Fatalf("expected restored playing turn after reconnect")
	}

	// Human plays first legal card.
	playCard := snap.LegalCards[0]
	playAction, _ := json.Marshal(hearts.Action{
		Kind: hearts.ActionPlayCard,
		Card: &playCard,
	})
	if err := mgr.HandleMessage(summary.Code, host.UserID, reSub.ConnID, ClientMessage{
		Type:   ClientMsgAction,
		Action: playAction,
	}); err != nil {
		t.Fatalf("play_card: %v", err)
	}

	// Confirm the driver rejects non-4 seat counts.
	if _, err := NewHeartsDriver().Init(1, []cards.Seat{{Index: 0}, {Index: 1}}, nil); err == nil {
		t.Fatalf("expected error for 2-seat Hearts game")
	}
}

func waitForMsg(t *testing.T, sub *Subscription, timeout time.Duration) ServerMessage {
	t.Helper()
	select {
	case raw := <-sub.SendCh:
		var msg ServerMessage
		if err := json.Unmarshal(raw, &msg); err != nil {
			t.Fatalf("unmarshal server msg: %v", err)
		}
		return msg
	case <-time.After(timeout):
		t.Fatalf("timed out waiting for server message")
		return ServerMessage{}
	}
}
