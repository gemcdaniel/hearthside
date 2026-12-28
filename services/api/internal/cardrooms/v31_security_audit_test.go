package cardrooms

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/cards/cribbage"
	"github.com/gemcdaniel/hearthside/engine/cards/rummy500"
)

func newAuditManager(t *testing.T) *Manager {
	t.Helper()
	mgr := NewManager(ManagerOptions{
		ReconnectGrace: 60 * time.Second,
		TakeoverGrace:  -1,
		BotTurnDelay:   500 * time.Millisecond,
	})
	t.Cleanup(mgr.Close)
	return mgr
}

func intPtr(v int) *int { return &v }

func TestV31CribbageSecrecyMugginsAndTurnEnforcement(t *testing.T) {
	mgr := newAuditManager(t)
	host := PlayerIdentity{UserID: "c-host", Nickname: "Alice"}
	p2 := PlayerIdentity{UserID: "c-p2", Nickname: "Bob"}

	created, err := mgr.CreateRoom(host, CreateRoomOptions{
		GameID:    "cribbage",
		SeatCount: 2,
		Options:   json.RawMessage(`{"targetScore":121,"muggins":true}`),
	})
	if err != nil {
		t.Fatalf("CreateRoom cribbage: %v", err)
	}
	sub0, err := mgr.JoinOrReconnect(created.Code, host)
	if err != nil {
		t.Fatalf("host join: %v", err)
	}
	sub1, err := mgr.JoinOrReconnect(created.Code, p2)
	if err != nil {
		t.Fatalf("p2 join: %v", err)
	}

	// Non-host cannot start game or configure CPU.
	if err := mgr.HandleMessage(created.Code, p2.UserID, sub1.ConnID, ClientMessage{Type: ClientMsgStartGame}); err == nil {
		t.Fatal("non-host must not start room")
	}
	if err := mgr.HandleMessage(created.Code, p2.UserID, sub1.ConnID, ClientMessage{Type: ClientMsgConfigureCPU, SeatIndex: intPtr(1)}); err == nil {
		t.Fatal("non-host must not configure CPU")
	}
	if err := mgr.HandleMessage(created.Code, host.UserID, sub0.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("host start: %v", err)
	}

	// Verify Cribbage secrecy during crib_discard & duplicate-card rejection.
	mgr.mu.Lock()
	r := mgr.rooms[created.Code]
	cs := r.gameState.(*cribbage.GameState)
	oppCard0 := cs.Hands[1][0]
	ownCard0 := cs.Hands[0][0]
	snap0Raw, err := mgr.driverSnapshotLocked(r, 0)
	mgr.mu.Unlock()
	if err != nil {
		t.Fatalf("snapshot 0: %v", err)
	}
	var snap0 cribbage.SeatSnapshot
	if err := json.Unmarshal(snap0Raw, &snap0); err != nil {
		t.Fatalf("unmarshal snap0: %v", err)
	}
	if cards.HasCard(snap0.MyHand, oppCard0) {
		t.Fatalf("seat 0 leaked opponent card %s", oppCard0)
	}
	if len(snap0.CribCards) != 0 {
		t.Fatalf("crib leaked during discard: %v", snap0.CribCards)
	}

	dupRaw, _ := json.Marshal(map[string]any{"type": "discard_crib", "cards": []string{ownCard0.String(), ownCard0.String()}})
	if err := mgr.HandleMessage(created.Code, host.UserID, sub0.ConnID, ClientMessage{
		Type:      ClientMsgAction,
		SeatIndex: intPtr(1), // forged seatIndex must be ignored
		Action:    dupRaw,
	}); err == nil {
		t.Fatal("expected duplicate crib discard rejection")
	}

	// Valid discards by both players -> verify crib still hidden in cut_starter and pegging.
	mgr.mu.Lock()
	d0 := []string{cs.Hands[0][0].String(), cs.Hands[0][1].String()}
	d1 := []string{cs.Hands[1][0].String(), cs.Hands[1][1].String()}
	mgr.mu.Unlock()
	d0Raw, _ := json.Marshal(map[string]any{"type": "discard_crib", "cards": d0})
	d1Raw, _ := json.Marshal(map[string]any{"type": "discard_crib", "cards": d1})
	if err := mgr.HandleMessage(created.Code, host.UserID, sub0.ConnID, ClientMessage{Type: ClientMsgAction, Action: d0Raw}); err != nil {
		t.Fatalf("d0 discard: %v", err)
	}
	if err := mgr.HandleMessage(created.Code, p2.UserID, sub1.ConnID, ClientMessage{Type: ClientMsgAction, Action: d1Raw}); err != nil {
		t.Fatalf("d1 discard: %v", err)
	}

	mgr.mu.Lock()
	cs = r.gameState.(*cribbage.GameState)
	if cs.Phase != cribbage.PhaseCutStarter {
		mgr.mu.Unlock()
		t.Fatalf("expected cut_starter, got %s", cs.Phase)
	}
	cutSnapRaw, _ := mgr.driverSnapshotLocked(r, 0)
	mgr.mu.Unlock()
	var cutSnap cribbage.SeatSnapshot
	_ = json.Unmarshal(cutSnapRaw, &cutSnap)
	if len(cutSnap.CribCards) != 0 {
		t.Fatalf("crib leaked during cut_starter: %v", cutSnap.CribCards)
	}

	// Jump into show_non_dealer in Muggins mode -> score must be redacted & ack_show rejected.
	mgr.mu.Lock()
	cs = r.gameState.(*cribbage.GameState)
	starter, _ := cards.ParseCard("5H")
	cs.Starter = &starter
	cs.ShowOrder = []int{1, 0}
	cs.ShowCursor = 0
	cs.Phase = cribbage.PhaseShowNonDeal
	cs.Turn = 1
	cs.CurrentShow = &cribbage.ShowReveal{
		OwnerSeat: 1,
		OwnerLane: 1,
		Hand:      cs.Hands[1],
		Starter:   starter,
		Score:     cribbage.ScoreHand(cs.Hands[1], starter, false),
		Label:     "Bob's Hand",
	}
	showSnapRaw, _ := mgr.driverSnapshotLocked(r, 1)
	mgr.mu.Unlock()

	var showSnap cribbage.SeatSnapshot
	_ = json.Unmarshal(showSnapRaw, &showSnap)
	if showSnap.CurrentShow != nil && (showSnap.CurrentShow.Score.Total != 0 || len(showSnap.CurrentShow.Score.Breakdown) != 0) {
		t.Fatalf("muggins snapshot leaked score pre-claim: %+v", showSnap.CurrentShow.Score)
	}
	if err := mgr.HandleMessage(created.Code, p2.UserID, sub1.ConnID, ClientMessage{
		Type:   ClientMsgAction,
		Action: json.RawMessage(`{"type":"ack_show"}`),
	}); err == nil {
		t.Fatal("human seat must not bypass muggins with ack_show")
	}
	if err := mgr.HandleMessage(created.Code, host.UserID, sub0.ConnID, ClientMessage{
		Type:   ClientMsgAction,
		Action: json.RawMessage(`{"type":"ack_show"}`),
	}); err == nil {
		t.Fatal("out-of-turn seat must not act during show")
	}
}

