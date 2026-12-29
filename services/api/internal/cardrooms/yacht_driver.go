package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/dice/yacht"
)

// YachtDriver adapts engine/dice/yacht to CardGameDriver.
type YachtDriver struct{}

// NewYachtDriver constructs a new YachtDriver.
func NewYachtDriver() *YachtDriver {
	return &YachtDriver{}
}

// Init creates a new 2–4 player Yacht Dice match.
func (d *YachtDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	opts := yacht.DefaultOptions()
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed yacht options", ErrInvalidInput)
		}
	}
	st, err := yacht.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return st, nil
}

// ApplyAction validates and applies a server-authoritative Yacht Dice action.
// Client-supplied dice fields are ignored.
func (d *YachtDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	st, ok := state.(*yacht.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var payload *struct {
		Type     string         `json:"type"`
		DieIndex *int           `json:"dieIndex,omitempty"`
		Category yacht.Category `json:"category,omitempty"`
	}
	if err := json.Unmarshal(rawAction, &payload); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed yacht action", ErrInvalidAction)
	}
	if payload == nil {
		return nil, nil, fmt.Errorf("%w: yacht action is required", ErrInvalidAction)
	}
	next, events, err := yacht.ApplyAction(st, seatIndex, yacht.Action{
		Type:     payload.Type,
		DieIndex: payload.DieIndex,
		Category: payload.Category,
	})
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction returns the CPU player's next Yacht Dice action.
func (d *YachtDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	st, ok := state.(*yacht.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := yacht.ComputeBotAction(st, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the Yacht Dice snapshot for seatIndex.
func (d *YachtDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	st, ok := state.(*yacht.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(yacht.SnapshotForSeat(st, seatIndex))
}

// IsFinished reports whether the Yacht Dice match has ended.
func (d *YachtDriver) IsFinished(state GameState) bool {
	st, ok := state.(*yacht.GameState)
	return ok && st.Phase == yacht.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *YachtDriver) Summary(state GameState) (json.RawMessage, error) {
	st, ok := state.(*yacht.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(yacht.Summary(st))
}
