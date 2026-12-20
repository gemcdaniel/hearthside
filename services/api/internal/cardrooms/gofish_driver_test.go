package cardrooms

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/gofish"
)

func TestGoFishMixedHumanAndCPURoom(t *testing.T) {
	var seed uint64 = 900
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
		GameID:    "gofish",
		SeatCount: 3,
	})
	if err != nil {
		t.Fatalf("CreateRoom(gofish): %v", err)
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
		CharacterID: "nana_ruth",
		Difficulty:  "hard",
	}); err != nil {
		t.Fatalf("configure_cpu: %v", err)
	}

	if err := mgr.HandleMessage(created.Code, host.UserID, sub.ConnID, ClientMessage{
		Type: ClientMsgStartGame,
	}); err != nil {
		t.Fatalf("start_game: %v", err)
	}

	snap := drainToLatestSnapshot(t, sub)
	if snap.Status != StatusPlaying {
		t.Fatalf("expected playing status, got %s", snap.Status)
	}
	if strings.Contains(string(snap.DriverState), `"hands"`) {
		t.Fatal("driverState must not expose full hands map")
	}

	// Play several turns alternating between human and server-paced CPUs.
	for steps := 0; steps < 6; steps++ {
		if snap.Status == StatusFinished {
			return
		}
		if snap.ActiveSeat != 0 {
			snap = drainToLatestSnapshot(t, sub)
			continue
		}
		var cur gofish.SeatSnapshot
		if err := json.Unmarshal(snap.DriverState, &cur); err != nil {
			t.Fatalf("unmarshal snap: %v", err)
		}
		if len(cur.LegalMoves.Actions) == 0 {
			break
		}
		rawAct, _ := json.Marshal(cur.LegalMoves.Actions[0])
		if err := mgr.HandleMessage(created.Code, host.UserID, sub.ConnID, ClientMessage{
			Type:   ClientMsgAction,
			Action: rawAct,
		}); err != nil {
			t.Fatalf("action failed: %v", err)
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
	var reDS gofish.SeatSnapshot
	if err := json.Unmarshal(reSnap.DriverState, &reDS); err != nil {
		t.Fatalf("unmarshal reconnect snap: %v", err)
	}
	if reDS.ViewerSeat != 0 || len(reDS.Seats) != 3 {
		t.Fatalf("unexpected reconnect state: viewer=%d seats=%d", reDS.ViewerSeat, len(reDS.Seats))
	}
}
