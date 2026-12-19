package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/engine/clearings"
	"github.com/gemcdaniel/hearthside/engine/crowns"
	"github.com/gemcdaniel/hearthside/engine/lettergrid"
	"github.com/gemcdaniel/hearthside/engine/nonograms"
	"github.com/gemcdaniel/hearthside/engine/sudoku"
	"github.com/gemcdaniel/hearthside/engine/wordsearch"
	"github.com/gemcdaniel/hearthside/engine/wordtiles"
	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
	"github.com/gemcdaniel/hearthside/services/api/internal/leaderboards"
	"github.com/gemcdaniel/hearthside/services/api/internal/puzzles"
)

func TestLeaderboardsAndNicknameHTTPFlows(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "lb-http.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	t.Cleanup(func() {
		_ = database.Close()
	})
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate failed: %v", err)
	}

	now := time.Date(2026, 11, 28, 14, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	cfg := config.Config{
		Addr:          config.DefaultAddr,
		PublicBaseURL: testPublicBaseURL,
		CookieSecure:  false,
	}
	handler := NewHandler(Dependencies{
		DB:     database,
		Config: cfg,
		Now:    nowFn,
	})
	env := &testAPIEnv{
		handler: handler,
		now:     &now,
	}

	// 1. Unauthenticated requests reject with 401.
	unauth := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?difficulty=easy", nil, nil, nil)
	if unauth.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated daily leaderboard = %d, want 401", unauth.Code)
	}

	// 2. Nickname validation rejects URLs, HTML, and >24 chars on bootstrap.
	badBoot := env.doJSON(t, http.MethodPost, "/api/v1/auth/bootstrap", map[string]string{
		"householdName": "Oakwood",
		"displayName":   "https://bad.com",
		"email":         "owner-a@example.com",
		"password":      "oakwood-pass-123",
	}, nil, nil)
	if badBoot.Code != http.StatusBadRequest || !strings.Contains(badBoot.Body.String(), `"invalid_nickname"`) {
		t.Fatalf("expected 400 invalid_nickname on bootstrap, got %d (%s)", badBoot.Code, badBoot.Body.String())
	}

	// Bootstrap Household A with valid nickname containing apostrophe & hyphen.
	bootA := env.doJSON(t, http.MethodPost, "/api/v1/auth/bootstrap", map[string]string{
		"householdName": "Oakwood Home",
		"displayName":   "  Mia   O'Connor-1  ",
		"email":         "mia@example.com",
		"password":      "oakwood-pass-123",
	}, nil, nil)
	if bootA.Code != http.StatusCreated {
		t.Fatalf("bootstrap A = %d (%s)", bootA.Code, bootA.Body.String())
	}
	var resA auth.Result
	if err := json.NewDecoder(bootA.Body).Decode(&resA); err != nil {
		t.Fatalf("decode bootstrap A: %v", err)
	}
	cookieA := extractSessionCookie(t, bootA)
	adultA := resA.Profiles[0]
	if adultA.Name != "Mia O'Connor-1" || adultA.IsChild || !adultA.FriendsVisible {
		t.Fatalf("unexpected adult A profile: %+v", adultA)
	}

	// 3. Create child profile: check nickname rejection & friendsVisible=false default.
	badChild := env.doJSON(t, http.MethodPost, "/api/v1/household/profiles", map[string]string{
		"name": "<script>Leo</script>",
	}, cookieA, nil)
	if badChild.Code != http.StatusBadRequest || !strings.Contains(badChild.Body.String(), `"invalid_nickname"`) {
		t.Fatalf("expected 400 invalid_nickname creating child, got %d (%s)", badChild.Code, badChild.Body.String())
	}

	tooLongChild := env.doJSON(t, http.MethodPost, "/api/v1/household/profiles", map[string]string{
		"name": "1234567890123456789012345",
	}, cookieA, nil)
	if tooLongChild.Code != http.StatusBadRequest || !strings.Contains(tooLongChild.Body.String(), `"invalid_nickname"`) {
		t.Fatalf("expected 400 invalid_nickname >24 chars, got %d (%s)", tooLongChild.Code, tooLongChild.Body.String())
	}

	childCreateRec := env.doJSON(t, http.MethodPost, "/api/v1/household/profiles", map[string]string{
		"name":        "Leo-Sam",
		"avatarId":    "fox",
		"accentColor": "amber",
	}, cookieA, nil)
	if childCreateRec.Code != http.StatusCreated {
		t.Fatalf("create child = %d (%s)", childCreateRec.Code, childCreateRec.Body.String())
	}
	var childWrap struct {
		Profile auth.Profile `json:"profile"`
	}
	if err := json.NewDecoder(childCreateRec.Body).Decode(&childWrap); err != nil {
		t.Fatalf("decode child profile: %v", err)
	}
	childA := childWrap.Profile
	if !childA.IsChild || childA.FriendsVisible {
		t.Fatalf("expected child profile IsChild=true FriendsVisible=false, got %+v", childA)
	}

	// Reject bad nickname on profile PATCH.
	badPatch := env.doJSON(t, http.MethodPatch, "/api/v1/household/profiles/"+childA.ID, map[string]any{
		"name": "Bad\nControl",
	}, cookieA, nil)
	if badPatch.Code != http.StatusBadRequest || !strings.Contains(badPatch.Body.String(), `"invalid_nickname"`) {
		t.Fatalf("expected 400 invalid_nickname on patch, got %d (%s)", badPatch.Code, badPatch.Body.String())
	}

	// 4. Create Household B via new_household invite.
	invRec := env.doJSON(t, http.MethodPost, "/api/v1/invites", map[string]string{
		"mode": "new_household",
	}, cookieA, nil)
	if invRec.Code != http.StatusCreated {
		t.Fatalf("create new_household invite = %d (%s)", invRec.Code, invRec.Body.String())
	}
	var invWrap struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(invRec.Body).Decode(&invWrap); err != nil {
		t.Fatalf("decode invite: %v", err)
	}

	regB := env.doJSON(t, http.MethodPost, "/api/v1/auth/register", map[string]string{
		"inviteToken":   invWrap.Token,
		"householdName": "Birch Home",
		"displayName":   "Noah",
		"email":         "noah@example.com",
		"password":      "birch-password-123",
	}, nil, nil)
	if regB.Code != http.StatusCreated {
		t.Fatalf("register B = %d (%s)", regB.Code, regB.Body.String())
	}
	var resB auth.Result
	if err := json.NewDecoder(regB.Body).Decode(&resB); err != nil {
		t.Fatalf("decode register B: %v", err)
	}
	cookieB := extractSessionCookie(t, regB)
	adultB := resB.Profiles[0]

	// 5. Fetch today's Daily Easy puzzle and insert a SQLite server bank puzzle.
	dailyDate := "2026-11-28"
	dailyRec := env.doJSON(t, http.MethodGet, "/api/v1/puzzles/daily?date="+dailyDate+"&difficulty=easy", nil, cookieA, nil)
	if dailyRec.Code != http.StatusOK {
		t.Fatalf("GET daily = %d (%s)", dailyRec.Code, dailyRec.Body.String())
	}
	var dailyPayload struct {
		Puzzle puzzles.Puzzle `json:"puzzle"`
	}
	if err := json.NewDecoder(dailyRec.Body).Decode(&dailyPayload); err != nil {
		t.Fatalf("decode daily puzzle: %v", err)
	}
	dailyEasy := dailyPayload.Puzzle

	// Insert a server-generated bank puzzle row directly into SQLite.
	bankRec, err := sudoku.Generate(1000011, sudoku.DifficultyHard)
	if err != nil {
		t.Fatalf("sudoku.Generate bank failed: %v", err)
	}
	techJSON, _ := json.Marshal(bankRec.TechniquesRequired)
	if _, err := database.ExecContext(ctx, `
		INSERT INTO puzzles (id, game_id, kind, difficulty, seed, engine_version, clues, solution, techniques_required, created_at)
		VALUES (?, 'sudoku', 'bank', ?, ?, ?, ?, ?, ?, ?)
	`, bankRec.ID, string(bankRec.Difficulty), int64(bankRec.Seed), bankRec.EngineVersion, bankRec.Clues, bankRec.Solution, string(techJSON), "2026-11-28T12:00:00.000Z"); err != nil {
		t.Fatalf("insert bank puzzle failed: %v", err)
	}

	// 6. Security & validation error cases:
	// CSRF cross-origin rejected (403)
	csrfRec := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":    adultA.ID,
		"gameId":       "sudoku",
		"puzzleId":     dailyEasy.ID,
		"mode":         "daily",
		"dailyDate":    dailyDate,
		"solutionGrid": dailyEasy.Solution,
		"elapsedMs":    20_000,
		"hintsUsed":    0,
	}, cookieA, map[string]string{"Origin": "https://evil.example"})
	if csrfRec.Code != http.StatusForbidden {
		t.Fatalf("cross-origin submit = %d, want 403", csrfRec.Code)
	}

	// Tampered solution -> 422
	badSol := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":    adultA.ID,
		"gameId":       "sudoku",
		"puzzleId":     dailyEasy.ID,
		"mode":         "daily",
		"dailyDate":    dailyDate,
		"solutionGrid": strings.Repeat("1", 81),
		"elapsedMs":    20_000,
		"hintsUsed":    0,
	}, cookieA, nil)
	if badSol.Code != http.StatusUnprocessableEntity {
		t.Fatalf("tampered solution = %d (%s), want 422", badSol.Code, badSol.Body.String())
	}

	// Unknown puzzleId -> 404
	unknownPuz := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":    adultA.ID,
		"gameId":       "sudoku",
		"puzzleId":     "hs-does-not-exist",
		"mode":         "standard",
		"solutionGrid": dailyEasy.Solution,
		"elapsedMs":    20_000,
		"hintsUsed":    0,
	}, cookieA, nil)
	if unknownPuz.Code != http.StatusNotFound {
		t.Fatalf("unknown puzzle = %d (%s), want 404", unknownPuz.Code, unknownPuz.Body.String())
	}

	// Out-of-bounds elapsedMs (<1000, >86400000) & negative hints -> 400
	boundCases := []struct {
		name      string
		elapsedMs int64
		hintsUsed int
	}{
		{"too_fast", 999, 0},
		{"too_slow", 86_400_001, 0},
		{"negative_hints", 10_000, -1},
	}
	for _, bc := range boundCases {
		rec := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
			"profileId":    adultA.ID,
			"gameId":       "sudoku",
			"puzzleId":     dailyEasy.ID,
			"mode":         "daily",
			"dailyDate":    dailyDate,
			"solutionGrid": dailyEasy.Solution,
			"elapsedMs":    bc.elapsedMs,
			"hintsUsed":    bc.hintsUsed,
		}, cookieA, nil)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("%s bounds check = %d (%s), want 400", bc.name, rec.Code, rec.Body.String())
		}
	}

	// Cross-household submission (Household B submitting for Household A profile) -> 404
	crossRec := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":    adultA.ID,
		"gameId":       "sudoku",
		"puzzleId":     dailyEasy.ID,
		"mode":         "daily",
		"dailyDate":    dailyDate,
		"solutionGrid": dailyEasy.Solution,
		"elapsedMs":    25_000,
		"hintsUsed":    0,
	}, cookieB, nil)
	if crossRec.Code != http.StatusNotFound {
		t.Fatalf("cross-household submit = %d (%s), want 404", crossRec.Code, crossRec.Body.String())
	}

	// 7. Verified submissions: Daily, Server Bank, and Bundled Starter Bank + first-completion lock.
	submitAdultA := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":    adultA.ID,
		"gameId":       "sudoku",
		"puzzleId":     dailyEasy.ID,
		"mode":         "daily",
		"dailyDate":    dailyDate,
		"solutionGrid": dailyEasy.Solution,
		"elapsedMs":    60_000,
		"hintsUsed":    2,
		"completedAt":  "2026-11-28T13:50:00Z",
	}, cookieA, nil)
	if submitAdultA.Code != http.StatusCreated {
		t.Fatalf("submitAdultA = %d (%s)", submitAdultA.Code, submitAdultA.Body.String())
	}

	// Duplicate faster submission returns 200 with created:false and keeps 60000ms / 2 hints.
	submitDup := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":    adultA.ID,
		"gameId":       "sudoku",
		"puzzleId":     dailyEasy.ID,
		"mode":         "daily",
		"dailyDate":    dailyDate,
		"solutionGrid": dailyEasy.Solution,
		"elapsedMs":    15_000,
		"hintsUsed":    0,
	}, cookieA, nil)
	if submitDup.Code != http.StatusOK {
		t.Fatalf("submitDup = %d, want 200", submitDup.Code)
	}
	var dupResp leaderboards.SubmitResultResponse
	if err := json.NewDecoder(submitDup.Body).Decode(&dupResp); err != nil {
		t.Fatalf("decode submitDup: %v", err)
	}
	if dupResp.Created || dupResp.Entry.ElapsedMs != 60_000 || dupResp.Entry.HintsUsed != 2 {
		t.Fatalf("expected locked canonical entry, got %+v", dupResp)
	}

	// Child A solves faster than Adult A (30_000ms, 0 hints).
	submitChildA := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":    childA.ID,
		"gameId":       "sudoku",
		"puzzleId":     dailyEasy.ID,
		"mode":         "daily",
		"dailyDate":    dailyDate,
		"solutionGrid": dailyEasy.Solution,
		"elapsedMs":    30_000,
		"hintsUsed":    0,
		"completedAt":  "2026-11-28T13:55:00Z",
	}, cookieA, nil)
	if submitChildA.Code != http.StatusCreated {
		t.Fatalf("submitChildA = %d (%s)", submitChildA.Code, submitChildA.Body.String())
	}

	// Adult B solves same elapsedMs (60_000ms) with fewer hints (1 < 2) -> ranks ahead of Adult A!
	submitAdultB := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":    adultB.ID,
		"gameId":       "sudoku",
		"puzzleId":     dailyEasy.ID,
		"mode":         "daily",
		"dailyDate":    dailyDate,
		"solutionGrid": dailyEasy.Solution,
		"elapsedMs":    60_000,
		"hintsUsed":    1,
		"completedAt":  "2026-11-28T13:59:00Z",
	}, cookieB, nil)
	if submitAdultB.Code != http.StatusCreated {
		t.Fatalf("submitAdultB = %d (%s)", submitAdultB.Code, submitAdultB.Body.String())
	}

	// Verify server bank submission + bundled starter-bank submission both succeed (201).
	submitBank := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":    adultB.ID,
		"gameId":       "sudoku",
		"puzzleId":     bankRec.ID,
		"mode":         "standard",
		"solutionGrid": bankRec.Solution,
		"elapsedMs":    95_000,
		"hintsUsed":    0,
	}, cookieB, nil)
	if submitBank.Code != http.StatusCreated {
		t.Fatalf("submitBank = %d (%s)", submitBank.Code, submitBank.Body.String())
	}

	starterPuzzle, found, err := sudoku.GenerateStarterBankPuzzle("hs-0.1.0-dev-easy-0000000000000001")
	if err != nil || !found {
		t.Fatalf("GenerateStarterBankPuzzle failed: found=%v err=%v", found, err)
	}
	submitStarter := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":    adultA.ID,
		"gameId":       "sudoku",
		"puzzleId":     starterPuzzle.ID,
		"mode":         "standard",
		"solutionGrid": starterPuzzle.Solution,
		"elapsedMs":    51_000,
		"hintsUsed":    0,
	}, cookieA, nil)
	if submitStarter.Code != http.StatusCreated {
		t.Fatalf("submitStarter = %d (%s)", submitStarter.Code, submitStarter.Body.String())
	}

	// Verify per-puzzle leaderboard for server bank puzzle.
	puzBoardRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/puzzles/"+bankRec.ID+"?scope=friends", nil, cookieA, nil)
	if puzBoardRec.Code != http.StatusOK {
		t.Fatalf("GET puzzle leaderboard = %d (%s)", puzBoardRec.Code, puzBoardRec.Body.String())
	}
	var puzBoard leaderboards.PuzzleLeaderboardResponse
	if err := json.NewDecoder(puzBoardRec.Body).Decode(&puzBoard); err != nil {
		t.Fatalf("decode puzzle leaderboard: %v", err)
	}
	if len(puzBoard.Entries) != 1 || puzBoard.Entries[0].ProfileID != adultB.ID || puzBoard.Entries[0].IsOwnHousehold {
		t.Fatalf("unexpected puzzle leaderboard entries: %+v", puzBoard.Entries)
	}

	// 8. Scope isolation: Household B household-scope sees only Noah; friends-scope excludes Child A while friendsVisible=false.
	hhBRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?date="+dailyDate+"&difficulty=easy&scope=household", nil, cookieB, nil)
	if hhBRec.Code != http.StatusOK {
		t.Fatalf("GET household B daily = %d", hhBRec.Code)
	}
	var hhBBoard leaderboards.DailyLeaderboardResponse
	if err := json.NewDecoder(hhBRec.Body).Decode(&hhBBoard); err != nil {
		t.Fatalf("decode hhBBoard: %v", err)
	}
	if len(hhBBoard.Entries) != 1 || hhBBoard.Entries[0].ProfileID != adultB.ID {
		t.Fatalf("expected only Adult B in household B scope, got %+v", hhBBoard.Entries)
	}

	friendsBeforeOptInRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?date="+dailyDate+"&difficulty=easy&scope=friends", nil, cookieB, nil)
	if friendsBeforeOptInRec.Code != http.StatusOK {
		t.Fatalf("GET friends daily = %d", friendsBeforeOptInRec.Code)
	}
	friendsRaw := friendsBeforeOptInRec.Body.String()
	if strings.Contains(friendsRaw, "mia@example.com") || strings.Contains(friendsRaw, "noah@example.com") || strings.Contains(friendsRaw, "userId") {
		t.Fatalf("leaderboard JSON leaked PII: %s", friendsRaw)
	}
	var friendsBefore leaderboards.DailyLeaderboardResponse
	if err := json.Unmarshal([]byte(friendsRaw), &friendsBefore); err != nil {
		t.Fatalf("decode friendsBefore: %v", err)
	}
	if len(friendsBefore.Entries) != 2 || friendsBefore.Entries[0].ProfileID != adultB.ID || friendsBefore.Entries[1].ProfileID != adultA.ID {
		t.Fatalf("expected [Adult B (60s, 1h), Adult A (60s, 2h)] excluding Child A, got %+v", friendsBefore.Entries)
	}

	// Parent opts Child A into friends visibility via PATCH.
	patchChild := env.doJSON(t, http.MethodPatch, "/api/v1/household/profiles/"+childA.ID, map[string]any{
		"friendsVisible": true,
	}, cookieA, nil)
	if patchChild.Code != http.StatusOK {
		t.Fatalf("PATCH child friendsVisible = %d (%s)", patchChild.Code, patchChild.Body.String())
	}

	friendsAfterRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?date="+dailyDate+"&difficulty=easy&scope=friends", nil, cookieB, nil)
	if friendsAfterRec.Code != http.StatusOK {
		t.Fatalf("GET friends after opt-in = %d", friendsAfterRec.Code)
	}
	var friendsAfter leaderboards.DailyLeaderboardResponse
	if err := json.NewDecoder(friendsAfterRec.Body).Decode(&friendsAfter); err != nil {
		t.Fatalf("decode friendsAfter: %v", err)
	}
	if len(friendsAfter.Entries) != 3 ||
		friendsAfter.Entries[0].ProfileID != childA.ID ||
		friendsAfter.Entries[1].ProfileID != adultB.ID ||
		friendsAfter.Entries[2].ProfileID != adultA.ID {
		t.Fatalf("expected [Child A, Adult B, Adult A], got %+v", friendsAfter.Entries)
	}

	// Verify noHintsOnly filters out hinted entries on household board.
	noHintsRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?date="+dailyDate+"&difficulty=easy&scope=household&noHintsOnly=true", nil, cookieA, nil)
	if noHintsRec.Code != http.StatusOK {
		t.Fatalf("GET noHintsOnly = %d", noHintsRec.Code)
	}
	var noHintsBoard leaderboards.DailyLeaderboardResponse
	if err := json.NewDecoder(noHintsRec.Body).Decode(&noHintsBoard); err != nil {
		t.Fatalf("decode noHintsBoard: %v", err)
	}
	if len(noHintsBoard.Entries) != 1 || noHintsBoard.Entries[0].ProfileID != childA.ID {
		t.Fatalf("expected only Child A in noHintsOnly, got %+v", noHintsBoard.Entries)
	}

	// 9. Household Daily Summary returns both solved & unsolved profiles across all 3 tiers.
	summaryRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/household/daily-summary?date="+dailyDate, nil, cookieA, nil)
	if summaryRec.Code != http.StatusOK {
		t.Fatalf("GET household daily summary = %d (%s)", summaryRec.Code, summaryRec.Body.String())
	}
	var summary leaderboards.HouseholdDailySummaryResponse
	if err := json.NewDecoder(summaryRec.Body).Decode(&summary); err != nil {
		t.Fatalf("decode summary: %v", err)
	}
	if summary.HouseholdName != "Oakwood Home" || len(summary.Profiles) != 2 {
		t.Fatalf("unexpected summary header/count: %+v", summary)
	}
	if summary.Profiles[0].ProfileID != adultA.ID || !summary.Profiles[0].Easy.Solved || summary.Profiles[0].Medium.Solved || summary.Profiles[0].Hard.Solved {
		t.Fatalf("unexpected adult summary: %+v", summary.Profiles[0])
	}
	if summary.Profiles[1].ProfileID != childA.ID || !summary.Profiles[1].Easy.Solved || !summary.Profiles[1].FriendsVisible || summary.Profiles[1].Medium.Solved {
		t.Fatalf("unexpected child summary: %+v", summary.Profiles[1])
	}
}

