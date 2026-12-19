package lettergrid

import (
	"encoding/json"
)

type errorResponse struct {
	OK    bool   `json:"ok"`
	Error string `json:"error"`
}

func marshalError(msg string) string {
	b, err := json.Marshal(errorResponse{OK: false, Error: msg})
	if err != nil {
		return `{"ok":false,"error":"internal marshal error"}`
	}
	return string(b)
}

func marshalResult(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return marshalError("failed to serialize response")
	}
	return string(b)
}

type dailyPuzzleRequest struct {
	Date       string     `json:"date"`
	Difficulty Difficulty `json:"difficulty"`
}

type practicePuzzleRequest struct {
	Seed       uint64     `json:"seed"`
	Difficulty Difficulty `json:"difficulty"`
}

type puzzleResponse struct {
	OK     bool   `json:"ok"`
	Puzzle Puzzle `json:"puzzle"`
}

type validatePathRequest struct {
	Puzzle Puzzle      `json:"puzzle"`
	Path   []CellCoord `json:"path"`
}

type validatePathResponse struct {
	OK    bool   `json:"ok"`
	Valid bool   `json:"valid"`
	Word  string `json:"word,omitempty"`
	Score int    `json:"score,omitempty"`
	Error string `json:"error,omitempty"`
}

type solveBoardRequest struct {
	Puzzle Puzzle `json:"puzzle"`
}

type solveBoardResponse struct {
	OK         bool         `json:"ok"`
	Words      []SolvedWord `json:"words"`
	TotalWords int          `json:"totalWords"`
	MaxScore   int          `json:"maxScore"`
}

type scoreWordRequest struct {
	Word       string `json:"word"`
	MinWordLen int    `json:"minWordLen"`
}

type scoreWordResponse struct {
	OK    bool `json:"ok"`
	Score int  `json:"score"`
}

type verifySessionRequest struct {
	Puzzle      Puzzle           `json:"puzzle"`
	Submissions []WordSubmission `json:"submissions"`
}

type verifySessionResponse struct {
	OK     bool         `json:"ok"`
	Result VerifyResult `json:"result"`
}

// DailyPuzzleJSON returns the JSON-encoded canonical Daily Lettergrid puzzle.
func DailyPuzzleJSON(reqJSON string) string {
	var req dailyPuzzleRequest
	if err := json.Unmarshal([]byte(reqJSON), &req); err != nil {
		return marshalError("invalid dailyPuzzle request JSON")
	}
	puzzle, err := DailyPuzzle(req.Date, req.Difficulty)
	if err != nil {
		return marshalError(err.Error())
	}
	return marshalResult(puzzleResponse{OK: true, Puzzle: puzzle})
}

// PracticePuzzleJSON returns a JSON-encoded Practice/Unlimited Lettergrid puzzle.
func PracticePuzzleJSON(reqJSON string) string {
	var req practicePuzzleRequest
	if err := json.Unmarshal([]byte(reqJSON), &req); err != nil {
		return marshalError("invalid practicePuzzle request JSON")
	}
	puzzle, err := PracticePuzzle(req.Seed, req.Difficulty)
	if err != nil {
		return marshalError(err.Error())
	}
	return marshalResult(puzzleResponse{OK: true, Puzzle: puzzle})
}

// ValidatePathJSON validates a single cell path against a Puzzle.
func ValidatePathJSON(reqJSON string) string {
	var req validatePathRequest
	if err := json.Unmarshal([]byte(reqJSON), &req); err != nil {
		return marshalError("invalid validatePath request JSON")
	}
	word, score, err := ValidatePath(req.Puzzle, req.Path)
	if err != nil {
		return marshalResult(validatePathResponse{
			OK:    true,
			Valid: false,
			Error: err.Error(),
		})
	}
	return marshalResult(validatePathResponse{
		OK:    true,
		Valid: true,
		Word:  word,
		Score: score,
	})
}

// SolveBoardJSON returns all discoverable valid words on a Puzzle with canonical paths and scores.
func SolveBoardJSON(reqJSON string) string {
	var req solveBoardRequest
	if err := json.Unmarshal([]byte(reqJSON), &req); err != nil {
		return marshalError("invalid solveBoard request JSON")
	}
	if !isValidPuzzle(req.Puzzle) {
		return marshalError(ErrInvalidPuzzle.Error())
	}
	words := SolveBoard(req.Puzzle)
	maxScore := 0
	for _, w := range words {
		maxScore += w.Score
	}
	return marshalResult(solveBoardResponse{
		OK:         true,
		Words:      words,
		TotalWords: len(words),
		MaxScore:   maxScore,
	})
}

// ScoreWordJSON returns the point value for a word meeting minWordLen (defaulting to 3 if <= 0).
func ScoreWordJSON(reqJSON string) string {
	var req scoreWordRequest
	if err := json.Unmarshal([]byte(reqJSON), &req); err != nil {
		return marshalError("invalid scoreWord request JSON")
	}
	minLen := req.MinWordLen
	if minLen <= 0 {
		minLen = 3
	}
	return marshalResult(scoreWordResponse{
		OK:    true,
		Score: ScoreWord(req.Word, minLen),
	})
}

// VerifySessionJSON authoritatively verifies a completed Lettergrid session.
func VerifySessionJSON(reqJSON string) string {
	var req verifySessionRequest
	if err := json.Unmarshal([]byte(reqJSON), &req); err != nil {
		return marshalError("invalid verifySession request JSON")
	}
	result, err := VerifySession(req.Puzzle, req.Submissions)
	if err != nil {
		return marshalError(err.Error())
	}
	return marshalResult(verifySessionResponse{OK: true, Result: result})
}
