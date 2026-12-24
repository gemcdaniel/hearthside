package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/ginrummy"
)

// GinRummyDriver adapts engine/ginrummy to the authoritative CardGameDriver contract.
type GinRummyDriver struct{}

// NewGinRummyDriver constructs a new GinRummyDriver.
func NewGinRummyDriver() *GinRummyDriver {
	return &GinRummyDriver{}
}

// Init creates a new 2-player (1v1) Gin Rummy match from seed, seats, and optional { targetScore }.
func (d *GinRummyDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts ginrummy.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed ginrummy options", ErrInvalidInput)
		}
	}
	state, err := ginrummy.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Gin Rummy Action for seatIndex.
func (d *GinRummyDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	gState, ok := state.(*ginrummy.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var act ginrummy.Action
	if err := json.Unmarshal(rawAction, &act); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed ginrummy action", ErrInvalidAction)
	}
	next, events, err := ginrummy.ApplyAction(gState, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Gin Rummy bot AI for a legal move.
func (d *GinRummyDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	gState, ok := state.(*ginrummy.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := ginrummy.ComputeBotAction(gState, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the hidden-hand-safe view strictly for seatIndex.
func (d *GinRummyDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	gState, ok := state.(*ginrummy.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(ginrummy.SnapshotForSeat(gState, seatIndex))
}

// IsFinished reports whether the Gin Rummy match has ended.
func (d *GinRummyDriver) IsFinished(state GameState) bool {
	gState, ok := state.(*ginrummy.GameState)
	return ok && gState.Phase == ginrummy.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *GinRummyDriver) Summary(state GameState) (json.RawMessage, error) {
	gState, ok := state.(*ginrummy.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(ginrummy.Summary(gState))
}
