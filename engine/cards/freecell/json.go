package freecell

import "encoding/json"

type errEnvelope struct {
	OK    bool   `json:"ok"`
	Error string `json:"error"`
}

func marshalErr(msg string) string {
	b, _ := json.Marshal(errEnvelope{OK: false, Error: msg})
	return string(b)
}

func marshalOK(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return marshalErr(err.Error())
	}
	return string(b)
}

type persistedState struct {
	GameState
	UndoStack    []undoSnapshot `json:"undoStack"`
	RecentHashes []uint64       `json:"recentHashes"`
}

func toPersisted(st *GameState) persistedState {
	return persistedState{
		GameState:    *st,
		UndoStack:    st.undoStack,
		RecentHashes: st.recentHashes,
	}
}

func fromPersisted(p *persistedState) *GameState {
	st := &p.GameState
	st.undoStack = append([]undoSnapshot(nil), p.UndoStack...)
	st.recentHashes = append([]uint64(nil), p.RecentHashes...)
	st.refreshDerived()
	return st
}

// NewGameJSON creates a Free Play deal from JSON.
func NewGameJSON(raw string) string {
	var req struct {
		Seed         uint64 `json:"seed"`
		DealNumber   int    `json:"dealNumber"`
		SafeAutoMove *bool  `json:"safeAutoMove"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid newGame json")
	}
	safe := true
	if req.SafeAutoMove != nil {
		safe = *req.SafeAutoMove
	}
	st := NewGame(req.Seed, req.DealNumber, safe)
	return marshalOK(struct {
		OK    bool      `json:"ok"`
		State GameState `json:"state"`
		Saved string    `json:"saved"`
	}{OK: true, State: *st, Saved: marshalOK(toPersisted(st))})
}

// NewDailyGameJSON creates a deterministic Daily FreeCell Deal from JSON.
func NewDailyGameJSON(raw string) string {
	var req struct {
		Date         string `json:"date"`
		SafeAutoMove *bool  `json:"safeAutoMove"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid newDailyGame json")
	}
	safe := true
	if req.SafeAutoMove != nil {
		safe = *req.SafeAutoMove
	}
	st, err := NewDailyGame(req.Date, safe)
	if err != nil {
		return marshalErr(err.Error())
	}
	return marshalOK(struct {
		OK    bool      `json:"ok"`
		State GameState `json:"state"`
		Saved string    `json:"saved"`
	}{OK: true, State: *st, Saved: marshalOK(toPersisted(st))})
}

// ApplyMoveJSON applies a move against a serialized persisted state string.
func ApplyMoveJSON(raw string) string {
	var req struct {
		Saved string `json:"saved"`
		Move  Move   `json:"move"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid applyMove json")
	}
	var p persistedState
	if err := json.Unmarshal([]byte(req.Saved), &p); err != nil {
		return marshalErr("invalid saved state")
	}
	next, err := ApplyMove(fromPersisted(&p), req.Move)
	if err != nil {
		return marshalErr(err.Error())
	}
	return marshalOK(struct {
		OK    bool      `json:"ok"`
		State GameState `json:"state"`
		Saved string    `json:"saved"`
	}{OK: true, State: *next, Saved: marshalOK(toPersisted(next))})
}

// UndoJSON restores the previous turn from a serialized persisted state string.
func UndoJSON(raw string) string {
	var req struct {
		Saved string `json:"saved"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid undo json")
	}
	var p persistedState
	if err := json.Unmarshal([]byte(req.Saved), &p); err != nil {
		return marshalErr("invalid saved state")
	}
	next, err := Undo(fromPersisted(&p))
	if err != nil {
		return marshalErr(err.Error())
	}
	return marshalOK(struct {
		OK    bool      `json:"ok"`
		State GameState `json:"state"`
		Saved string    `json:"saved"`
	}{OK: true, State: *next, Saved: marshalOK(toPersisted(next))})
}

// GetHintJSON returns the best constructive non-looping hint.
func GetHintJSON(raw string) string {
	var req struct {
		Saved string `json:"saved"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid getHint json")
	}
	var p persistedState
	if err := json.Unmarshal([]byte(req.Saved), &p); err != nil {
		return marshalErr("invalid saved state")
	}
	hint := GetHint(fromPersisted(&p))
	return marshalOK(struct {
		OK   bool  `json:"ok"`
		Hint *Hint `json:"hint"`
	}{OK: true, Hint: hint})
}

// AutoCompleteStepJSON executes one auto-complete step.
func AutoCompleteStepJSON(raw string) string {
	var req struct {
		Saved string `json:"saved"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid autoCompleteStep json")
	}
	var p persistedState
	if err := json.Unmarshal([]byte(req.Saved), &p); err != nil {
		return marshalErr("invalid saved state")
	}
	next, step, err := AutoCompleteStep(fromPersisted(&p))
	if err != nil {
		return marshalErr(err.Error())
	}
	return marshalOK(struct {
		OK    bool          `json:"ok"`
		State GameState     `json:"state"`
		Saved string        `json:"saved"`
		Step  *AutoMoveStep `json:"step"`
	}{OK: true, State: *next, Saved: marshalOK(toPersisted(next)), Step: step})
}

// SetSafeAutoMoveJSON updates SafeAutoMove and applies any newly eligible safe moves.
func SetSafeAutoMoveJSON(raw string) string {
	var req struct {
		Saved   string `json:"saved"`
		Enabled bool   `json:"enabled"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid setSafeAutoMove json")
	}
	var p persistedState
	if err := json.Unmarshal([]byte(req.Saved), &p); err != nil {
		return marshalErr("invalid saved state")
	}
	next := SetSafeAutoMove(fromPersisted(&p), req.Enabled)
	return marshalOK(struct {
		OK    bool      `json:"ok"`
		State GameState `json:"state"`
		Saved string    `json:"saved"`
	}{OK: true, State: *next, Saved: marshalOK(toPersisted(next))})
}

// ImportStateJSON hydrates and validates a saved FreeCell state.
func ImportStateJSON(raw string) string {
	var req struct {
		Saved string `json:"saved"`
	}
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		return marshalErr("invalid importState json")
	}
	var p persistedState
	if err := json.Unmarshal([]byte(req.Saved), &p); err != nil {
		return marshalErr("invalid saved state")
	}
	st := fromPersisted(&p)
	return marshalOK(struct {
		OK    bool      `json:"ok"`
		State GameState `json:"state"`
		Saved string    `json:"saved"`
	}{OK: true, State: *st, Saved: marshalOK(toPersisted(st))})
}
