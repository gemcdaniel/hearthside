package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/dice/farkle"
)

// FarkleDriver adapts engine/dice/farkle to CardGameDriver.
type FarkleDriver struct{}

// NewFarkleDriver constructs a new FarkleDriver.
func NewFarkleDriver() *FarkleDriver {
	return &FarkleDriver{}
}

// Init creates a new 2–4 player Farkle match.
func (d *FarkleDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	opts := farkle.DefaultOptions()
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed farkle options", ErrInvalidInput)
		}
	}
	st, err := farkle.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return st, nil
}

// ApplyAction validates and applies a server-authoritative Farkle action.
// Client-supplied dice faces are ignored.
func (d *FarkleDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	st, ok := state.(*farkle.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var payload *struct {
		Type     string `json:"type"`
		DieIndex *int   `json:"dieIndex,omitempty"`
		Indices  []int  `json:"indices,omitempty"`
	}
	if err := json.Unmarshal(rawAction, &payload); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed farkle action", ErrInvalidAction)
	}
	if payload == nil {
		return nil, nil, fmt.Errorf("%w: farkle action is required", ErrInvalidAction)
	}
	next, events, err := farkle.ApplyAction(st, seatIndex, farkle.Action{
		Type:     payload.Type,
		DieIndex: payload.DieIndex,
		Indices:  payload.Indices,
	})
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction returns the CPU player's next Farkle action.
func (d *FarkleDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	st, ok := state.(*farkle.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := farkle.ComputeBotAction(st, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the Farkle snapshot for seatIndex.
func (d *FarkleDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	st, ok := state.(*farkle.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(farkle.SnapshotForSeat(st, seatIndex))
}

// IsFinished reports whether the Farkle match has ended.
func (d *FarkleDriver) IsFinished(state GameState) bool {
	st, ok := state.(*farkle.GameState)
	return ok && st.Phase == farkle.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *FarkleDriver) Summary(state GameState) (json.RawMessage, error) {
	st, ok := state.(*farkle.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(farkle.Summary(st))
}
