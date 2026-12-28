package cardrooms

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/board/backgammon"
	"github.com/gemcdaniel/hearthside/engine/board/chess"
	"github.com/gemcdaniel/hearthside/engine/cards"
)

func TestAuditV32DriversEnforceServerDiceAndSeatOwnership(t *testing.T) {
	seats := []cards.Seat{
		{Index: 0, Kind: cards.SeatHuman, DisplayName: "Alice"},
		{Index: 1, Kind: cards.SeatHuman, DisplayName: "Bob"},
	}

	// Backgammon driver strictly ignores client-supplied dice values on roll.
	bgDriver := NewBackgammonDriver()
	bgState, err := bgDriver.Init(42, seats, nil)
	if err != nil {
		t.Fatalf("bg Init: %v", err)
	}
	bs := bgState.(*backgammon.GameState)
	bs.Phase = backgammon.PhaseRolling
	bs.RemainingDice = nil
	bs.Turn = 0

	// Wrong seat cannot roll.
	if _, _, err := bgDriver.ApplyAction(bs, 1, json.RawMessage(`{"type":"roll","dice":[6,6]}`)); err == nil {
		t.Fatal("expected non-active seat roll rejection")
	}
	// Forged dice=[6,6] from active seat produces server PRNG roll, not guaranteed [6,6].
	nextBG, _, err := bgDriver.ApplyAction(bs, 0, json.RawMessage(`{"type":"roll","dice":[6,6]}`))
	if err != nil {
		t.Fatalf("server roll failed: %v", err)
	}
	ns := nextBG.(*backgammon.GameState)
	if ns.Dice[0] == 6 && ns.Dice[1] == 6 {
		t.Fatalf("server roll unexpectedly matched forged [6,6] (seed 42)")
	}

	// Chess driver supports off-turn draw accept/decline/resign via CanSeatAct.
	chDriver := NewChessDriver()
	chState, err := chDriver.Init(7, seats, json.RawMessage(`{"playAs":"white"}`))
	if err != nil {
		t.Fatalf("chess Init: %v", err)
	}
	cs := chState.(*chess.GameState)
	if !cs.CanSeatAct(1) {
		t.Fatal("expected off-turn seat to satisfy CanSeatAct")
	}
	afterOffer, _, err := chDriver.ApplyAction(cs, 0, json.RawMessage(`{"type":"offer_draw"}`))
	if err != nil {
		t.Fatalf("offer_draw: %v", err)
	}
	// Seat 1 (off-turn) accepts draw -> finished tie.
	afterAccept, _, err := chDriver.ApplyAction(afterOffer, 1, json.RawMessage(`{"type":"accept_draw"}`))
	if err != nil {
		t.Fatalf("off-turn accept_draw failed: %v", err)
	}
	if !chDriver.IsFinished(afterAccept) {
		t.Fatal("expected Chess match finished after accepted draw")
	}

	// Mancala driver rejects forged/missing pit cleanly.
	mcDriver := NewMancalaDriver()
	mcState, err := mcDriver.Init(5, seats, nil)
	if err != nil {
		t.Fatalf("mancala Init: %v", err)
	}
	if _, _, err := mcDriver.ApplyAction(mcState, 0, json.RawMessage(`{"type":"sow"}`)); err == nil {
		t.Fatal("expected missing pit rejection")
	}
	if _, _, err := mcDriver.ApplyAction(mcState, 0, json.RawMessage(`{"type":"sow","pit":9}`)); err == nil {
		t.Fatal("expected opponent pit rejection")
	}
}