func TestWordtilesLeaderboardsHTTPFlows(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "wt-lb-http.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	t.Cleanup(func() {
		_ = database.Close()
	})
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate failed: %v", err)
	}

	now := time.Date(2026, 12, 13, 14, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	cfg := config.Config{
		Addr:          config.DefaultAddr,
		PublicBaseURL: testPublicBaseURL,
		CookieSecure:  false,
	}
	handler := NewHandler(Dependencies{
		DB:     database,
		Config: cfg,
		Now:    nowFn,
	})
	env := &testAPIEnv{
		handler: handler,
		now:     &now,
	}

	// Bootstrap Household A + Child A.
	bootA := env.doJSON(t, http.MethodPost, "/api/v1/auth/bootstrap", map[string]string{
		"householdName": "Cedar Home",
		"displayName":   "Robin",
		"email":         "robin@example.com",
		"password":      "cedar-pass-123",
	}, nil, nil)
	if bootA.Code != http.StatusCreated {
		t.Fatalf("bootstrap A = %d", bootA.Code)
	}
	var resA auth.Result
	_ = json.NewDecoder(bootA.Body).Decode(&resA)
	cookieA := extractSessionCookie(t, bootA)
	adultA := resA.Profiles[0]

	childRec := env.doJSON(t, http.MethodPost, "/api/v1/household/profiles", map[string]string{
		"name": "pip",
	}, cookieA, nil)
	if childRec.Code != http.StatusCreated {
		t.Fatalf("create child = %d", childRec.Code)
	}
	var childResp struct {
		Profile auth.Profile `json:"profile"`
	}
	_ = json.NewDecoder(childRec.Body).Decode(&childResp)
	childA := childResp.Profile

	// Invite & bootstrap Household B.
	inviteRec := env.doJSON(t, http.MethodPost, "/api/v1/invites", map[string]string{
		"mode": "new_household",
	}, cookieA, nil)
	if inviteRec.Code != http.StatusCreated {
		t.Fatalf("create invite = %d", inviteRec.Code)
	}
	var inviteResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(inviteRec.Body).Decode(&inviteResp)

	bootB := env.doJSON(t, http.MethodPost, "/api/v1/auth/register", map[string]string{
		"inviteToken":   inviteResp.Token,
		"householdName": "Birch Home",
		"displayName":   "Jordan",
		"email":         "jordan@example.com",
		"password":      "birch-pass-123",
	}, nil, nil)
	if bootB.Code != http.StatusCreated {
		t.Fatalf("register B = %d", bootB.Code)
	}
	var resB auth.Result
	_ = json.NewDecoder(bootB.Body).Decode(&resB)
	cookieB := extractSessionCookie(t, bootB)
	adultB := resB.Profiles[0]

	dailyDate := "2026-12-13"
	wt5, err := wordtiles.DailyPuzzle(dailyDate, wordtiles.Mode5Letter)
	if err != nil {
		t.Fatalf("DailyPuzzle(5-letter) failed: %v", err)
	}
	wtQ, err := wordtiles.DailyPuzzle(dailyDate, wordtiles.ModeQuordle)
	if err != nil {
		t.Fatalf("DailyPuzzle(quordle) failed: %v", err)
	}

	// Tampered non-dictionary guess rejects with 422.
	badSub := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultA.ID,
		"gameId":     "wordtiles",
		"puzzleId":   wt5.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "5-letter",
		"guesses":    []string{"ZZZZZ"},
		"elapsedMs":  15_000,
	}, cookieA, nil)
	if badSub.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for tampered wordtiles submission, got %d (%s)", badSub.Code, badSub.Body.String())
	}

	// Adult A solves 5-letter in 2 guesses (20s, non-Hard).
	firstGuess := "CRANE"
	if wt5.Targets[0] == "CRANE" {
		firstGuess = "SLATE"
	}
	subA := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultA.ID,
		"gameId":     "wordtiles",
		"puzzleId":   wt5.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "5-letter",
		"guesses":    []string{firstGuess, wt5.Targets[0]},
		"hardMode":   false,
		"elapsedMs":  20_000,
	}, cookieA, nil)
	if subA.Code != http.StatusCreated {
		t.Fatalf("submit A = %d (%s)", subA.Code, subA.Body.String())
	}

	// Child A solves 5-letter in 1 guess (35s, Hard Mode ON) -> friendsVisible=false initially.
	subChild := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  childA.ID,
		"gameId":     "wordtiles",
		"puzzleId":   wt5.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "5-letter",
		"guesses":    []string{wt5.Targets[0]},
		"hardMode":   true,
		"elapsedMs":  35_000,
	}, cookieA, nil)
	if subChild.Code != http.StatusCreated {
		t.Fatalf("submit child = %d (%s)", subChild.Code, subChild.Body.String())
	}

	// Adult B solves 5-letter in 2 guesses (12s, Hard Mode ON) -> beats Adult A on tiebreak time, ties behind Child A's 1 guess.
	subB := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultB.ID,
		"gameId":     "wordtiles",
		"puzzleId":   wt5.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "5-letter",
		"guesses":    []string{firstGuess, wt5.Targets[0]},
		"hardMode":   true,
		"elapsedMs":  12_000,
	}, cookieB, nil)
	if subB.Code != http.StatusCreated {
		t.Fatalf("submit B = %d (%s)", subB.Code, subB.Body.String())
	}

	// Friends board hides Child A until friendsVisible=true, ranks Adult B (2 guesses, 12s) ahead of Adult A (2 guesses, 20s).
	friendsRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?gameId=wordtiles&date="+dailyDate+"&difficulty=5-letter&scope=friends", nil, cookieB, nil)
	if friendsRec.Code != http.StatusOK {
		t.Fatalf("GET wordtiles friends = %d (%s)", friendsRec.Code, friendsRec.Body.String())
	}
	var friendsBoard leaderboards.DailyLeaderboardResponse
	_ = json.NewDecoder(friendsRec.Body).Decode(&friendsBoard)
	if len(friendsBoard.Entries) != 2 || friendsBoard.Entries[0].ProfileID != adultB.ID || friendsBoard.Entries[1].ProfileID != adultA.ID {
		t.Fatalf("unexpected wordtiles friends ranking: %+v", friendsBoard.Entries)
	}
	if strings.Contains(friendsRec.Body.String(), "robin@example.com") || strings.Contains(friendsRec.Body.String(), "jordan@example.com") {
		t.Fatalf("leaderboard response leaked email PII")
	}

	// hardModeOnly=true filters out Adult A on Friends board.
	hmFriendsRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?gameId=wordtiles&date="+dailyDate+"&difficulty=5-letter&scope=friends&hardModeOnly=true", nil, cookieB, nil)
	if hmFriendsRec.Code != http.StatusOK {
		t.Fatalf("GET wordtiles friends hardModeOnly = %d", hmFriendsRec.Code)
	}
	var hmFriends leaderboards.DailyLeaderboardResponse
	_ = json.NewDecoder(hmFriendsRec.Body).Decode(&hmFriends)
	if len(hmFriends.Entries) != 1 || hmFriends.Entries[0].ProfileID != adultB.ID {
		t.Fatalf("expected only Adult B in hardModeOnly friends board, got %+v", hmFriends.Entries)
	}

	// Quordle submission & Household daily summary.
	subQ := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultA.ID,
		"gameId":     "wordtiles",
		"puzzleId":   wtQ.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "quordle",
		"guesses":    wtQ.Targets,
		"hardMode":   false,
		"elapsedMs":  44_000,
	}, cookieA, nil)
	if subQ.Code != http.StatusCreated {
		t.Fatalf("submit quordle = %d (%s)", subQ.Code, subQ.Body.String())
	}

	summaryRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/household/daily-summary?gameId=wordtiles&date="+dailyDate, nil, cookieA, nil)
	if summaryRec.Code != http.StatusOK {
		t.Fatalf("GET wordtiles daily summary = %d (%s)", summaryRec.Code, summaryRec.Body.String())
	}
	var summary leaderboards.HouseholdDailySummaryResponse
	_ = json.NewDecoder(summaryRec.Body).Decode(&summary)
	if summary.GameID != "wordtiles" || len(summary.Profiles) != 2 {
		t.Fatalf("unexpected wordtiles summary: %+v", summary)
	}
	if !summary.Profiles[0].Tiers["quordle"].Solved || *summary.Profiles[0].Tiers["quordle"].MaxGuesses != 9 {
		t.Fatalf("expected adult quordle tier solved, got %+v", summary.Profiles[0].Tiers["quordle"])
	}
}