func TestV31Rummy500SecrecyAndBoundsFuzz(t *testing.T) {
	mgr := newAuditManager(t)
	host := PlayerIdentity{UserID: "r-host", Nickname: "Alice"}
	p2 := PlayerIdentity{UserID: "r-p2", Nickname: "Bob"}

	created, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: "rummy500", SeatCount: 2})
	if err != nil {
		t.Fatalf("CreateRoom rummy500: %v", err)
	}
	sub0, _ := mgr.JoinOrReconnect(created.Code, host)
	sub1, _ := mgr.JoinOrReconnect(created.Code, p2)
	if err := mgr.HandleMessage(created.Code, host.UserID, sub0.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
		t.Fatalf("start rummy500: %v", err)
	}

	mgr.mu.Lock()
	r := mgr.rooms[created.Code]
	rs := r.gameState.(*rummy500.GameState)
	snapRaw, err := mgr.driverSnapshotLocked(r, 0)
	turn := rs.Turn
	mgr.mu.Unlock()
	if err != nil {
		t.Fatalf("snapshot: %v", err)
	}
	if jsonContainsKey(snapRaw, "stock") {
		t.Fatalf("rummy500 snapshot leaked stock field: %s", snapRaw)
	}
	var snap rummy500.SeatSnapshot
	_ = json.Unmarshal(snapRaw, &snap)
	if snap.StockCount == 0 {
		t.Fatal("expected positive stockCount")
	}

	activeUser, activeConn := host.UserID, sub0.ConnID
	idleUser, idleConn := p2.UserID, sub1.ConnID
	if turn == 1 {
		activeUser, activeConn = p2.UserID, sub1.ConnID
		idleUser, idleConn = host.UserID, sub0.ConnID
	}

	// Out-of-turn action rejected even with forged seatIndex.
	if err := mgr.HandleMessage(created.Code, idleUser, idleConn, ClientMessage{
		Type:      ClientMsgAction,
		SeatIndex: intPtr(turn),
		Action:    json.RawMessage(`{"type":"draw_stock"}`),
	}); err == nil {
		t.Fatal("out-of-turn draw_stock must be rejected")
	}
	// Invalid discardIndex rejected.
	for _, bad := range []string{
		`{"type":"draw_discard","discardIndex":-1}`,
		`{"type":"draw_discard","discardIndex":99}`,
		`null`,
		`{}`,
	} {
		if err := mgr.HandleMessage(created.Code, activeUser, activeConn, ClientMessage{
			Type:   ClientMsgAction,
			Action: json.RawMessage(bad),
		}); err == nil {
			t.Fatalf("expected rejection for bad rummy500 action %s", bad)
		}
	}
}

