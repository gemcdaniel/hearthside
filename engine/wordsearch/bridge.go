package wordsearch

import (
	"encoding/json"

	"github.com/gemcdaniel/hearthside/engine/wordsearch/packs"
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
	Theme      string     `json:"theme"`
}

type puzzleResponse struct {
	OK     bool   `json:"ok"`
	Puzzle Puzzle `json:"puzzle"`
}

type listThemesResponse struct {
	OK     bool              `json:"ok"`
	Themes []packs.ThemeInfo `json:"themes"`
}

type validateSelectionRequest struct {
	Puzzle    Puzzle    `json:"puzzle"`
	Selection Selection `json:"selection"`
}

type validateSelectionResponse struct {
	OK    bool   `json:"ok"`
	Valid bool   `json:"valid"`
	Word  string `json:"word,omitempty"`
}

type verifySessionRequest struct {
	Puzzle     Puzzle      `json:"puzzle"`
	Selections []Selection `json:"selections"`
}

type verifySessionResponse struct {
	OK     bool         `json:"ok"`
	Result VerifyResult `json:"result"`
}

// DailyPuzzleJSON returns the JSON-encoded canonical Daily Word Search puzzle.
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

// PracticePuzzleJSON returns a JSON-encoded Practice/Unlimited Word Search puzzle.
func PracticePuzzleJSON(reqJSON string) string {
	var req practicePuzzleRequest
	if err := json.Unmarshal([]byte(reqJSON), &req); err != nil {
		return marshalError("invalid practicePuzzle request JSON")
	}
	puzzle, err := PracticePuzzle(req.Seed, req.Difficulty, req.Theme)
	if err != nil {
		return marshalError(err.Error())
	}
	return marshalResult(puzzleResponse{OK: true, Puzzle: puzzle})
}

// ListThemesJSON returns all embedded Word Search themes as JSON.
func ListThemesJSON(_ string) string {
	return marshalResult(listThemesResponse{OK: true, Themes: packs.ListThemes()})
}

// ValidateSelectionJSON validates a single line selection against a Puzzle.
func ValidateSelectionJSON(reqJSON string) string {
	var req validateSelectionRequest
	if err := json.Unmarshal([]byte(reqJSON), &req); err != nil {
		return marshalError("invalid validateSelection request JSON")
	}
	word, ok := ValidateSelection(req.Puzzle, req.Selection)
	return marshalResult(validateSelectionResponse{
		OK:    true,
		Valid: ok,
		Word:  word,
	})
}

// VerifySessionJSON authoritatively verifies a completed Word Search session.
func VerifySessionJSON(reqJSON string) string {
	var req verifySessionRequest
	if err := json.Unmarshal([]byte(reqJSON), &req); err != nil {
		return marshalError("invalid verifySession request JSON")
	}
	result, err := VerifySession(req.Puzzle, req.Selections)
	if err != nil {
		return marshalError(err.Error())
	}
	return marshalResult(verifySessionResponse{OK: true, Result: result})
}