func TestWordsearchLeaderboardsHTTPEndToEnd(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "ws-lb-http.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	t.Cleanup(func() {
		_ = database.Close()
	})
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate failed: %v", err)
	}

	now := time.Date(2026, 12, 13, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	cfg := config.Config{
		DBPath:        ":memory:",
		Addr:          config.DefaultAddr,
		PublicBaseURL: testPublicBaseURL,
		CookieSecure:  false,
	}
	handler := NewHandler(Dependencies{
		DB:     database,
		Config: cfg,
		Now:    nowFn,
	})
	env := &testAPIEnv{
		handler: handler,
		now:     &now,
	}

	bootA := env.doJSON(t, http.MethodPost, "/api/v1/auth/bootstrap", map[string]string{
		"householdName": "House A",
		"displayName":   "Alex",
		"email":         "ws-a@example.com",
		"password":      "CorrectHorseBattery9!",
	}, nil, nil)
	if bootA.Code != http.StatusCreated {
		t.Fatalf("bootstrap A = %d (%s)", bootA.Code, bootA.Body.String())
	}
	var resA auth.Result
	_ = json.NewDecoder(bootA.Body).Decode(&resA)
	cookieA := extractSessionCookie(t, bootA)
	adultA := resA.Profiles[0]

	invRec := env.doJSON(t, http.MethodPost, "/api/v1/invites", map[string]any{
		"mode": "new_household",
	}, cookieA, nil)
	if invRec.Code != http.StatusCreated {
		t.Fatalf("create invite = %d (%s)", invRec.Code, invRec.Body.String())
	}
	var invResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(invRec.Body).Decode(&invResp)

	regB := env.doJSON(t, http.MethodPost, "/api/v1/auth/register", map[string]any{
		"inviteToken":   invResp.Token,
		"email":         "ws-b@example.com",
		"password":      "CorrectHorseBattery9!",
		"householdName": "House B",
		"displayName":   "Blair",
	}, nil, nil)
	if regB.Code != http.StatusCreated {
		t.Fatalf("register B = %d (%s)", regB.Code, regB.Body.String())
	}
	cookieB := extractSessionCookie(t, regB)
	var resB auth.Result
	_ = json.NewDecoder(regB.Body).Decode(&resB)
	adultB := resB.Profiles[0]

	dailyDate := "2026-12-13"
	wsDaily, err := wordsearch.DailyPuzzle(dailyDate, wordsearch.DifficultyEasy)
	if err != nil {
		t.Fatalf("wordsearch.DailyPuzzle failed: %v", err)
	}
	foundSelections := make([]map[string]any, len(wsDaily.Placements))
	for i, pl := range wsDaily.Placements {
		foundSelections[i] = map[string]any{
			"startRow": pl.Start.Row,
			"startCol": pl.Start.Col,
			"endRow":   pl.End.Row,
			"endCol":   pl.End.Col,
		}
	}

	// Tampered submission returns 422.
	tamperRec := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":       adultA.ID,
		"gameId":          "wordsearch",
		"puzzleId":        wsDaily.ID,
		"mode":            "daily",
		"dailyDate":       dailyDate,
		"difficulty":      "easy",
		"foundSelections": foundSelections[:1],
		"elapsedMs":       18_000,
	}, cookieA, nil)
	if tamperRec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for incomplete wordsearch selections, got %d (%s)", tamperRec.Code, tamperRec.Body.String())
	}

	// Adult A solves in 48s; Adult B solves faster in 33s.
	subA := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":       adultA.ID,
		"gameId":          "wordsearch",
		"puzzleId":        wsDaily.ID,
		"mode":            "daily",
		"dailyDate":       dailyDate,
		"difficulty":      "easy",
		"foundSelections": foundSelections,
		"elapsedMs":       48_000,
	}, cookieA, nil)
	if subA.Code != http.StatusCreated {
		t.Fatalf("submit A = %d (%s)", subA.Code, subA.Body.String())
	}

	subB := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":       adultB.ID,
		"gameId":          "wordsearch",
		"puzzleId":        wsDaily.ID,
		"mode":            "daily",
		"dailyDate":       dailyDate,
		"difficulty":      "easy",
		"foundSelections": foundSelections,
		"elapsedMs":       33_000,
	}, cookieB, nil)
	if subB.Code != http.StatusCreated {
		t.Fatalf("submit B = %d (%s)", subB.Code, subB.Body.String())
	}

	friendsRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?gameId=wordsearch&date="+dailyDate+"&difficulty=easy&scope=friends", nil, cookieA, nil)
	if friendsRec.Code != http.StatusOK {
		t.Fatalf("GET wordsearch friends = %d", friendsRec.Code)
	}
	var friendsBoard leaderboards.DailyLeaderboardResponse
	_ = json.NewDecoder(friendsRec.Body).Decode(&friendsBoard)
	if len(friendsBoard.Entries) != 2 || friendsBoard.Entries[0].ProfileID != adultB.ID || friendsBoard.Entries[1].ProfileID != adultA.ID {
		t.Fatalf("expected [Blair (33s), Alex (48s)], got %+v", friendsBoard.Entries)
	}
	if strings.Contains(friendsRec.Body.String(), "ws-a@example.com") || strings.Contains(friendsRec.Body.String(), "ws-b@example.com") {
		t.Fatalf("leaderboard response leaked email PII")
	}

	summaryRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/household/daily-summary?gameId=wordsearch&date="+dailyDate, nil, cookieA, nil)
	if summaryRec.Code != http.StatusOK {
		t.Fatalf("GET wordsearch daily summary = %d (%s)", summaryRec.Code, summaryRec.Body.String())
	}
	var summary leaderboards.HouseholdDailySummaryResponse
	_ = json.NewDecoder(summaryRec.Body).Decode(&summary)
	if summary.GameID != "wordsearch" || len(summary.Profiles) != 1 || !summary.Profiles[0].Easy.Solved || *summary.Profiles[0].Easy.ElapsedMs != 48_000 {
		t.Fatalf("unexpected wordsearch summary: %+v", summary)
	}
}

