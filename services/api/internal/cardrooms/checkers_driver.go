package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/board/checkers"
	"github.com/gemcdaniel/hearthside/engine/cards"
)

// CheckersDriver adapts engine/board/checkers to CardGameDriver.
type CheckersDriver struct{}

// NewCheckersDriver constructs a new CheckersDriver.
func NewCheckersDriver() *CheckersDriver {
	return &CheckersDriver{}
}

// Init creates a new 2-player Checkers match.
func (d *CheckersDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts checkers.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed checkers options", ErrInvalidInput)
		}
	}
	state, err := checkers.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Checkers move path.
func (d *CheckersDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	st, ok := state.(*checkers.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var act checkers.Action
	if err := json.Unmarshal(rawAction, &act); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed checkers action", ErrInvalidAction)
	}
	next, events, err := checkers.ApplyAction(st, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Checkers bot AI for a legal move.
func (d *CheckersDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	st, ok := state.(*checkers.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := checkers.ComputeBotAction(st, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the Checkers board snapshot for seatIndex.
func (d *CheckersDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	st, ok := state.(*checkers.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(checkers.SnapshotForSeat(st, seatIndex))
}

// IsFinished reports whether the Checkers match has ended.
func (d *CheckersDriver) IsFinished(state GameState) bool {
	st, ok := state.(*checkers.GameState)
	return ok && st.Phase == checkers.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *CheckersDriver) Summary(state GameState) (json.RawMessage, error) {
	st, ok := state.(*checkers.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(checkers.Summary(st))
}
