package wordtiles

import "encoding/json"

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
	Date string `json:"date"`
	Mode Mode   `json:"mode"`
}

type practicePuzzleRequest struct {
	Seed uint64 `json:"seed"`
	Mode Mode   `json:"mode"`
}

type puzzleResponse struct {
	OK     bool   `json:"ok"`
	Puzzle Puzzle `json:"puzzle"`
}

type isValidGuessRequest struct {
	Length int    `json:"length"`
	Word   string `json:"word"`
}

type isValidGuessResponse struct {
	OK    bool `json:"ok"`
	Valid bool `json:"valid"`
}

type evaluateGuessRequest struct {
	Target string `json:"target"`
	Guess  string `json:"guess"`
}

type evaluateGuessResponse struct {
	OK     bool        `json:"ok"`
	States []TileState `json:"states"`
}

type validateHardModeRequest struct {
	History   []EvaluatedGuess `json:"history"`
	Candidate string           `json:"candidate"`
}

type validateQuordleHardModeRequest struct {
	Boards    []QuordleBoardState `json:"boards"`
	Candidate string              `json:"candidate"`
}

type validateHardModeResponse struct {
	OK        bool               `json:"ok"`
	Valid     bool               `json:"valid"`
	Violation *HardModeViolation `json:"violation,omitempty"`
}

type evaluateQuordleRequest struct {
	Targets []string `json:"targets"`
	Guesses []string `json:"guesses"`
}

type evaluateQuordleResponse struct {
	OK    bool         `json:"ok"`
	State QuordleState `json:"state"`
}

type verifySessionResponse struct {
	OK     bool                `json:"ok"`
	Result VerifySessionResult `json:"result"`
}

// DailyPuzzleJSON wraps DailyPuzzle for JSON/WASM callers.
func DailyPuzzleJSON(requestJSON string) string {
	var req dailyPuzzleRequest
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalError("invalid JSON request")
	}
	puzzle, err := DailyPuzzle(req.Date, req.Mode)
	if err != nil {
		return marshalError(err.Error())
	}
	return marshalResult(puzzleResponse{OK: true, Puzzle: puzzle})
}

// PracticePuzzleJSON wraps PracticePuzzle for JSON/WASM callers.
func PracticePuzzleJSON(requestJSON string) string {
	var req practicePuzzleRequest
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalError("invalid JSON request")
	}
	puzzle, err := PracticePuzzle(req.Seed, req.Mode)
	if err != nil {
		return marshalError(err.Error())
	}
	return marshalResult(puzzleResponse{OK: true, Puzzle: puzzle})
}

// IsValidGuessJSON wraps IsValidGuess for JSON/WASM callers.
func IsValidGuessJSON(requestJSON string) string {
	var req isValidGuessRequest
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalError("invalid JSON request")
	}
	return marshalResult(isValidGuessResponse{
		OK:    true,
		Valid: IsValidGuess(req.Length, req.Word),
	})
}

// EvaluateGuessJSON wraps EvaluateGuess for JSON/WASM callers.
func EvaluateGuessJSON(requestJSON string) string {
	var req evaluateGuessRequest
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalError("invalid JSON request")
	}
	states, err := EvaluateGuess(req.Target, req.Guess)
	if err != nil {
		return marshalError(err.Error())
	}
	return marshalResult(evaluateGuessResponse{OK: true, States: states})
}

// ValidateHardModeJSON wraps ValidateHardMode for JSON/WASM callers.
func ValidateHardModeJSON(requestJSON string) string {
	var req validateHardModeRequest
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalError("invalid JSON request")
	}
	err := ValidateHardMode(req.History, req.Candidate)
	if err == nil {
		return marshalResult(validateHardModeResponse{OK: true, Valid: true})
	}
	if viol, ok := err.(*HardModeViolation); ok {
		return marshalResult(validateHardModeResponse{
			OK:        true,
			Valid:     false,
			Violation: viol,
		})
	}
	return marshalError(err.Error())
}

// ValidateQuordleHardModeJSON wraps ValidateQuordleHardMode for JSON/WASM callers.
func ValidateQuordleHardModeJSON(requestJSON string) string {
	var req validateQuordleHardModeRequest
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalError("invalid JSON request")
	}
	err := ValidateQuordleHardMode(req.Boards, req.Candidate)
	if err == nil {
		return marshalResult(validateHardModeResponse{OK: true, Valid: true})
	}
	if viol, ok := err.(*HardModeViolation); ok {
		return marshalResult(validateHardModeResponse{
			OK:        true,
			Valid:     false,
			Violation: viol,
		})
	}
	return marshalError(err.Error())
}

// EvaluateQuordleJSON wraps EvaluateQuordle for JSON/WASM callers.
func EvaluateQuordleJSON(requestJSON string) string {
	var req evaluateQuordleRequest
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalError("invalid JSON request")
	}
	if len(req.Targets) != 4 {
		return marshalError("expected exactly 4 targets for quordle")
	}
	var targets4 [4]string
	copy(targets4[:], req.Targets)
	state, err := EvaluateQuordle(targets4, req.Guesses)
	if err != nil {
		return marshalError(err.Error())
	}
	return marshalResult(evaluateQuordleResponse{OK: true, State: state})
}

// VerifySessionJSON wraps VerifySession for JSON/WASM callers.
func VerifySessionJSON(requestJSON string) string {
	var req VerifySessionRequest
	if err := json.Unmarshal([]byte(requestJSON), &req); err != nil {
		return marshalError("invalid JSON request")
	}
	result, err := VerifySession(req)
	if err != nil {
		return marshalError(err.Error())
	}
	return marshalResult(verifySessionResponse{OK: true, Result: result})
}
