package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/crazyeights"
)

// CrazyEightsDriver adapts engine/crazyeights to the authoritative CardGameDriver contract.
type CrazyEightsDriver struct{}

// NewCrazyEightsDriver constructs a new CrazyEightsDriver.
func NewCrazyEightsDriver() *CrazyEightsDriver {
	return &CrazyEightsDriver{}
}

// Init creates a new Crazy Eights round from seed, seats, and optional GameOptions JSON.
func (d *CrazyEightsDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts crazyeights.GameOptions
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: invalid crazyeights options: %w", ErrInvalidInput, err)
		}
	}
	state, err := crazyeights.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Crazy Eights move for seatIndex.
func (d *CrazyEightsDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	ceState, ok := state.(*crazyeights.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var act crazyeights.Action
	if err := json.Unmarshal(rawAction, &act); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed crazyeights action", ErrInvalidAction)
	}
	next, events, err := crazyeights.ApplyAction(ceState, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Crazy Eights bot AI for a legal move.
func (d *CrazyEightsDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	ceState, ok := state.(*crazyeights.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := crazyeights.ComputeBotAction(ceState, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the hidden-hand-safe view strictly for seatIndex.
func (d *CrazyEightsDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	ceState, ok := state.(*crazyeights.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(crazyeights.SnapshotForSeat(ceState, seatIndex))
}

// IsFinished reports whether the Crazy Eights round has ended.
func (d *CrazyEightsDriver) IsFinished(state GameState) bool {
	ceState, ok := state.(*crazyeights.GameState)
	return ok && ceState.Status == crazyeights.StatusFinished
}

// Summary returns the public round summary JSON.
func (d *CrazyEightsDriver) Summary(state GameState) (json.RawMessage, error) {
	ceState, ok := state.(*crazyeights.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(crazyeights.Summary(ceState))
}
