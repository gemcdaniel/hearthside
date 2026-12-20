package httpapi

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/gemcdaniel/hearthside/engine/sudoku"
	"github.com/gemcdaniel/hearthside/services/api/internal/leaderboards"
)

func TestLeaderboardHTTPFlowsAndUnifiedSummary(t *testing.T) {
	env := newTestAPIEnv(t, nil)

	// 1. Unauthenticated requests rejected with 401.
	for _, path := range []string{
		"/api/v1/leaderboards/daily?date=2026-12-20&difficulty=easy",
		"/api/v1/leaderboards/daily-summary?date=2026-12-20",
		"/api/v1/leaderboards/puzzles/puz-1",
	} {
		if rec := env.doJSON(t, http.MethodGet, path, nil, nil, nil); rec.Code != http.StatusUnauthorized {
			t.Fatalf("unauth GET %s = %d, want 401", path, rec.Code)
		}
	}

	adult, adultCookie := env.seedSession(t, "sub-adult", testAdminEmail, "Alex", "", true, false)
	child, childCookie := env.seedSession(t, "sub-child", "maya@family.example", "Maya", "", true, true)
	_, pendingCookie := env.seedSession(t, "sub-pending", "guest@example.com", "Guest", "", false, false)

	// Pending user rejected with 403 account_pending.
	if rec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?date=2026-12-20&difficulty=easy", nil, pendingCookie, nil); rec.Code != http.StatusForbidden {
		t.Fatalf("pending GET daily leaderboard = %d, want 403", rec.Code)
	}

	const dailyDate = "2026-12-20"
	dailySeed, err := sudoku.DailySeed(dailyDate, sudoku.DifficultyEasy, sudoku.EngineVersion)
	if err != nil {
		t.Fatalf("DailySeed: %v", err)
	}
	dailyGen, err := sudoku.GenerateWithOptions(dailySeed, sudoku.DifficultyEasy, sudoku.GenerateOptions{Symmetry: sudoku.SymmetryMixed})
	if err != nil {
		t.Fatalf("GenerateWithOptions: %v", err)
	}

	// Tampered solution -> 422.
	bad := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"gameId":       "sudoku",
		"puzzleId":     dailyGen.ID,
		"mode":         "daily",
		"dailyDate":    dailyDate,
		"solutionGrid": "111111111111111111111111111111111111111111111111111111111111111111111111111111111",
		"elapsedMs":    20000,
	}, adultCookie, nil)
	if bad.Code != http.StatusUnprocessableEntity {
		t.Fatalf("tampered submission = %d, want 422", bad.Code)
	}

	// Adult submits in 45s (1 hint); child submits in 45s (0 hints) -> child ranks #1.
	subA := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"gameId":       "sudoku",
		"puzzleId":     dailyGen.ID,
		"mode":         "daily",
		"dailyDate":    dailyDate,
		"solutionGrid": dailyGen.Solution,
		"elapsedMs":    45000,
		"hintsUsed":    1,
	}, adultCookie, nil)
	if subA.Code != http.StatusCreated {
		t.Fatalf("adult submit = %d (%s)", subA.Code, subA.Body.String())
	}

	subC := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"gameId":       "sudoku",
		"puzzleId":     dailyGen.ID,
		"mode":         "daily",
		"dailyDate":    dailyDate,
		"solutionGrid": dailyGen.Solution,
		"elapsedMs":    45000,
		"hintsUsed":    0,
	}, childCookie, nil)
	if subC.Code != http.StatusCreated {
		t.Fatalf("child submit = %d (%s)", subC.Code, subC.Body.String())
	}

	dailyRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?gameId=sudoku&date="+dailyDate+"&difficulty=easy", nil, adultCookie, nil)
	if dailyRec.Code != http.StatusOK {
		t.Fatalf("daily leaderboard = %d (%s)", dailyRec.Code, dailyRec.Body.String())
	}
	var dailyResp leaderboards.DailyLeaderboardResponse
	if err := json.NewDecoder(dailyRec.Body).Decode(&dailyResp); err != nil {
		t.Fatalf("decode daily leaderboard: %v", err)
	}
	if len(dailyResp.Entries) != 2 || dailyResp.Entries[0].UserID != child.ID || dailyResp.Entries[1].UserID != adult.ID {
		t.Fatalf("unexpected ranking order: %+v", dailyResp.Entries)
	}

	puzRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/puzzles/"+dailyGen.ID+"?gameId=sudoku", nil, adultCookie, nil)
	if puzRec.Code != http.StatusOK {
		t.Fatalf("puzzle leaderboard = %d", puzRec.Code)
	}

	// Both /daily-summary and backward-compat /household/daily-summary return the 2 approved users.
	for _, path := range []string{
		"/api/v1/leaderboards/daily-summary?gameId=sudoku&date=" + dailyDate,
		"/api/v1/leaderboards/household/daily-summary?gameId=sudoku&date=" + dailyDate,
	} {
		sumRec := env.doJSON(t, http.MethodGet, path, nil, adultCookie, nil)
		if sumRec.Code != http.StatusOK {
			t.Fatalf("GET %s = %d (%s)", path, sumRec.Code, sumRec.Body.String())
		}
		var sumResp leaderboards.DailySummaryResponse
		if err := json.NewDecoder(sumRec.Body).Decode(&sumResp); err != nil {
			t.Fatalf("decode summary %s: %v", path, err)
		}
		if len(sumResp.Users) != 2 {
			t.Fatalf("expected 2 approved users in summary (pending excluded), got %+v", sumResp.Users)
		}
	}
}
