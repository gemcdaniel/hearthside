package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/gofish"
)

// GoFishDriver adapts engine/gofish to the authoritative CardGameDriver contract.
type GoFishDriver struct{}

// NewGoFishDriver constructs a new GoFishDriver.
func NewGoFishDriver() *GoFishDriver {
	return &GoFishDriver{}
}

// Init creates a new Go Fish game from seed, seats, and optional Go Fish house-rule options.
func (d *GoFishDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts gofish.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: invalid gofish options: %w", ErrInvalidInput, err)
		}
	}
	state, err := gofish.NewGameWithOptions(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Go Fish AskAction for seatIndex.
func (d *GoFishDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	gfState, ok := state.(*gofish.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var act gofish.AskAction
	if err := json.Unmarshal(rawAction, &act); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed gofish action", ErrInvalidAction)
	}
	next, events, err := gofish.ApplyAction(gfState, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Go Fish bot AI for a legal move.
func (d *GoFishDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	gfState, ok := state.(*gofish.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := gofish.ComputeBotAction(gfState, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the hidden-hand-safe view strictly for seatIndex.
func (d *GoFishDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	gfState, ok := state.(*gofish.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(gofish.SnapshotForSeat(gfState, seatIndex))
}

// IsFinished reports whether the Go Fish game has ended.
func (d *GoFishDriver) IsFinished(state GameState) bool {
	gfState, ok := state.(*gofish.GameState)
	return ok && gfState.Status == gofish.StatusFinished
}

// Summary returns the public round summary JSON.
func (d *GoFishDriver) Summary(state GameState) (json.RawMessage, error) {
	gfState, ok := state.(*gofish.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(gofish.Summary(gfState))
}
