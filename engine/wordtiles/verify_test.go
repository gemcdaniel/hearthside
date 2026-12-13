package wordtiles

import (
	"encoding/json"
	"errors"
	"testing"
)

func TestVerifySession(t *testing.T) {
	t.Parallel()

	// Valid 5-letter Hard Mode win.
	res, err := VerifySession(VerifySessionRequest{
		Mode:     Mode5Letter,
		HardMode: true,
		Targets:  []string{"APPLE"},
		Guesses:  []string{"PLANT", "AMPLE", "APPLE"},
	})
	if err != nil {
		t.Fatalf("VerifySession valid hard mode failed: %v", err)
	}
	if !res.Won || res.Status != StatusWon || res.GuessCount != 3 || len(res.Boards) != 1 {
		t.Fatalf("unexpected VerifySession result: %+v", res)
	}

	// Invalid dictionary guess rejected.
	_, err = VerifySession(VerifySessionRequest{
		Mode:    Mode4Letter,
		Targets: []string{"BOOK"},
		Guesses: []string{"ZZZZ"},
	})
	if !errors.Is(err, ErrInvalidGuess) {
		t.Fatalf("expected ErrInvalidGuess, got %v", err)
	}

	// Hard Mode violation rejected with *HardModeViolation.
	_, err = VerifySession(VerifySessionRequest{
		Mode:     Mode5Letter,
		HardMode: true,
		Targets:  []string{"APPLE"},
		Guesses:  []string{"PAPAL", "STONE"},
	})
	var viol *HardModeViolation
	if !errors.As(err, &viol) {
		t.Fatalf("expected *HardModeViolation, got %v", err)
	}

	// Extra guess after win rejected.
	_, err = VerifySession(VerifySessionRequest{
		Mode:    Mode6Letter,
		Targets: []string{"GARDEN"},
		Guesses: []string{"CASTLE", "GARDEN", "PLANET"},
	})
	if !errors.Is(err, ErrExtraGuessesAfterWin) {
		t.Fatalf("expected ErrExtraGuessesAfterWin, got %v", err)
	}
}

