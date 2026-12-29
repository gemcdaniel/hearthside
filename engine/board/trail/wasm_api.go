package trail

import (
	"encoding/json"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

type apiResp struct {
	OK     bool   `json:"ok"`
	Error  string `json:"error,omitempty"`
	State  any    `json:"state,omitempty"`
	Events any    `json:"events,omitempty"`
	Action any    `json:"action,omitempty"`
	Snap   any    `json:"snapshot,omitempty"`
	Board  any    `json:"board,omitempty"`
}

func marshalResp(r apiResp) string {
	b, err := json.Marshal(r)
	if err != nil {
		return `{"ok":false,"error":"marshal error"}`
	}
	return string(b)
}

// BoardDefJSON returns the BoardDef JSON for the requested theme.
func BoardDefJSON(raw string) string {
	var req struct {
		Theme BoardTheme `json:"theme"`
	}
	if raw != "" {
		if err := json.Unmarshal([]byte(raw), &req); err != nil {
			return marshalResp(apiResp{OK: false, Error: err.Error()})
		}
	}
	return marshalResp(apiResp{OK: true, Board: GetBoardDef(req.Theme)})
}

// NewGameJSON wraps NewGame for WebAssembly callers.
func NewGameJSON(raw string) string {
	var req struct {
		Seed    uint64       `json:"seed"`
		Seats   []cards.Seat `json:"seats"`
		Options Options      `json:"options"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalResp(apiResp{OK: false, Error: err.Error()})
	}
	state, err := NewGame(req.Seed, req.Seats, req.Options)
	if err != nil {
		return marshalResp(apiResp{OK: false, Error: err.Error()})
	}
	return marshalResp(apiResp{OK: true, State: state, Events: []cards.BanterEvent{cards.EventGameStart}})
}

// ApplyActionJSON wraps ApplyAction for WebAssembly callers.
func ApplyActionJSON(raw string) string {
	var req struct {
		State     GameState `json:"state"`
		SeatIndex int       `json:"seatIndex"`
		Action    *Action   `json:"action"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalResp(apiResp{OK: false, Error: err.Error()})
	}
	if req.Action == nil {
		return marshalResp(apiResp{OK: false, Error: "action is required"})
	}
	next, events, err := ApplyAction(&req.State, req.SeatIndex, *req.Action)
	if err != nil {
		return marshalResp(apiResp{OK: false, Error: err.Error()})
	}
	return marshalResp(apiResp{OK: true, State: next, Events: events})
}

// ComputeBotActionJSON wraps ComputeBotAction for WebAssembly callers.
func ComputeBotActionJSON(raw string) string {
	var req struct {
		State       GameState         `json:"state"`
		SeatIndex   int               `json:"seatIndex"`
		CharacterID cards.CharacterID `json:"characterId"`
		Difficulty  cards.Difficulty  `json:"difficulty"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalResp(apiResp{OK: false, Error: err.Error()})
	}
	cfg, err := cards.NewBotConfig(req.CharacterID, req.Difficulty)
	if err != nil {
		cfg = cards.BotConfig{Difficulty: req.Difficulty}
	}
	act, err := ComputeBotAction(&req.State, req.SeatIndex, cfg)
	if err != nil {
		return marshalResp(apiResp{OK: false, Error: err.Error()})
	}
	return marshalResp(apiResp{OK: true, Action: act})
}

// SnapshotForSeatJSON wraps SnapshotForSeat for WebAssembly callers.
func SnapshotForSeatJSON(raw string) string {
	var req struct {
		State      GameState `json:"state"`
		ViewerSeat int       `json:"viewerSeat"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalResp(apiResp{OK: false, Error: err.Error()})
	}
	if err := validateState(&req.State); err != nil {
		return marshalResp(apiResp{OK: false, Error: err.Error()})
	}
	return marshalResp(apiResp{OK: true, Snap: SnapshotForSeat(&req.State, req.ViewerSeat)})
}
