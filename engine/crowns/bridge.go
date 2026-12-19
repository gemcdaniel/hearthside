package crowns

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

// FindConflictsJSON accepts {"size":6,"regions":[...],"crowns":[...]} and returns {"ok":true,"conflicts":[...]}.
func FindConflictsJSON(requestJSON string) string {
	var req struct {
		Size    int    `json:"size"`
		Regions []int  `json:"regions"`
		Crowns  []bool `json:"crowns"`
	}
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalErr(err)
	}
	conflicts := FindConflicts(req.Size, req.Regions, req.Crowns)
	if conflicts == nil {
		conflicts = []int{}
	}
	return marshalJSON(struct {
		OK        bool  `json:"ok"`
		Conflicts []int `json:"conflicts"`
	}{
		OK:        true,
		Conflicts: conflicts,
	})
}

// VerifySolutionJSON accepts {"size":6,"regions":[...],"crowns":[...]} and returns {"ok":true,"valid":bool}.
func VerifySolutionJSON(requestJSON string) string {
	var req struct {
		Size    int    `json:"size"`
		Regions []int  `json:"regions"`
		Crowns  []bool `json:"crowns"`
	}
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalErr(err)
	}
	return marshalJSON(struct {
		OK    bool `json:"ok"`
		Valid bool `json:"valid"`
	}{
		OK:    true,
		Valid: VerifySolution(req.Size, req.Regions, req.Crowns),
	})
}
