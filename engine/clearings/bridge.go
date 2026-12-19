package clearings

import "encoding/json"

type errorResponse struct {
	OK    bool   `json:"ok"`
	Error string `json:"error"`
}

func marshalJSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return `{"ok":false,"error":"failed to marshal response"}`
	}
	return string(b)
}

func marshalErr(err error) string {
	return marshalJSON(errorResponse{OK: false, Error: err.Error()})
}

// DailyPuzzleJSON accepts {"date":"YYYY-MM-DD","difficulty":"easy|medium|hard"} and returns {"ok":true,"puzzle":...}.
func DailyPuzzleJSON(requestJSON string) string {
	var req struct {
		Date       string `json:"date"`
		Difficulty string `json:"difficulty"`
	}
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalErr(err)
	}
	diff, err := ParseDifficulty(req.Difficulty)
	if err != nil {
		return marshalErr(err)
	}
	p, err := DailyPuzzle(req.Date, diff)
	if err != nil {
		return marshalErr(err)
	}
	return marshalJSON(struct {
		OK     bool   `json:"ok"`
		Puzzle Puzzle `json:"puzzle"`
	}{
		OK:     true,
		Puzzle: p,
	})
}

// PracticePuzzleJSON accepts {"seed":123,"difficulty":"easy|medium|hard"} and returns {"ok":true,"puzzle":...}.
func PracticePuzzleJSON(requestJSON string) string {
	var req struct {
		Seed       uint64 `json:"seed"`
		Difficulty string `json:"difficulty"`
	}
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalErr(err)
	}
	diff, err := ParseDifficulty(req.Difficulty)
	if err != nil {
		return marshalErr(err)
	}
	p, err := PracticePuzzle(req.Seed, diff)
	if err != nil {
		return marshalErr(err)
	}
	return marshalJSON(struct {
		OK     bool   `json:"ok"`
		Puzzle Puzzle `json:"puzzle"`
	}{
		OK:     true,
		Puzzle: p,
	})
}

// FloodRevealJSON accepts {"puzzle":...,"revealed":[...],"flagged":[...],"row":0,"col":0} and returns {"ok":true,"result":...}.
func FloodRevealJSON(requestJSON string) string {
	var req struct {
		Puzzle   Puzzle `json:"puzzle"`
		Revealed []bool `json:"revealed"`
		Flagged  []bool `json:"flagged"`
		Row      int    `json:"row"`
		Col      int    `json:"col"`
	}
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalErr(err)
	}
	res, err := FloodReveal(req.Puzzle, req.Revealed, req.Flagged, req.Row, req.Col)
	if err != nil {
		return marshalErr(err)
	}
	return marshalJSON(struct {
		OK     bool         `json:"ok"`
		Result RevealResult `json:"result"`
	}{
		OK:     true,
		Result: res,
	})
}

// ChordRevealJSON accepts {"puzzle":...,"revealed":[...],"flagged":[...],"row":0,"col":0} and returns {"ok":true,"result":...}.
func ChordRevealJSON(requestJSON string) string {
	var req struct {
		Puzzle   Puzzle `json:"puzzle"`
		Revealed []bool `json:"revealed"`
		Flagged  []bool `json:"flagged"`
		Row      int    `json:"row"`
		Col      int    `json:"col"`
	}
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalErr(err)
	}
	res, err := ChordReveal(req.Puzzle, req.Revealed, req.Flagged, req.Row, req.Col)
	if err != nil {
		return marshalErr(err)
	}
	return marshalJSON(struct {
		OK     bool         `json:"ok"`
		Result RevealResult `json:"result"`
	}{
		OK:     true,
		Result: res,
	})
}

// VerifySessionJSON accepts {"puzzle":...,"revealed":[...]} and returns {"ok":true,"valid":bool}.
func VerifySessionJSON(requestJSON string) string {
	var req struct {
		Puzzle   Puzzle `json:"puzzle"`
		Revealed []bool `json:"revealed"`
	}
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalErr(err)
	}
	return marshalJSON(struct {
		OK    bool `json:"ok"`
		Valid bool `json:"valid"`
	}{
		OK:    true,
		Valid: VerifySession(req.Puzzle, req.Revealed),
	})
}
