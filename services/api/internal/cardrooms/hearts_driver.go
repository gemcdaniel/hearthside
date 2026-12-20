package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/hearts"
)

// HeartsDriver adapts engine/hearts to the authoritative CardGameDriver contract.
type HeartsDriver struct{}

// NewHeartsDriver constructs a new HeartsDriver.
func NewHeartsDriver() *HeartsDriver {
	return &HeartsDriver{}
}

// Init creates a new 4-player Hearts match from seed, seats, and optional { targetScore }.
func (d *HeartsDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts hearts.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed hearts options", ErrInvalidInput)
		}
	}
	state, err := hearts.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Hearts Action for seatIndex.
func (d *HeartsDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	hState, ok := state.(*hearts.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var act hearts.Action
	if err := json.Unmarshal(rawAction, &act); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed hearts action", ErrInvalidAction)
	}
	next, events, err := hearts.ApplyAction(hState, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Hearts bot AI for a legal pass or play move.
func (d *HeartsDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	hState, ok := state.(*hearts.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := hearts.ComputeBotAction(hState, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the hidden-hand-safe view strictly for seatIndex.
func (d *HeartsDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	hState, ok := state.(*hearts.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(hearts.SnapshotForSeat(hState, seatIndex))
}

// IsFinished reports whether the Hearts match has ended.
func (d *HeartsDriver) IsFinished(state GameState) bool {
	hState, ok := state.(*hearts.GameState)
	return ok && hState.Phase == hearts.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *HeartsDriver) Summary(state GameState) (json.RawMessage, error) {
	hState, ok := state.(*hearts.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(hearts.Summary(hState))
}
