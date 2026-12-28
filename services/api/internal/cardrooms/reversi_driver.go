package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/board/reversi"
	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ReversiDriver adapts engine/board/reversi to CardGameDriver.
type ReversiDriver struct{}

// NewReversiDriver constructs a new ReversiDriver.
func NewReversiDriver() *ReversiDriver {
	return &ReversiDriver{}
}

// Init creates a new 2-player Reversi match.
func (d *ReversiDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts reversi.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed reversi options", ErrInvalidInput)
		}
	}
	state, err := reversi.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Reversi disc placement.
func (d *ReversiDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	st, ok := state.(*reversi.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var payload *struct {
		Type string `json:"type"`
		Row  *int   `json:"row"`
		Col  *int   `json:"col"`
	}
	if err := json.Unmarshal(rawAction, &payload); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed reversi action", ErrInvalidAction)
	}
	if payload == nil || payload.Row == nil || payload.Col == nil {
		return nil, nil, fmt.Errorf("%w: reversi action.row and action.col are required", ErrInvalidAction)
	}
	act := reversi.Action{Type: payload.Type, Row: *payload.Row, Col: *payload.Col}
	next, events, err := reversi.ApplyAction(st, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Reversi bot AI for a legal move.
func (d *ReversiDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	st, ok := state.(*reversi.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := reversi.ComputeBotAction(st, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the Reversi board snapshot for seatIndex.
func (d *ReversiDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	st, ok := state.(*reversi.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(reversi.SnapshotForSeat(st, seatIndex))
}

// IsFinished reports whether the Reversi match has ended.
func (d *ReversiDriver) IsFinished(state GameState) bool {
	st, ok := state.(*reversi.GameState)
	return ok && st.Phase == reversi.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *ReversiDriver) Summary(state GameState) (json.RawMessage, error) {
	st, ok := state.(*reversi.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(reversi.Summary(st))
}
