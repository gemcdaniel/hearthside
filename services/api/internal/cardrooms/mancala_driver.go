package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/board/mancala"
	"github.com/gemcdaniel/hearthside/engine/cards"
)

// MancalaDriver adapts engine/board/mancala to CardGameDriver.
type MancalaDriver struct{}

// NewMancalaDriver constructs a new MancalaDriver.
func NewMancalaDriver() *MancalaDriver {
	return &MancalaDriver{}
}

// Init creates a new 2-player Mancala match.
func (d *MancalaDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts mancala.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed mancala options", ErrInvalidInput)
		}
	}
	state, err := mancala.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Mancala sowing move.
func (d *MancalaDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	st, ok := state.(*mancala.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var payload *struct {
		Type string `json:"type"`
		Pit  *int   `json:"pit"`
	}
	if err := json.Unmarshal(rawAction, &payload); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed mancala action", ErrInvalidAction)
	}
	if payload == nil || payload.Pit == nil {
		return nil, nil, fmt.Errorf("%w: mancala action.pit is required", ErrInvalidAction)
	}
	act := mancala.Action{Type: payload.Type, Pit: *payload.Pit}
	next, events, err := mancala.ApplyAction(st, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Mancala bot AI for a legal move.
func (d *MancalaDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	st, ok := state.(*mancala.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := mancala.ComputeBotAction(st, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the Mancala board snapshot for seatIndex.
func (d *MancalaDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	st, ok := state.(*mancala.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(mancala.SnapshotForSeat(st, seatIndex))
}

// IsFinished reports whether the Mancala match has ended.
func (d *MancalaDriver) IsFinished(state GameState) bool {
	st, ok := state.(*mancala.GameState)
	return ok && st.Phase == mancala.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *MancalaDriver) Summary(state GameState) (json.RawMessage, error) {
	st, ok := state.(*mancala.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(mancala.Summary(st))
}
