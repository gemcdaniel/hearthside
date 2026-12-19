package nonograms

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

// VerifySolutionJSON accepts {"rowClues":[[...]],"colClues":[[...]],"grid":[...]} and returns {"ok":true,"valid":bool}.
func VerifySolutionJSON(requestJSON string) string {
	var req struct {
		RowClues [][]int `json:"rowClues"`
		ColClues [][]int `json:"colClues"`
		Grid     []bool  `json:"grid"`
	}
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalErr(err)
	}
	return marshalJSON(struct {
		OK    bool `json:"ok"`
		Valid bool `json:"valid"`
	}{
		OK:    true,
		Valid: VerifySolution(req.RowClues, req.ColClues, req.Grid),
	})
}

// EvaluateLineCluesJSON accepts {"line":[0|1|2,...],"clues":[...]} and returns {"ok":true,"satisfied":[...]}.
func EvaluateLineCluesJSON(requestJSON string) string {
	var req struct {
		Line  []CellState `json:"line"`
		Clues []int       `json:"clues"`
	}
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalErr(err)
	}
	return marshalJSON(struct {
		OK        bool   `json:"ok"`
		Satisfied []bool `json:"satisfied"`
	}{
		OK:        true,
		Satisfied: EvaluateLineClues(req.Line, req.Clues),
	})
}
