package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/engine/spades"
)

// SpadesDriver adapts engine/spades to the authoritative CardGameDriver contract.
type SpadesDriver struct{}

// NewSpadesDriver constructs a new SpadesDriver.
func NewSpadesDriver() *SpadesDriver {
	return &SpadesDriver{}
}

// Init creates a new 4-player 2v2 Spades match from seed, seats, and optional { targetScore }.
func (d *SpadesDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts spades.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed spades options", ErrInvalidInput)
		}
	}
	state, err := spades.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Spades Action for seatIndex.
func (d *SpadesDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	sState, ok := state.(*spades.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var act spades.Action
	if err := json.Unmarshal(rawAction, &act); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed spades action", ErrInvalidAction)
	}
	next, events, err := spades.ApplyAction(sState, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Spades bot AI for a legal bid or play move.
func (d *SpadesDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	sState, ok := state.(*spades.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := spades.ComputeBotAction(sState, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the hidden-hand-safe view strictly for seatIndex.
func (d *SpadesDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	sState, ok := state.(*spades.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(spades.SnapshotForSeat(sState, seatIndex))
}

// IsFinished reports whether the Spades match has ended.
func (d *SpadesDriver) IsFinished(state GameState) bool {
	sState, ok := state.(*spades.GameState)
	return ok && sState.Phase == spades.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *SpadesDriver) Summary(state GameState) (json.RawMessage, error) {
	sState, ok := state.(*spades.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(spades.Summary(sState))
}