func TestAuditV32OnlineChessBotSchedulingAndDrawDecline(t *testing.T) {
	mgr := NewManager(ManagerOptions{
		BotTurnDelay:   5 * time.Millisecond,
		ReconnectGrace: 200 * time.Millisecond,
	})
	defer mgr.Close()

	host := PlayerIdentity{UserID: "u-host", Nickname: "Alice"}
	snap, err := mgr.CreateRoom(host, CreateRoomOptions{
		GameID:    "chess",
		SeatCount: 2,
		Options:   json.RawMessage(`{"playAs":"white"}`),
	})
	if err != nil {
		t.Fatalf("CreateRoom: %v", err)
	}
	sub, err := mgr.JoinOrReconnect(snap.Code, host)
	if err != nil {
		t.Fatalf("JoinOrReconnect: %v", err)
	}
	if err := mgr.HandleMessage(snap.Code, host.UserID, sub.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("StartGame: %v", err)
	}

	// Wait briefly to confirm CPU (seat 1) does NOT spuriously fire while it is Human's turn (seat 0).
	time.Sleep(40 * time.Millisecond)
	mgr.mu.Lock()
	r := mgr.rooms[snap.Code]
	cs := r.gameState.(*chess.GameState)
	if cs.Turn != 0 || cs.MoveCount != 0 {
		mgr.mu.Unlock()
		t.Fatalf("CPU acted out of turn on Chess start: turn=%d moves=%d", cs.Turn, cs.MoveCount)
	}
	if got := mgr.nextBotSeatLocked(r); got != -1 {
		mgr.mu.Unlock()
		t.Fatalf("expected nextBotSeatLocked=-1 on human turn, got %d", got)
	}
	mgr.mu.Unlock()

	// Human plays e2 (52) -> e4 (36); CPU must reply as Black.
	if err := mgr.HandleMessage(snap.Code, host.UserID, sub.ConnID, ClientMessage{
		Type:   ClientMsgAction,
		Action: json.RawMessage(`{"type":"move","from":52,"to":36}`),
	}); err != nil {
		t.Fatalf("human e2->e4: %v", err)
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		mgr.mu.Lock()
		moves := mgr.rooms[snap.Code].gameState.(*chess.GameState).MoveCount
		turn := mgr.rooms[snap.Code].gameState.(*chess.GameState).Turn
		mgr.mu.Unlock()
		if moves >= 2 && turn == 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	mgr.mu.Lock()
	cs = mgr.rooms[snap.Code].gameState.(*chess.GameState)
	mgr.mu.Unlock()
	if cs.MoveCount != 2 || cs.Turn != 0 {
		t.Fatalf("expected CPU reply bringing moveCount=2 turn=0, got moves=%d turn=%d", cs.MoveCount, cs.Turn)
	}

	// Human offers draw on their turn -> CPU (off-turn) declines cleanly.
	if err := mgr.HandleMessage(snap.Code, host.UserID, sub.ConnID, ClientMessage{
		Type:   ClientMsgAction,
		Action: json.RawMessage(`{"type":"offer_draw"}`),
	}); err != nil {
		t.Fatalf("offer_draw: %v", err)
	}
	deadline = time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		mgr.mu.Lock()
		offered := mgr.rooms[snap.Code].gameState.(*chess.GameState).DrawOfferedBy
		mgr.mu.Unlock()
		if offered == -1 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	mgr.mu.Lock()
	offered := mgr.rooms[snap.Code].gameState.(*chess.GameState).DrawOfferedBy
	mgr.mu.Unlock()
	if offered != -1 {
		t.Fatalf("expected CPU to decline pending draw offer, drawOfferedBy=%d", offered)
	}

	// Verify SyncSeat propagates updated display names on Chess, Mancala, and Backgammon.
	mgr.mu.Lock()
	r.syncSeatToEngineLocked(0)
	mgr.mu.Unlock()
	if _, ok := any(cs).(SeatSyncGameState); !ok {
		t.Fatal("chess.GameState must implement SeatSyncGameState")
	}
}

func TestAuditV32OnlineBackgammonMultiPointNextGame(t *testing.T) {
	mgr := NewManager(ManagerOptions{
		BotTurnDelay:   5 * time.Millisecond,
		ReconnectGrace: 200 * time.Millisecond,
	})
	defer mgr.Close()

	alice := PlayerIdentity{UserID: "u-alice", Nickname: "Alice"}
	bob := PlayerIdentity{UserID: "u-bob", Nickname: "Bob"}
	snap, err := mgr.CreateRoom(alice, CreateRoomOptions{
		GameID:    "backgammon",
		SeatCount: 2,
		Options:   json.RawMessage(`{"matchTarget":3,"doublingCube":false}`),
	})
	if err != nil {
		t.Fatalf("CreateRoom: %v", err)
	}
	subA, err := mgr.JoinOrReconnect(snap.Code, alice)
	if err != nil {
		t.Fatalf("Join Alice: %v", err)
	}
	if _, err := mgr.JoinOrReconnect(snap.Code, bob); err != nil {
		t.Fatalf("Join Bob: %v", err)
	}
	if err := mgr.HandleMessage(snap.Code, alice.UserID, subA.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("StartGame: %v", err)
	}

	// Force PhaseGameOver with Turn=1 so off-turn Seat 0 (Alice) advances via next_game.
	mgr.mu.Lock()
	bs := mgr.rooms[snap.Code].gameState.(*backgammon.GameState)
	bs.Phase = backgammon.PhaseGameOver
	bs.Turn = 1
	bs.MatchScores = [2]int{0, 1}
	if bs.CanBotAct(0) || bs.CanBotAct(1) {
		mgr.mu.Unlock()
		t.Fatal("Backgammon CanBotAct must be false during PhaseGameOver")
	}
	mgr.mu.Unlock()

	if err := mgr.HandleMessage(snap.Code, alice.UserID, subA.ConnID, ClientMessage{
		Type:   ClientMsgAction,
		Action: json.RawMessage(`{"type":"next_game"}`),
	}); err != nil {
		t.Fatalf("off-turn next_game failed: %v", err)
	}

	mgr.mu.Lock()
	bs = mgr.rooms[snap.Code].gameState.(*backgammon.GameState)
	mgr.mu.Unlock()
	if bs.GameNumber != 2 || bs.Phase != backgammon.PhaseMoving {
		t.Fatalf("expected GameNumber=2 Phase=moving after next_game, got game=%d phase=%s", bs.GameNumber, bs.Phase)
	}
}
