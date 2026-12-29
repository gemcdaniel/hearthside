package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/board/trail"
	"github.com/gemcdaniel/hearthside/engine/cards"
)

// WonderTrailDriver adapts engine/board/trail to CardGameDriver.
type WonderTrailDriver struct{}

// NewWonderTrailDriver constructs a new WonderTrailDriver.
func NewWonderTrailDriver() *WonderTrailDriver {
	return &WonderTrailDriver{}
}

// Init creates a new 2–4 player Wonder Trail match with server-authoritative deck shuffle.
func (d *WonderTrailDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	opts := trail.DefaultOptions()
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed wondertrail options", ErrInvalidInput)
		}
	}
	state, err := trail.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a server-authoritative draw_card action.
// Any extra client-supplied fields (such as forged card values) are ignored.
func (d *WonderTrailDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	st, ok := state.(*trail.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var payload *struct {
		Type string `json:"type"`
	}
	if err := json.Unmarshal(rawAction, &payload); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed wondertrail action", ErrInvalidAction)
	}
	if payload == nil || payload.Type != trail.ActionDrawCard {
		return nil, nil, fmt.Errorf("%w: wondertrail action.type must be draw_card", ErrInvalidAction)
	}
	next, events, err := trail.ApplyAction(st, seatIndex, trail.Action{Type: trail.ActionDrawCard})
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction returns the CPU player's draw_card action.
func (d *WonderTrailDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	st, ok := state.(*trail.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := trail.ComputeBotAction(st, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the deck-redacted Wonder Trail snapshot for seatIndex.
func (d *WonderTrailDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	st, ok := state.(*trail.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(trail.SnapshotForSeat(st, seatIndex))
}

// IsFinished reports whether the Wonder Trail match has ended.
func (d *WonderTrailDriver) IsFinished(state GameState) bool {
	st, ok := state.(*trail.GameState)
	return ok && st.Phase == trail.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *WonderTrailDriver) Summary(state GameState) (json.RawMessage, error) {
	st, ok := state.(*trail.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(trail.Summary(st))
}