func TestV31BoardDriversRejectNullMissingAndForgedActions(t *testing.T) {
	mgr := newAuditManager(t)
	host := PlayerIdentity{UserID: "b-host", Nickname: "Alice"}
	p2 := PlayerIdentity{UserID: "b-p2", Nickname: "Bob"}

	cases := []struct {
		gameID string
		bads   []string
	}{
		{"connectfour", []string{`null`, `{}`, `{"type":"drop"}`, `{"type":"drop","col":-1}`, `{"type":"drop","col":99}`}},
		{"reversi", []string{`null`, `{}`, `{"type":"place"}`, `{"type":"place","row":0}`, `{"type":"place","row":-1,"col":0}`, `{"type":"place","row":0,"col":0}`}},
		{"checkers", []string{`null`, `{}`, `{"type":"move","path":[]}`, `{"type":"move","path":[{"row":-1,"col":0},{"row":0,"col":1}]}`}},
	}

	for _, tc := range cases {
		created, err := mgr.CreateRoom(host, CreateRoomOptions{GameID: tc.gameID, SeatCount: 2})
		if err != nil {
			t.Fatalf("CreateRoom %s: %v", tc.gameID, err)
		}
		sub0, _ := mgr.JoinOrReconnect(created.Code, host)
		sub1, _ := mgr.JoinOrReconnect(created.Code, p2)
		if err := mgr.HandleMessage(created.Code, host.UserID, sub0.ConnID, ClientMessage{Type: ClientMsgStartGame}); err != nil {
			t.Fatalf("start %s: %v", tc.gameID, err)
		}

		// Non-host cannot rematch.
		if err := mgr.HandleMessage(created.Code, p2.UserID, sub1.ConnID, ClientMessage{Type: ClientMsgRematch}); err == nil {
			t.Fatalf("%s: non-host must not rematch", tc.gameID)
		}

		mgr.mu.Lock()
		activeSeat := mgr.rooms[created.Code].gameState.ActiveSeat()
		mgr.mu.Unlock()
		activeUser, activeConn := host.UserID, sub0.ConnID
		idleUser, idleConn := p2.UserID, sub1.ConnID
		if activeSeat == 1 {
			activeUser, activeConn = p2.UserID, sub1.ConnID
			idleUser, idleConn = host.UserID, sub0.ConnID
		}

		if err := mgr.HandleMessage(created.Code, idleUser, idleConn, ClientMessage{
			Type:   ClientMsgAction,
			Action: json.RawMessage(tc.bads[len(tc.bads)-1]),
		}); err == nil {
			t.Fatalf("%s: expected out-of-turn rejection", tc.gameID)
		}
		for _, bad := range tc.bads {
			if err := mgr.HandleMessage(created.Code, activeUser, activeConn, ClientMessage{
				Type:   ClientMsgAction,
				Action: json.RawMessage(bad),
			}); err == nil {
				t.Fatalf("%s: expected rejection for %s", tc.gameID, bad)
			}
		}
	}
}

func jsonContainsKey(raw json.RawMessage, key string) bool {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(raw, &m); err != nil {
		return false
	}
	_, ok := m[key]
	return ok
}

func (m *Manager) driverSnapshotLocked(r *room, seat int) (json.RawMessage, error) {
	return r.driver.SnapshotForSeat(r.gameState, seat)
}