func TestLettergridLeaderboardsHTTPFlows(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "lg-lb-http.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	defer func() {
		_ = database.Close()
	}()
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate failed: %v", err)
	}

	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	cfg := config.Config{
		DBPath:        ":memory:",
		Addr:          config.DefaultAddr,
		PublicBaseURL: testPublicBaseURL,
		CookieSecure:  false,
	}
	handler := NewHandler(Dependencies{
		DB:     database,
		Config: cfg,
		Now:    nowFn,
	})
	env := &testAPIEnv{
		handler: handler,
		now:     &now,
	}

	bootA := env.doJSON(t, http.MethodPost, "/api/v1/auth/bootstrap", map[string]string{
		"householdName": "House A",
		"displayName":   "Alex",
		"email":         "lg-a@example.com",
		"password":      "CorrectHorseBattery9!",
	}, nil, nil)
	if bootA.Code != http.StatusCreated {
		t.Fatalf("bootstrap A = %d (%s)", bootA.Code, bootA.Body.String())
	}
	var resA auth.Result
	_ = json.NewDecoder(bootA.Body).Decode(&resA)
	cookieA := extractSessionCookie(t, bootA)
	adultA := resA.Profiles[0]

	invRec := env.doJSON(t, http.MethodPost, "/api/v1/invites", map[string]any{
		"mode": "new_household",
	}, cookieA, nil)
	if invRec.Code != http.StatusCreated {
		t.Fatalf("create invite = %d (%s)", invRec.Code, invRec.Body.String())
	}
	var invResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(invRec.Body).Decode(&invResp)

	regB := env.doJSON(t, http.MethodPost, "/api/v1/auth/register", map[string]any{
		"inviteToken":   invResp.Token,
		"householdName": "House B",
		"email":         "lg-b@example.com",
		"password":      "CorrectHorseBattery9!",
		"displayName":   "Blair",
	}, nil, nil)
	if regB.Code != http.StatusCreated {
		t.Fatalf("register B = %d (%s)", regB.Code, regB.Body.String())
	}
	cookieB := extractSessionCookie(t, regB)
	var resB auth.Result
	_ = json.NewDecoder(regB.Body).Decode(&resB)
	adultB := resB.Profiles[0]

	dailyDate := "2026-12-19"
	lgDaily, err := lettergrid.DailyPuzzle(dailyDate, lettergrid.DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle failed: %v", err)
	}
	solved := lettergrid.SolveBoard(lgDaily)
	if len(solved) < 4 {
		t.Fatalf("expected >= 4 words, got %d", len(solved))
	}

	toPayload := func(words []lettergrid.SolvedWord) []map[string]any {
		out := make([]map[string]any, len(words))
		for i, w := range words {
			path := make([]map[string]int, len(w.Path))
			for j, c := range w.Path {
				path[j] = map[string]int{"row": c.Row, "col": c.Col}
			}
			out[i] = map[string]any{"word": w.Word, "path": path}
		}
		return out
	}

	// Tampered submission -> 422.
	badRec := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultA.ID,
		"gameId":     "lettergrid",
		"puzzleId":   lgDaily.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "easy",
		"submissions": []map[string]any{
			{"word": "NOPE", "path": []map[string]int{{"row": 0, "col": 0}, {"row": 0, "col": 3}}},
		},
		"elapsedMs": 120_000,
	}, cookieA, nil)
	if badRec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for tampered lettergrid submission, got %d (%s)", badRec.Code, badRec.Body.String())
	}

	subA := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":   adultA.ID,
		"gameId":      "lettergrid",
		"puzzleId":    lgDaily.ID,
		"mode":        "daily",
		"dailyDate":   dailyDate,
		"difficulty":  "easy",
		"submissions": toPayload(solved[:2]),
		"elapsedMs":   120_000,
	}, cookieA, nil)
	if subA.Code != http.StatusCreated {
		t.Fatalf("submit A = %d (%s)", subA.Code, subA.Body.String())
	}

	subB := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":   adultB.ID,
		"gameId":      "lettergrid",
		"puzzleId":    lgDaily.ID,
		"mode":        "daily",
		"dailyDate":   dailyDate,
		"difficulty":  "easy",
		"submissions": toPayload(solved[:4]),
		"elapsedMs":   120_000,
	}, cookieB, nil)
	if subB.Code != http.StatusCreated {
		t.Fatalf("submit B = %d (%s)", subB.Code, subB.Body.String())
	}

	friendsRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?gameId=lettergrid&date="+dailyDate+"&difficulty=easy&scope=friends", nil, cookieA, nil)
	if friendsRec.Code != http.StatusOK {
		t.Fatalf("GET lettergrid friends = %d", friendsRec.Code)
	}
	var friendsBoard leaderboards.DailyLeaderboardResponse
	_ = json.NewDecoder(friendsRec.Body).Decode(&friendsBoard)
	if len(friendsBoard.Entries) != 2 || friendsBoard.Entries[0].ProfileID != adultB.ID || friendsBoard.Entries[1].ProfileID != adultA.ID {
		t.Fatalf("expected [Blair (4 words), Alex (2 words)], got %+v", friendsBoard.Entries)
	}
	if strings.Contains(friendsRec.Body.String(), "lg-a@example.com") || strings.Contains(friendsRec.Body.String(), "lg-b@example.com") {
		t.Fatalf("leaderboard response leaked email PII")
	}

	summaryRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/household/daily-summary?gameId=lettergrid&date="+dailyDate, nil, cookieA, nil)
	if summaryRec.Code != http.StatusOK {
		t.Fatalf("GET lettergrid daily summary = %d (%s)", summaryRec.Code, summaryRec.Body.String())
	}
	var summary leaderboards.HouseholdDailySummaryResponse
	_ = json.NewDecoder(summaryRec.Body).Decode(&summary)
	if summary.GameID != "lettergrid" || len(summary.Profiles) != 1 || !summary.Profiles[0].Easy.Solved || summary.Profiles[0].Easy.WordsFound == nil || *summary.Profiles[0].Easy.WordsFound != 2 {
		t.Fatalf("unexpected lettergrid summary: %+v", summary)
	}
}

