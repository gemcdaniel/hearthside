package cardrooms

import (
	"encoding/json"
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/board/chess"
	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ChessDriver adapts engine/board/chess to CardGameDriver.
type ChessDriver struct{}

// NewChessDriver constructs a new ChessDriver.
func NewChessDriver() *ChessDriver {
	return &ChessDriver{}
}

// Init creates a new 2-player Chess match.
func (d *ChessDriver) Init(seed uint64, seats []cards.Seat, rawOpts json.RawMessage) (GameState, error) {
	var opts chess.Options
	if len(rawOpts) > 0 {
		if err := json.Unmarshal(rawOpts, &opts); err != nil {
			return nil, fmt.Errorf("%w: malformed chess options", ErrInvalidInput)
		}
	}
	state, err := chess.NewGame(seed, seats, opts)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}
	return state, nil
}

// ApplyAction validates and applies a Chess move, draw offer/response, or resignation.
func (d *ChessDriver) ApplyAction(state GameState, seatIndex int, rawAction json.RawMessage) (GameState, []cards.BanterEvent, error) {
	st, ok := state.(*chess.GameState)
	if !ok {
		return nil, nil, ErrInvalidState
	}
	var payload *struct {
		Type      string `json:"type"`
		From      *int   `json:"from"`
		To        *int   `json:"to"`
		Promotion string `json:"promotion"`
	}
	if err := json.Unmarshal(rawAction, &payload); err != nil {
		return nil, nil, fmt.Errorf("%w: malformed chess action", ErrInvalidAction)
	}
	if payload == nil || payload.Type == "" {
		return nil, nil, fmt.Errorf("%w: chess action.type is required", ErrInvalidAction)
	}
	act := chess.Action{Type: payload.Type, Promotion: payload.Promotion}
	if act.Type == chess.ActionMove {
		if payload.From == nil || payload.To == nil {
			return nil, nil, fmt.Errorf("%w: chess move requires from and to", ErrInvalidAction)
		}
		act.From = *payload.From
		act.To = *payload.To
	}
	next, events, err := chess.ApplyAction(st, seatIndex, act)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", ErrInvalidAction, err)
	}
	return next, events, nil
}

// ComputeBotAction asks the Chess bot AI for a legal action.
func (d *ChessDriver) ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error) {
	st, ok := state.(*chess.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	act, err := chess.ComputeBotAction(st, seatIndex, cfg)
	if err != nil {
		return nil, err
	}
	return json.Marshal(act)
}

// SnapshotForSeat returns the Chess board snapshot for seatIndex.
func (d *ChessDriver) SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error) {
	st, ok := state.(*chess.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(chess.SnapshotForSeat(st, seatIndex))
}

// IsFinished reports whether the Chess match has ended.
func (d *ChessDriver) IsFinished(state GameState) bool {
	st, ok := state.(*chess.GameState)
	return ok && st.Phase == chess.PhaseFinished
}

// Summary returns the public match summary JSON.
func (d *ChessDriver) Summary(state GameState) (json.RawMessage, error) {
	st, ok := state.(*chess.GameState)
	if !ok {
		return nil, ErrInvalidState
	}
	return json.Marshal(chess.Summary(st))
}
