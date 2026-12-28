package solitaire

import "encoding/json"

type apiResp struct {
	OK     bool   `json:"ok"`
	Error  string `json:"error,omitempty"`
	State  any    `json:"state,omitempty"`
	Events any    `json:"events,omitempty"`
	Hint   any    `json:"hint,omitempty"`
}

func marshalResp(r apiResp) string {
	b, err := json.Marshal(r)
	if err != nil {
		return `{"ok":false,"error":"marshal error"}`
	}
	return string(b)
}

// NewGameJSON wraps NewGame / NewDailyGame for WebAssembly callers.
func NewGameJSON(raw string) string {
	var req struct {
		Seed      uint64  `json:"seed"`
		DailyDate string  `json:"dailyDate,omitempty"`
		Options   Options `json:"options"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalResp(apiResp{OK: false, Error: err.Error()})
	}
	if req.DailyDate != "" {
		st, err := NewDailyGame(req.DailyDate, req.Options)
		if err != nil {
			return marshalResp(apiResp{OK: false, Error: err.Error()})
		}
		return marshalResp(apiResp{OK: true, State: st, Events: []string{"solitaire_deal"}})
	}
	st := NewGame(req.Seed, req.Options)
	return marshalResp(apiResp{OK: true, State: st, Events: []string{"solitaire_deal"}})
}

// ApplyActionJSON wraps ApplyAction for WebAssembly callers.
func ApplyActionJSON(raw string) string {
	var req struct {
		State  GameState `json:"state"`
		Action Action    `json:"action"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalResp(apiResp{OK: false, Error: err.Error()})
	}
	normalizeSlices(&req.State)
	next, events, err := ApplyAction(req.State, req.Action)
	if err != nil {
		return marshalResp(apiResp{OK: false, Error: err.Error()})
	}
	return marshalResp(apiResp{OK: true, State: next, Events: events})
}

// GetHintJSON wraps GetHint for WebAssembly callers.
func GetHintJSON(raw string) string {
	var req struct {
		State GameState `json:"state"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalResp(apiResp{OK: false, Error: err.Error()})
	}
	normalizeSlices(&req.State)
	return marshalResp(apiResp{OK: true, Hint: GetHint(req.State)})
}