func TestNonogramsLeaderboardsHTTPFlows(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "lb-nonograms-http.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	defer func() {
		_ = database.Close()
	}()
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate failed: %v", err)
	}

	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	cfg := config.Config{
		DBPath:        ":memory:",
		Addr:          config.DefaultAddr,
		PublicBaseURL: testPublicBaseURL,
		CookieSecure:  false,
	}
	handler := NewHandler(Dependencies{
		DB:     database,
		Config: cfg,
		Now:    nowFn,
	})
	env := &testAPIEnv{
		handler: handler,
		now:     &now,
	}

	bootA := env.doJSON(t, http.MethodPost, "/api/v1/auth/bootstrap", map[string]string{
		"householdName": "House A",
		"email":         "ng-a@example.com",
		"password":      "CorrectHorseBattery9!",
		"displayName":   "Alex",
	}, nil, nil)
	if bootA.Code != http.StatusCreated {
		t.Fatalf("bootstrap A = %d (%s)", bootA.Code, bootA.Body.String())
	}
	cookieA := extractSessionCookie(t, bootA)
	var resA auth.Result
	_ = json.NewDecoder(bootA.Body).Decode(&resA)
	adultA := resA.Profiles[0]

	invRec := env.doJSON(t, http.MethodPost, "/api/v1/invites", map[string]any{
		"mode": "new_household",
	}, cookieA, nil)
	if invRec.Code != http.StatusCreated {
		t.Fatalf("create invite = %d (%s)", invRec.Code, invRec.Body.String())
	}
	var invResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(invRec.Body).Decode(&invResp)

	regB := env.doJSON(t, http.MethodPost, "/api/v1/auth/register", map[string]any{
		"inviteToken":   invResp.Token,
		"householdName": "House B",
		"email":         "ng-b@example.com",
		"password":      "CorrectHorseBattery9!",
		"displayName":   "Blair",
	}, nil, nil)
	if regB.Code != http.StatusCreated {
		t.Fatalf("register B = %d (%s)", regB.Code, regB.Body.String())
	}
	cookieB := extractSessionCookie(t, regB)
	var resB auth.Result
	_ = json.NewDecoder(regB.Body).Decode(&resB)
	adultB := resB.Profiles[0]

	dailyDate := "2026-12-19"
	ngDaily, err := nonograms.DailyPuzzle(dailyDate, nonograms.DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle(nonograms) failed: %v", err)
	}

	tampered := append([]bool(nil), ngDaily.Solution...)
	tampered[0] = !tampered[0]

	badRec := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultA.ID,
		"gameId":     "nonograms",
		"puzzleId":   ngDaily.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "easy",
		"grid":       tampered,
		"elapsedMs":  30_000,
	}, cookieA, nil)
	if badRec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for tampered nonograms submission, got %d (%s)", badRec.Code, badRec.Body.String())
	}

	subA := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultA.ID,
		"gameId":     "nonograms",
		"puzzleId":   ngDaily.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "easy",
		"grid":       ngDaily.Solution,
		"elapsedMs":  55_000,
	}, cookieA, nil)
	if subA.Code != http.StatusCreated {
		t.Fatalf("submit A = %d (%s)", subA.Code, subA.Body.String())
	}

	subB := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultB.ID,
		"gameId":     "nonograms",
		"puzzleId":   ngDaily.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "easy",
		"grid":       ngDaily.Solution,
		"elapsedMs":  32_000,
	}, cookieB, nil)
	if subB.Code != http.StatusCreated {
		t.Fatalf("submit B = %d (%s)", subB.Code, subB.Body.String())
	}

	friendsRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?gameId=nonograms&date="+dailyDate+"&difficulty=easy&scope=friends", nil, cookieA, nil)
	if friendsRec.Code != http.StatusOK {
		t.Fatalf("GET nonograms friends = %d", friendsRec.Code)
	}
	var friendsBoard leaderboards.DailyLeaderboardResponse
	_ = json.NewDecoder(friendsRec.Body).Decode(&friendsBoard)
	if len(friendsBoard.Entries) != 2 || friendsBoard.Entries[0].ProfileID != adultB.ID || friendsBoard.Entries[1].ProfileID != adultA.ID {
		t.Fatalf("expected [Blair (32s), Alex (55s)], got %+v", friendsBoard.Entries)
	}

	summaryRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/household/daily-summary?gameId=nonograms&date="+dailyDate, nil, cookieA, nil)
	if summaryRec.Code != http.StatusOK {
		t.Fatalf("GET nonograms daily summary = %d (%s)", summaryRec.Code, summaryRec.Body.String())
	}
	var summary leaderboards.HouseholdDailySummaryResponse
	_ = json.NewDecoder(summaryRec.Body).Decode(&summary)
	if summary.GameID != "nonograms" || len(summary.Profiles) != 1 || !summary.Profiles[0].Easy.Solved {
		t.Fatalf("unexpected nonograms summary: %+v", summary)
	}
}

