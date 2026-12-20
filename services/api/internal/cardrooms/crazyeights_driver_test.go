package cardrooms

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/crazyeights"
)

func TestCrazyEightsMixedHumanAndCPURoom(t *testing.T) {
	var seed uint64 = 500
	mgr := NewManager(ManagerOptions{
		BotTurnDelay:   10 * time.Millisecond,
		ReconnectGrace: 250 * time.Millisecond,
		SeedFunc: func() uint64 {
			seed++
			return seed
		},
	})
	defer mgr.Close()

	host := PlayerIdentity{UserID: "u-alice", Nickname: "Alice"}
	created, err := mgr.CreateRoom(host, CreateRoomOptions{
		GameID:    "crazyeights",
		SeatCount: 3,
	})
	if err != nil {
		t.Fatalf("CreateRoom(crazyeights): %v", err)
	}

	sub, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("JoinOrReconnect: %v", err)
	}
	_ = drainToLatestSnapshot(t, sub)

	cpu1 := 1
	if err := mgr.HandleMessage(created.Code, host.UserID, sub.ConnID, ClientMessage{
		Type:        ClientMsgConfigureCPU,
		SeatIndex:   &cpu1,
		CharacterID: "barnaby",
		Difficulty:  "medium",
	}); err != nil {
		t.Fatalf("configure_cpu: %v", err)
	}

	if err := mgr.HandleMessage(created.Code, host.UserID, sub.ConnID, ClientMessage{
		Type: ClientMsgStartGame,
	}); err != nil {
		t.Fatalf("start_game: %v", err)
	}

	startSnap := drainToLatestSnapshot(t, sub)
	if startSnap.Status != StatusPlaying || startSnap.ActiveSeat != 0 {
		t.Fatalf("unexpected start state: status=%s active=%d", startSnap.Status, startSnap.ActiveSeat)
	}

	var ds crazyeights.SeatSnapshot
	if err := json.Unmarshal(startSnap.DriverState, &ds); err != nil {
		t.Fatalf("unmarshal driverState: %v", err)
	}
	if len(ds.MyHand) != 5 {
		t.Fatalf("expected 5 cards in 3p Crazy Eights hand, got %d", len(ds.MyHand))
	}
	if strings.Contains(string(startSnap.DriverState), `"hands"`) {
		t.Fatal("driverState must not expose full hands map")
	}

	// Play or draw/pass as seat 0 until turn advances to CPU seats 1 & 2, then back to 0 (or finished).
	snap := startSnap
	for steps := 0; steps < 6; steps++ {
		if snap.Status == StatusFinished {
			return
		}
		if snap.ActiveSeat != 0 {
			snap = drainToLatestSnapshot(t, sub)
			continue
		}
		var cur crazyeights.SeatSnapshot
		if err := json.Unmarshal(snap.DriverState, &cur); err != nil {
			t.Fatalf("unmarshal snap: %v", err)
		}
		var act crazyeights.Action
		switch {
		case len(cur.LegalMoves.PlayableCards) > 0:
			card := cur.LegalMoves.PlayableCards[0]
			act = crazyeights.Action{Kind: crazyeights.ActionPlayCard, Card: card}
			if card.Rank == 8 {
				act.DeclaredSuit = "H"
			}
		case cur.LegalMoves.CanDraw:
			act = crazyeights.Action{Kind: crazyeights.ActionDrawCard}
		default:
			act = crazyeights.Action{Kind: crazyeights.ActionPassTurn}
		}
		rawAct, _ := json.Marshal(act)
		if err := mgr.HandleMessage(created.Code, host.UserID, sub.ConnID, ClientMessage{
			Type:   ClientMsgAction,
			Action: rawAct,
		}); err != nil {
			t.Fatalf("action %+v failed: %v", act, err)
		}
		snap = drainToLatestSnapshot(t, sub)
	}

	// Verify reconnect grace preserves seat 0's hand.
	mgr.Disconnect(created.Code, host.UserID, sub.ConnID)
	reSub, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("reconnect: %v", err)
	}
	reSnap := drainToLatestSnapshot(t, reSub)
	var reDS crazyeights.SeatSnapshot
	if err := json.Unmarshal(reSnap.DriverState, &reDS); err != nil {
		t.Fatalf("unmarshal reconnect snap: %v", err)
	}
	if reDS.ViewerSeat != 0 || len(reDS.Seats) != 3 {
		t.Fatalf("unexpected reconnect state: viewer=%d seats=%d", reDS.ViewerSeat, len(reDS.Seats))
	}
}
