package gofish

import (
	"encoding/json"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

type jsonErrorEnvelope struct {
	OK    bool   `json:"ok"`
	Error string `json:"error,omitempty"`
}

func errorJSON(msg string) string {
	data, _ := json.Marshal(jsonErrorEnvelope{OK: false, Error: msg})
	return string(data)
}

func marshalOK(v any) string {
	data, err := json.Marshal(v)
	if err != nil {
		return errorJSON(err.Error())
	}
	return string(data)
}

type newGameRequest struct {
	Seed    uint64       `json:"seed"`
	Seats   []cards.Seat `json:"seats"`
	Options Options      `json:"options,omitempty"`
}

type stateResponse struct {
	OK      bool                `json:"ok"`
	Version string              `json:"version"`
	State   *GameState          `json:"state"`
	Events  []cards.BanterEvent `json:"events,omitempty"`
}

// NewGameJSON creates a new Go Fish GameState from JSON input.
func NewGameJSON(rawReq string) string {
	var req newGameRequest
	if err := json.Unmarshal([]byte(rawReq), &req); err != nil {
		return errorJSON("invalid newGame JSON: " + err.Error())
	}
	state, err := NewGameWithOptions(req.Seed, req.Seats, req.Options)
	if err != nil {
		return errorJSON(err.Error())
	}
	return marshalOK(stateResponse{
		OK:      true,
		Version: EngineVersion,
		State:   state,
		Events:  []cards.BanterEvent{cards.EventGameStart},
	})
}

type applyActionRequest struct {
	State     *GameState `json:"state"`
	SeatIndex int        `json:"seatIndex"`
	Action    AskAction  `json:"action"`
}

// ApplyActionJSON validates and applies a single Go Fish AskAction from JSON input.
func ApplyActionJSON(rawReq string) string {
	var req applyActionRequest
	if err := json.Unmarshal([]byte(rawReq), &req); err != nil {
		return errorJSON("invalid applyAction JSON: " + err.Error())
	}
	next, events, err := ApplyAction(req.State, req.SeatIndex, req.Action)
	if err != nil {
		return errorJSON(err.Error())
	}
	return marshalOK(stateResponse{
		OK:      true,
		Version: EngineVersion,
		State:   next,
		Events:  events,
	})
}

type botActionRequest struct {
	State       *GameState        `json:"state"`
	SeatIndex   int               `json:"seatIndex"`
	CharacterID cards.CharacterID `json:"characterId"`
	Difficulty  cards.Difficulty  `json:"difficulty"`
}

type botActionResponse struct {
	OK     bool      `json:"ok"`
	Action AskAction `json:"action"`
}

// ComputeBotActionJSON computes a personality-driven Go Fish CPU move from JSON input.
func ComputeBotActionJSON(rawReq string) string {
	var req botActionRequest
	if err := json.Unmarshal([]byte(rawReq), &req); err != nil {
		return errorJSON("invalid computeBotAction JSON: " + err.Error())
	}
	cfg, err := cards.NewBotConfig(req.CharacterID, req.Difficulty)
	if err != nil {
		return errorJSON(err.Error())
	}
	act, err := ComputeBotAction(req.State, req.SeatIndex, cfg)
	if err != nil {
		return errorJSON(err.Error())
	}
	return marshalOK(botActionResponse{
		OK:     true,
		Action: act,
	})
}

type snapshotRequest struct {
	State      *GameState `json:"state"`
	ViewerSeat int        `json:"viewerSeat"`
}

type snapshotResponse struct {
	OK       bool         `json:"ok"`
	Snapshot SeatSnapshot `json:"snapshot"`
}

// SnapshotForSeatJSON returns a redacted SeatSnapshot for viewerSeat.
func SnapshotForSeatJSON(rawReq string) string {
	var req snapshotRequest
	if err := json.Unmarshal([]byte(rawReq), &req); err != nil {
		return errorJSON("invalid snapshotForSeat JSON: " + err.Error())
	}
	if req.State == nil {
		return errorJSON("missing state")
	}
	return marshalOK(snapshotResponse{
		OK:       true,
		Snapshot: SnapshotForSeat(req.State, req.ViewerSeat),
	})
}
