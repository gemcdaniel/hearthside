package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/board/backgammon"
	"github.com/gemcdaniel/hearthside/engine/cards"
)

// BackgammonDriver adapts engine/board/backgammon to CardGameDriver.
// Dice rolling is strictly server-authoritative inside the engine PRNG; client payloads
// cannot supply dice values.
type BackgammonDriver struct{}

// NewBackgammonDriver constructs a new BackgammonDriver.
func NewBackgammonDriver() *BackgammonDriver {
	return &BackgammonDriver{}
}

// Init creates a new 2-player Backgammon match.
func (d *BackgammonDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts backgammon.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed backgammon options", ErrInvalidInput)
		}
	}
	state, err := backgammon.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Backgammon action, ignoring any client-sent dice fields.
func (d *BackgammonDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	st, ok := state.(*backgammon.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var payload *struct {
		Type string `json:"type"`
		From *int   `json:"from"`
		To   *int   `json:"to"`
		Die  *int   `json:"die"`
	}
	if err := json.Unmarshal(rawAction, &payload); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed backgammon action", ErrInvalidAction)
	}
	if payload == nil || payload.Type == "" {
		return nil, nil, fmt.Errorf("%w: backgammon action.type is required", ErrInvalidAction)
	}
	act := backgammon.Action{Type: payload.Type}
	if act.Type == backgammon.ActionMove {
		if payload.From == nil || payload.To == nil || payload.Die == nil {
			return nil, nil, fmt.Errorf("%w: move requires from, to, and die", ErrInvalidAction)
		}
		act.From = *payload.From
		act.To = *payload.To
		act.Die = *payload.Die
	}
	next, events, err := backgammon.ApplyAction(st, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Backgammon bot AI for its next legal action.
func (d *BackgammonDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	st, ok := state.(*backgammon.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := backgammon.ComputeBotAction(st, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the Backgammon board snapshot for seatIndex.
func (d *BackgammonDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	st, ok := state.(*backgammon.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(backgammon.SnapshotForSeat(st, seatIndex))
}

// IsFinished reports whether the Backgammon match has ended.
func (d *BackgammonDriver) IsFinished(state GameState) bool {
	st, ok := state.(*backgammon.GameState)
	return ok && st.Phase == backgammon.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *BackgammonDriver) Summary(state GameState) (json.RawMessage, error) {
	st, ok := state.(*backgammon.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(backgammon.Summary(st))
}