func TestBridgeJSONRoundTrips(t *testing.T) {
	t.Parallel()

	dailyRaw := DailyPuzzleJSON(`{"date":"2026-12-13","mode":"4-letter"}`)
	var dailyResp struct {
		OK     bool   `json:"ok"`
		Puzzle Puzzle `json:"puzzle"`
	}
	if err := json.Unmarshal([]byte(dailyRaw), &dailyResp); err != nil || !dailyResp.OK || dailyResp.Puzzle.WordLength != 4 {
		t.Fatalf("DailyPuzzleJSON unexpected output=%s err=%v", dailyRaw, err)
	}

	practiceRaw := PracticePuzzleJSON(`{"seed":7,"mode":"quordle"}`)
	var pracResp struct {
		OK     bool   `json:"ok"`
		Puzzle Puzzle `json:"puzzle"`
	}
	if err := json.Unmarshal([]byte(practiceRaw), &pracResp); err != nil || !pracResp.OK || len(pracResp.Puzzle.Targets) != 4 {
		t.Fatalf("PracticePuzzleJSON unexpected output=%s err=%v", practiceRaw, err)
	}

	validRaw := IsValidGuessJSON(`{"length":5,"word":"crane"}`)
	var validResp struct {
		OK    bool `json:"ok"`
		Valid bool `json:"valid"`
	}
	if err := json.Unmarshal([]byte(validRaw), &validResp); err != nil || !validResp.OK || !validResp.Valid {
		t.Fatalf("IsValidGuessJSON unexpected output=%s err=%v", validRaw, err)
	}

	evalRaw := EvaluateGuessJSON(`{"target":"APPLE","guess":"PAPAL"}`)
	var evalResp struct {
		OK     bool        `json:"ok"`
		States []TileState `json:"states"`
	}
	if err := json.Unmarshal([]byte(evalRaw), &evalResp); err != nil || !evalResp.OK || len(evalResp.States) != 5 {
		t.Fatalf("EvaluateGuessJSON unexpected output=%s err=%v", evalRaw, err)
	}

	hmRaw := ValidateHardModeJSON(`{"history":[{"word":"KEBAB","states":["absent","present","correct","present","present"]}],"candidate":"BEADY"}`)
	var hmResp struct {
		OK        bool               `json:"ok"`
		Valid     bool               `json:"valid"`
		Violation *HardModeViolation `json:"violation"`
	}
	if err := json.Unmarshal([]byte(hmRaw), &hmResp); err != nil || !hmResp.OK || hmResp.Valid || hmResp.Violation == nil {
		t.Fatalf("ValidateHardModeJSON unexpected output=%s err=%v", hmRaw, err)
	}

	qRaw := EvaluateQuordleJSON(`{"targets":["CRANE","SLATE","HEART","CLOUD"],"guesses":["CRANE","SLATE","HEART","CLOUD"]}`)
	var qResp struct {
		OK    bool         `json:"ok"`
		State QuordleState `json:"state"`
	}
	if err := json.Unmarshal([]byte(qRaw), &qResp); err != nil || !qResp.OK || !qResp.State.Won {
		t.Fatalf("EvaluateQuordleJSON unexpected output=%s err=%v", qRaw, err)
	}

	vRaw := VerifySessionJSON(`{"mode":"5-letter","hardMode":false,"targets":["CRANE"],"guesses":["SLATE","CRANE"]}`)
	var vResp struct {
		OK     bool                `json:"ok"`
		Result VerifySessionResult `json:"result"`
	}
	if err := json.Unmarshal([]byte(vRaw), &vResp); err != nil || !vResp.OK || !vResp.Result.Won || vResp.Result.GuessCount != 2 {
		t.Fatalf("VerifySessionJSON unexpected output=%s err=%v", vRaw, err)
	}

	errRaw := EvaluateGuessJSON(`{bad json`)
	var errResp errorResponse
	if err := json.Unmarshal([]byte(errRaw), &errResp); err != nil || errResp.OK || errResp.Error == "" {
		t.Fatalf("expected JSON error response, got %s", errRaw)
	}

	qhRaw := ValidateQuordleHardModeJSON(`{"boards":[{"index":0,"rows":[{"word":"CHIME","states":["correct","absent","absent","absent","correct"]}],"solved":false}],"candidate":"CRANE"}`)
	var qhResp validateHardModeResponse
	if err := json.Unmarshal([]byte(qhRaw), &qhResp); err != nil || !qhResp.OK || !qhResp.Valid {
		t.Fatalf("ValidateQuordleHardModeJSON unexpected output=%s err=%v", qhRaw, err)
	}
}

func TestVerifySessionQuordleHardMode(t *testing.T) {
	t.Parallel()

	// Guess 1: CRANE solves board 0; board 1 (SLATE) gets A at 2, E at 4.
	// Guess 2: STOMP violates board 1's A/E clues when hardMode=true.
	_, err := VerifySession(VerifySessionRequest{
		Mode:     ModeQuordle,
		HardMode: true,
		Targets:  []string{"CRANE", "SLATE", "HEART", "CLOUD"},
		Guesses:  []string{"CRANE", "STOMP"},
	})
	var viol *HardModeViolation
	if !errors.As(err, &viol) {
		t.Fatalf("expected *HardModeViolation in Quordle Hard Mode, got %v", err)
	}

	// Valid Quordle Hard Mode win.
	res, err := VerifySession(VerifySessionRequest{
		Mode:     ModeQuordle,
		HardMode: true,
		Targets:  []string{"CRANE", "SLOTH", "BUMPY", "VIVID"},
		Guesses:  []string{"CRANE", "SLOTH", "BUMPY", "VIVID"},
	})
	if err != nil {
		t.Fatalf("expected valid Quordle Hard Mode session, got %v", err)
	}
	if !res.Won || !res.HardMode || res.GuessCount != 4 {
		t.Fatalf("unexpected Quordle Hard Mode result: %+v", res)
	}
}
