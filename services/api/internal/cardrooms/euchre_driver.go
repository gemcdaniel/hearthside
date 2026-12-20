package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/euchre"
)

// EuchreDriver adapts engine/euchre to the authoritative CardGameDriver contract.
type EuchreDriver struct{}

// NewEuchreDriver constructs a new EuchreDriver.
func NewEuchreDriver() *EuchreDriver {
	return &EuchreDriver{}
}

// Init creates a new 4-player 2v2 Euchre match from seed, seats, and optional { targetScore, stickTheDealer }.
func (d *EuchreDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts euchre.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed euchre options", ErrInvalidInput)
		}
	}
	state, err := euchre.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Euchre Action for seatIndex.
func (d *EuchreDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	eState, ok := state.(*euchre.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var act euchre.Action
	if err := json.Unmarshal(rawAction, &act); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed euchre action", ErrInvalidAction)
	}
	next, events, err := euchre.ApplyAction(eState, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Euchre bot AI for a legal bid, discard, or play move.
func (d *EuchreDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	eState, ok := state.(*euchre.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := euchre.ComputeBotAction(eState, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the hidden-hand-safe view strictly for seatIndex.
func (d *EuchreDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	eState, ok := state.(*euchre.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(euchre.SnapshotForSeat(eState, seatIndex))
}

// IsFinished reports whether the Euchre match has ended.
func (d *EuchreDriver) IsFinished(state GameState) bool {
	eState, ok := state.(*euchre.GameState)
	return ok && eState.Phase == euchre.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *EuchreDriver) Summary(state GameState) (json.RawMessage, error) {
	eState, ok := state.(*euchre.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(euchre.Summary(eState))
}
