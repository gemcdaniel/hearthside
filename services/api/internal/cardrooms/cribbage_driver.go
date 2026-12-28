package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/cards/cribbage"
)

// CribbageDriver adapts engine/cards/cribbage to CardGameDriver.
type CribbageDriver struct{}

// NewCribbageDriver constructs a new CribbageDriver.
func NewCribbageDriver() *CribbageDriver {
	return &CribbageDriver{}
}

// Init creates a new 2–4 player Cribbage match.
func (d *CribbageDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts cribbage.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed cribbage options", ErrInvalidInput)
		}
	}
	state, err := cribbage.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Cribbage action for seatIndex.
func (d *CribbageDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	cState, ok := state.(*cribbage.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var act cribbage.Action
	if err := json.Unmarshal(rawAction, &act); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed cribbage action", ErrInvalidAction)
	}
	next, events, err := cribbage.ApplyAction(cState, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Cribbage bot AI for a legal move.
func (d *CribbageDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	cState, ok := state.(*cribbage.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := cribbage.ComputeBotAction(cState, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the hidden-hand-safe Cribbage view for seatIndex.
func (d *CribbageDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	cState, ok := state.(*cribbage.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(cribbage.SnapshotForSeat(cState, seatIndex))
}

// IsFinished reports whether the Cribbage match has ended.
func (d *CribbageDriver) IsFinished(state GameState) bool {
	cState, ok := state.(*cribbage.GameState)
	return ok && cState.Phase == cribbage.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *CribbageDriver) Summary(state GameState) (json.RawMessage, error) {
	cState, ok := state.(*cribbage.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(cribbage.Summary(cState))
}
