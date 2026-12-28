package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/board/connectfour"
	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ConnectFourDriver adapts engine/board/connectfour to CardGameDriver.
type ConnectFourDriver struct{}

// NewConnectFourDriver constructs a new ConnectFourDriver.
func NewConnectFourDriver() *ConnectFourDriver {
	return &ConnectFourDriver{}
}

// Init creates a new 2-player Connect Four match.
func (d *ConnectFourDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts connectfour.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed connectfour options", ErrInvalidInput)
		}
	}
	state, err := connectfour.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Connect Four drop move.
func (d *ConnectFourDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	st, ok := state.(*connectfour.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var payload *struct {
		Type connectfour.ActionType `json:"type"`
		Col  *int                   `json:"col"`
	}
	if err := json.Unmarshal(rawAction, &payload); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed connectfour action", ErrInvalidAction)
	}
	if payload == nil || payload.Col == nil {
		return nil, nil, fmt.Errorf("%w: connectfour action.col is required", ErrInvalidAction)
	}
	act := connectfour.Action{Type: payload.Type, Col: *payload.Col}
	next, events, err := connectfour.ApplyAction(st, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Connect Four bot AI for a legal move.
func (d *ConnectFourDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	st, ok := state.(*connectfour.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := connectfour.ComputeBotAction(st, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the Connect Four board snapshot for seatIndex.
func (d *ConnectFourDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	st, ok := state.(*connectfour.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(connectfour.SnapshotForSeat(st, seatIndex))
}

// IsFinished reports whether the Connect Four match has ended.
func (d *ConnectFourDriver) IsFinished(state GameState) bool {
	st, ok := state.(*connectfour.GameState)
	return ok && st.Phase == connectfour.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *ConnectFourDriver) Summary(state GameState) (json.RawMessage, error) {
	st, ok := state.(*connectfour.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(connectfour.Summary(st))
}
