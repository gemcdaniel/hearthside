package dominoes

import (
	"encoding/json"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

type jsonErrEnvelope struct {
	OK    bool   `json:"ok"`
	Error string `json:"error"`
}

func marshalErr(msg string) string {
	b, _ := json.Marshal(jsonErrEnvelope{OK: false, Error: msg})
	return string(b)
}

func marshalOK(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return marshalErr(err.Error())
	}
	return string(b)
}

type newGameReq struct {
	Seed    uint64       `json:"seed"`
	Seats   []cards.Seat `json:"seats"`
	Options Options      `json:"options"`
}

// NewGameJSON creates a new Dominoes game from a JSON request string.
func NewGameJSON(raw string) string {
	var req newGameReq
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid newGame json")
	}
	st, err := NewGame(req.Seed, req.Seats, req.Options)
	if err != nil {
		return marshalErr(err.Error())
	}
	return marshalOK(struct {
		OK    bool      `json:"ok"`
		State GameState `json:"state"`
	}{OK: true, State: *st})
}

type applyActionReq struct {
	State     GameState `json:"state"`
	SeatIndex int       `json:"seatIndex"`
	Action    Action    `json:"action"`
}

// ApplyActionJSON validates and applies a Dominoes action from JSON.
func ApplyActionJSON(raw string) string {
	var req applyActionReq
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid applyAction json")
	}
	next, events, err := ApplyAction(&req.State, req.SeatIndex, req.Action)
	if err != nil {
		return marshalErr(err.Error())
	}
	evStrings := make([]string, len(events))
	for i, ev := range events {
		evStrings[i] = string(ev)
	}
	return marshalOK(struct {
		OK     bool      `json:"ok"`
		State  GameState `json:"state"`
		Events []string  `json:"events"`
	}{OK: true, State: *next, Events: evStrings})
}

type botActionReq struct {
	State     GameState       `json:"state"`
	SeatIndex int             `json:"seatIndex"`
	Config    cards.BotConfig `json:"config"`
}

// ComputeBotActionJSON returns a legal CPU action JSON string.
func ComputeBotActionJSON(raw string) string {
	var req botActionReq
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid computeBotAction json")
	}
	act, err := ComputeBotAction(&req.State, req.SeatIndex, req.Config)
	if err != nil {
		return marshalErr(err.Error())
	}
	return marshalOK(struct {
		OK     bool   `json:"ok"`
		Action Action `json:"action"`
	}{OK: true, Action: act})
}

type snapshotReq struct {
	State     GameState `json:"state"`
	SeatIndex int       `json:"seatIndex"`
}

// SnapshotForSeatJSON returns a seat-redacted snapshot JSON string.
func SnapshotForSeatJSON(raw string) string {
	var req snapshotReq
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid snapshotForSeat json")
	}
	snap := SnapshotForSeat(&req.State, req.SeatIndex)
	return marshalOK(struct {
		OK       bool         `json:"ok"`
		Snapshot SeatSnapshot `json:"snapshot"`
	}{OK: true, Snapshot: snap})
}

type summaryReq struct {
	State GameState `json:"state"`
}

// SummaryJSON returns the public match summary JSON string.
func SummaryJSON(raw string) string {
	var req summaryReq
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid summary json")
	}
	return marshalOK(struct {
		OK      bool         `json:"ok"`
		Summary MatchSummary `json:"summary"`
	}{OK: true, Summary: Summary(&req.State)})
}