func TestClearingsLeaderboardsHTTPFlows(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "cl-lb-http.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	defer func() {
		_ = database.Close()
	}()
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate failed: %v", err)
	}

	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	cfg := config.Config{
		DBPath:        ":memory:",
		Addr:          config.DefaultAddr,
		PublicBaseURL: testPublicBaseURL,
		CookieSecure:  false,
	}
	handler := NewHandler(Dependencies{
		DB:     database,
		Config: cfg,
		Now:    nowFn,
	})
	env := &testAPIEnv{
		handler: handler,
		now:     &now,
	}

	bootA := env.doJSON(t, http.MethodPost, "/api/v1/auth/bootstrap", map[string]string{
		"householdName": "House A",
		"displayName":   "Alex",
		"email":         "cl-a@example.com",
		"password":      "CorrectHorseBattery9!",
	}, nil, nil)
	if bootA.Code != http.StatusCreated {
		t.Fatalf("bootstrap A = %d (%s)", bootA.Code, bootA.Body.String())
	}
	var resA auth.Result
	_ = json.NewDecoder(bootA.Body).Decode(&resA)
	cookieA := extractSessionCookie(t, bootA)
	adultA := resA.Profiles[0]

	invRec := env.doJSON(t, http.MethodPost, "/api/v1/invites", map[string]any{
		"mode": "new_household",
	}, cookieA, nil)
	if invRec.Code != http.StatusCreated {
		t.Fatalf("create invite = %d (%s)", invRec.Code, invRec.Body.String())
	}
	var invResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(invRec.Body).Decode(&invResp)

	regB := env.doJSON(t, http.MethodPost, "/api/v1/auth/register", map[string]any{
		"inviteToken":   invResp.Token,
		"householdName": "House B",
		"email":         "cl-b@example.com",
		"password":      "CorrectHorseBattery9!",
		"displayName":   "Blair",
	}, nil, nil)
	if regB.Code != http.StatusCreated {
		t.Fatalf("register B = %d (%s)", regB.Code, regB.Body.String())
	}
	cookieB := extractSessionCookie(t, regB)
	var resB auth.Result
	_ = json.NewDecoder(regB.Body).Decode(&resB)
	adultB := resB.Profiles[0]

	dailyDate := "2026-12-19"
	clDaily, err := clearings.DailyPuzzle(dailyDate, clearings.DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle failed: %v", err)
	}
	safeRevealed := make([]bool, len(clDaily.Mines))
	for i, isMine := range clDaily.Mines {
		safeRevealed[i] = !isMine
	}

	// Incomplete reveal -> 422.
	badRec := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultA.ID,
		"gameId":     "clearings",
		"puzzleId":   clDaily.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "easy",
		"revealed":   make([]bool, len(safeRevealed)),
		"elapsedMs":  30_000,
	}, cookieA, nil)
	if badRec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for incomplete clearings submission, got %d (%s)", badRec.Code, badRec.Body.String())
	}

	subA := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultA.ID,
		"gameId":     "clearings",
		"puzzleId":   clDaily.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "easy",
		"revealed":   safeRevealed,
		"elapsedMs":  55_000,
	}, cookieA, nil)
	if subA.Code != http.StatusCreated {
		t.Fatalf("submit A = %d (%s)", subA.Code, subA.Body.String())
	}

	subB := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultB.ID,
		"gameId":     "clearings",
		"puzzleId":   clDaily.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "easy",
		"revealed":   safeRevealed,
		"elapsedMs":  32_000,
	}, cookieB, nil)
	if subB.Code != http.StatusCreated {
		t.Fatalf("submit B = %d (%s)", subB.Code, subB.Body.String())
	}

	friendsRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?gameId=clearings&date="+dailyDate+"&difficulty=easy&scope=friends", nil, cookieA, nil)
	if friendsRec.Code != http.StatusOK {
		t.Fatalf("GET clearings friends = %d", friendsRec.Code)
	}
	var friendsBoard leaderboards.DailyLeaderboardResponse
	_ = json.NewDecoder(friendsRec.Body).Decode(&friendsBoard)
	if len(friendsBoard.Entries) != 2 || friendsBoard.Entries[0].ProfileID != adultB.ID || friendsBoard.Entries[1].ProfileID != adultA.ID {
		t.Fatalf("expected [Blair (32s), Alex (55s)], got %+v", friendsBoard.Entries)
	}

	summaryRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/household/daily-summary?gameId=clearings&date="+dailyDate, nil, cookieA, nil)
	if summaryRec.Code != http.StatusOK {
		t.Fatalf("GET clearings daily summary = %d (%s)", summaryRec.Code, summaryRec.Body.String())
	}
	var summary leaderboards.HouseholdDailySummaryResponse
	_ = json.NewDecoder(summaryRec.Body).Decode(&summary)
	if summary.GameID != "clearings" || len(summary.Profiles) != 1 || !summary.Profiles[0].Easy.Solved {
		t.Fatalf("unexpected clearings summary: %+v", summary)
	}
}

