package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/cards/rummy500"
)

// Rummy500Driver adapts engine/cards/rummy500 to CardGameDriver.
type Rummy500Driver struct{}

// NewRummy500Driver constructs a new Rummy500Driver.
func NewRummy500Driver() *Rummy500Driver {
	return &Rummy500Driver{}
}

// Init creates a new 2–4 player Rummy 500 match.
func (d *Rummy500Driver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts rummy500.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed rummy500 options", ErrInvalidInput)
		}
	}
	state, err := rummy500.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Rummy 500 action for seatIndex.
func (d *Rummy500Driver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	rState, ok := state.(*rummy500.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var act rummy500.Action
	if err := json.Unmarshal(rawAction, &act); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed rummy500 action", ErrInvalidAction)
	}
	next, events, err := rummy500.ApplyAction(rState, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Rummy 500 bot AI for a legal move.
func (d *Rummy500Driver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	rState, ok := state.(*rummy500.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := rummy500.ComputeBotAction(rState, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the hidden-hand-safe Rummy 500 view for seatIndex.
func (d *Rummy500Driver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	rState, ok := state.(*rummy500.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(rummy500.SnapshotForSeat(rState, seatIndex))
}

// IsFinished reports whether the Rummy 500 match has ended.
func (d *Rummy500Driver) IsFinished(state GameState) bool {
	rState, ok := state.(*rummy500.GameState)
	return ok && rState.Phase == rummy500.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *Rummy500Driver) Summary(state GameState) (json.RawMessage, error) {
	rState, ok := state.(*rummy500.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(rummy500.Summary(rState))
}
