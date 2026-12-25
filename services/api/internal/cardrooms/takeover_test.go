package cardrooms

import (
	"encoding/json"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestOpenRoomsAndHostCPUTakeover(t *testing.T) {
	nowMu := sync.Mutex{}
	now := time.Date(2026, 12, 25, 18, 0, 0, 0, time.UTC)
	nowFn := func() time.Time {
		nowMu.Lock()
		defer nowMu.Unlock()
		return now
	}

	var finishedMu sync.Mutex
	var finishedEvents []MatchFinishedEvent

	mgr := NewManager(ManagerOptions{
		ReconnectGrace: 60 * time.Second,
		TakeoverGrace:  5 * time.Second,
		BotTurnDelay:   10 * time.Millisecond,
		Now:            nowFn,
		OnMatchFinished: func(ev MatchFinishedEvent) {
			finishedMu.Lock()
			finishedEvents = append(finishedEvents, ev)
			finishedMu.Unlock()
		},
	})
	defer mgr.Close()

	host := PlayerIdentity{UserID: "u-host", Nickname: "Alice"}
	p2 := PlayerIdentity{UserID: "u-p2", Nickname: "Bob"}

	// Room 1 (open lobby)
	r1, err := mgr.CreateRoom(host, CreateRoomOptions{
		GameID:    "crazyeights",
		SeatCount: 2,
		Options:   json.RawMessage(`{"targetScore":100}`),
	})
	if err != nil {
		t.Fatalf("CreateRoom r1: %v", err)
	}

	// Verify open rooms lists r1.
	open := mgr.ListOpenRooms()
	if len(open) != 1 || open[0].RoomCode != r1.Code || open[0].HostName != "Alice" {
		t.Fatalf("unexpected open rooms: %+v", open)
	}

	hostSub, err := mgr.JoinOrReconnect(r1.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	p2Sub, err := mgr.JoinOrReconnect(r1.Code, p2)
	if err != nil {
		t.Fatalf("p2 join: %v", err)
	}

	// Full lobby room must be excluded from ListOpenRooms.
	if open = mgr.ListOpenRooms(); len(open) != 0 {
		t.Fatalf("expected full room excluded from open list, got %+v", open)
	}

	// Start game.
	if err := mgr.HandleMessage(r1.Code, host.UserID, hostSub.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("start game: %v", err)
	}

	// Connected seat cannot be taken over.
	if _, err := mgr.TakeoverSeatWithCPU(r1.Code, host.UserID, p2Sub.SeatIndex); !errors.Is(err, ErrSeatConnected) {
		t.Fatalf("expected ErrSeatConnected, got %v", err)
	}

	// Disconnect p2.
	mgr.Disconnect(r1.Code, p2.UserID, p2Sub.ConnID)

	// Before grace elapses -> ErrGraceNotElapsed.
	if _, err := mgr.TakeoverSeatWithCPU(r1.Code, host.UserID, p2Sub.SeatIndex); !errors.Is(err, ErrGraceNotElapsed) {
		t.Fatalf("expected ErrGraceNotElapsed, got %v", err)
	}

	// Non-host rejected with ErrNotHost.
	nowMu.Lock()
	now = now.Add(6 * time.Second)
	nowMu.Unlock()
	if _, err := mgr.TakeoverSeatWithCPU(r1.Code, p2.UserID, p2Sub.SeatIndex); !errors.Is(err, ErrNotHost) {
		t.Fatalf("expected ErrNotHost, got %v", err)
	}

	// Host takeover succeeds and converts seat to CPU.
	snap, err := mgr.TakeoverSeatWithCPU(r1.Code, host.UserID, p2Sub.SeatIndex)
	if err != nil {
		t.Fatalf("TakeoverSeatWithCPU: %v", err)
	}
	if snap.Seats[p2Sub.SeatIndex].Kind != cards.SeatCPU || snap.Seats[p2Sub.SeatIndex].CharacterID == "" {
		t.Fatalf("expected CPU seat after takeover, got %+v", snap.Seats[p2Sub.SeatIndex])
	}
}