func TestCrownsLeaderboardsHTTPFlows(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "cr-lb-http.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	defer func() {
		_ = database.Close()
	}()
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate failed: %v", err)
	}

	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	cfg := config.Config{
		DBPath:        ":memory:",
		Addr:          config.DefaultAddr,
		PublicBaseURL: testPublicBaseURL,
		CookieSecure:  false,
	}
	handler := NewHandler(Dependencies{
		DB:     database,
		Config: cfg,
		Now:    nowFn,
	})
	env := &testAPIEnv{
		handler: handler,
		now:     &now,
	}

	bootA := env.doJSON(t, http.MethodPost, "/api/v1/auth/bootstrap", map[string]string{
		"householdName": "House A",
		"displayName":   "Alex",
		"email":         "cr-a@example.com",
		"password":      "CorrectHorseBattery9!",
	}, nil, nil)
	if bootA.Code != http.StatusCreated {
		t.Fatalf("bootstrap A = %d (%s)", bootA.Code, bootA.Body.String())
	}
	var resA auth.Result
	_ = json.NewDecoder(bootA.Body).Decode(&resA)
	cookieA := extractSessionCookie(t, bootA)
	adultA := resA.Profiles[0]

	invRec := env.doJSON(t, http.MethodPost, "/api/v1/invites", map[string]any{
		"mode": "new_household",
	}, cookieA, nil)
	if invRec.Code != http.StatusCreated {
		t.Fatalf("create invite = %d (%s)", invRec.Code, invRec.Body.String())
	}
	var invResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(invRec.Body).Decode(&invResp)

	regB := env.doJSON(t, http.MethodPost, "/api/v1/auth/register", map[string]any{
		"inviteToken":   invResp.Token,
		"householdName": "House B",
		"email":         "cr-b@example.com",
		"password":      "CorrectHorseBattery9!",
		"displayName":   "Blair",
	}, nil, nil)
	if regB.Code != http.StatusCreated {
		t.Fatalf("register B = %d (%s)", regB.Code, regB.Body.String())
	}
	cookieB := extractSessionCookie(t, regB)
	var resB auth.Result
	_ = json.NewDecoder(regB.Body).Decode(&resB)
	adultB := resB.Profiles[0]

	dailyDate := "2026-12-19"
	crDaily, err := crowns.DailyPuzzle(dailyDate, crowns.DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle failed: %v", err)
	}
	validCrowns := make([]bool, crDaily.Size*crDaily.Size)
	for r, c := range crDaily.Solution {
		validCrowns[r*crDaily.Size+c] = true
	}

	// Incomplete crowns -> 422.
	badRec := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultA.ID,
		"gameId":     "crowns",
		"puzzleId":   crDaily.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "easy",
		"crowns":     make([]bool, len(validCrowns)),
		"elapsedMs":  30_000,
	}, cookieA, nil)
	if badRec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for incomplete crowns submission, got %d (%s)", badRec.Code, badRec.Body.String())
	}

	subA := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultA.ID,
		"gameId":     "crowns",
		"puzzleId":   crDaily.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "easy",
		"crowns":     validCrowns,
		"elapsedMs":  55_000,
	}, cookieA, nil)
	if subA.Code != http.StatusCreated {
		t.Fatalf("submit A = %d (%s)", subA.Code, subA.Body.String())
	}

	subB := env.doJSON(t, http.MethodPost, "/api/v1/leaderboards/submissions", map[string]any{
		"profileId":  adultB.ID,
		"gameId":     "crowns",
		"puzzleId":   crDaily.ID,
		"mode":       "daily",
		"dailyDate":  dailyDate,
		"difficulty": "easy",
		"crowns":     validCrowns,
		"elapsedMs":  32_000,
	}, cookieB, nil)
	if subB.Code != http.StatusCreated {
		t.Fatalf("submit B = %d (%s)", subB.Code, subB.Body.String())
	}

	friendsRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/daily?gameId=crowns&date="+dailyDate+"&difficulty=easy&scope=friends", nil, cookieA, nil)
	if friendsRec.Code != http.StatusOK {
		t.Fatalf("GET crowns friends = %d", friendsRec.Code)
	}
	var friendsBoard leaderboards.DailyLeaderboardResponse
	_ = json.NewDecoder(friendsRec.Body).Decode(&friendsBoard)
	if len(friendsBoard.Entries) != 2 || friendsBoard.Entries[0].ProfileID != adultB.ID || friendsBoard.Entries[1].ProfileID != adultA.ID {
		t.Fatalf("expected [Blair (32s), Alex (55s)], got %+v", friendsBoard.Entries)
	}

	summaryRec := env.doJSON(t, http.MethodGet, "/api/v1/leaderboards/household/daily-summary?gameId=crowns&date="+dailyDate, nil, cookieA, nil)
	if summaryRec.Code != http.StatusOK {
		t.Fatalf("GET crowns daily summary = %d (%s)", summaryRec.Code, summaryRec.Body.String())
	}
	var summary leaderboards.HouseholdDailySummaryResponse
	_ = json.NewDecoder(summaryRec.Body).Decode(&summary)
	if summary.GameID != "crowns" || len(summary.Profiles) != 1 || !summary.Profiles[0].Easy.Solved {
		t.Fatalf("unexpected crowns summary: %+v", summary)
	}
}
