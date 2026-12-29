package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/board/dominoes"
	"github.com/gemcdaniel/hearthside/engine/cards"
)

// DominoesDriver adapts engine/board/dominoes to CardGameDriver.
type DominoesDriver struct{}

// NewDominoesDriver constructs a new DominoesDriver.
func NewDominoesDriver() *DominoesDriver {
	return &DominoesDriver{}
}

// Init creates a new 2–4 player Dominoes match with server-authoritative shuffling.
func (d *DominoesDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	opts := dominoes.DefaultOptions()
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed dominoes options", ErrInvalidInput)
		}
	}
	state, err := dominoes.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Dominoes play, draw, pass, or next_round action.
func (d *DominoesDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	st, ok := state.(*dominoes.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var payload *struct {
		Type   string `json:"type"`
		TileID string `json:"tileId"`
		End    string `json:"end"`
	}
	if err := json.Unmarshal(rawAction, &payload); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed dominoes action", ErrInvalidAction)
	}
	if payload == nil || payload.Type == "" {
		return nil, nil, fmt.Errorf("%w: dominoes action.type is required", ErrInvalidAction)
	}
	next, events, err := dominoes.ApplyAction(st, seatIndex, dominoes.Action{
		Type:   payload.Type,
		TileID: payload.TileID,
		End:    payload.End,
	})
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction returns the CPU player's legal Dominoes move.
func (d *DominoesDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	st, ok := state.(*dominoes.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := dominoes.ComputeBotAction(st, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the hidden-hand and boneyard-redacted snapshot for seatIndex.
func (d *DominoesDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	st, ok := state.(*dominoes.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(dominoes.SnapshotForSeat(st, seatIndex))
}

// IsFinished reports whether the Dominoes match has completed.
func (d *DominoesDriver) IsFinished(state GameState) bool {
	st, ok := state.(*dominoes.GameState)
	return ok && st.Phase == dominoes.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *DominoesDriver) Summary(state GameState) (json.RawMessage, error) {
	st, ok := state.(*dominoes.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(dominoes.Summary(st))
}
