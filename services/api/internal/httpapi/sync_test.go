package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	cloudsync "github.com/gemcdaniel/hearthside/services/api/internal/sync"
)

func TestCloudSyncHTTPFlowsAndSecurity(t *testing.T) {
	env := newTestAPIEnv(t, nil)
	_, cookieA := env.seedSession(t, "sub-a", testAdminEmail, "Parent A", "", true, false)

	// 1. All 4 sync routes reject unauthenticated requests with 401.
	unauthCases := []struct {
		method string
		path   string
		body   any
	}{
		{http.MethodGet, "/api/v1/sync/me", nil},
		{http.MethodPut, "/api/v1/sync/me/saves/sudoku/easy", map[string]any{"schemaVersion": 1}},
		{http.MethodPost, "/api/v1/sync/me/records/batch", map[string]any{"records": []any{}}},
		{http.MethodPut, "/api/v1/sync/me/preferences", map[string]any{"theme": "clean-minimal", "mode": "light", "gameplay": map[string]any{}, "updatedAt": "2026-12-20T15:00:00Z"}},
	}
	for _, tc := range unauthCases {
		rec := env.doJSON(t, tc.method, tc.path, tc.body, nil, nil)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("unauth %s %s = %d, want 401", tc.method, tc.path, rec.Code)
		}
	}

	// 2. CSRF protection blocks cross-origin mutating sync requests.
	csrfRec := env.doJSON(t, http.MethodPut, "/api/v1/sync/me/preferences", map[string]any{
		"theme":     "clean-minimal",
		"mode":      "light",
		"gameplay":  map[string]any{},
		"updatedAt": "2026-12-20T15:00:00Z",
	}, cookieA, map[string]string{"Origin": "https://evil.example"})
	if csrfRec.Code != http.StatusForbidden {
		t.Fatalf("cross-origin PUT preferences = %d, want 403", csrfRec.Code)
	}

	// 3. Fast-forward save revisions (0 -> 1 -> 2), including colon-delimited daily slot.
	dailySlot := "daily:2026-12-20:easy"
	save1Rec := env.doJSON(t, http.MethodPut, "/api/v1/sync/me/saves/sudoku/"+dailySlot, map[string]any{
		"schemaVersion":   1,
		"baseRevision":    0,
		"puzzleId":        "daily-puz-1",
		"elapsedMs":       11000,
		"filledCells":     12,
		"payload":         map[string]any{"board": "initial"},
		"clientUpdatedAt": "2026-12-20T15:00:00Z",
	}, cookieA, nil)
	if save1Rec.Code != http.StatusOK {
		t.Fatalf("save 1 = %d (%s)", save1Rec.Code, save1Rec.Body.String())
	}
	var save1Resp cloudsync.UpsertSaveResult
	if err := json.NewDecoder(save1Rec.Body).Decode(&save1Resp); err != nil {
		t.Fatalf("decode save1: %v", err)
	}
	if save1Resp.Save.Revision != 1 || save1Resp.Resolution != cloudsync.ResolutionApplied {
		t.Fatalf("unexpected save1Resp: %+v", save1Resp)
	}

	*env.now = env.now.Add(10 * time.Second)
	save2Rec := env.doJSON(t, http.MethodPut, "/api/v1/sync/me/saves/sudoku/"+dailySlot, map[string]any{
		"schemaVersion":   1,
		"baseRevision":    1,
		"puzzleId":        "daily-puz-1",
		"elapsedMs":       22000,
		"filledCells":     24,
		"payload":         map[string]any{"board": "midgame"},
		"clientUpdatedAt": "2026-12-20T15:00:10Z",
	}, cookieA, nil)
	if save2Rec.Code != http.StatusOK {
		t.Fatalf("save 2 = %d (%s)", save2Rec.Code, save2Rec.Body.String())
	}

	// 4. Payload exceeding 256 KiB returns 413.
	bigRec := env.doJSON(t, http.MethodPut, "/api/v1/sync/me/saves/sudoku/medium", map[string]any{
		"schemaVersion":   1,
		"baseRevision":    0,
		"puzzleId":        "puz-big",
		"payload":         map[string]string{"pad": strings.Repeat("x", cloudsync.MaxSavePayloadBytes+100)},
		"clientUpdatedAt": "2026-12-20T15:00:12Z",
	}, cookieA, nil)
	if bigRec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized save = %d, want 413", bigRec.Code)
	}

	// 5. Active divergence returns 409 Conflict with serverSave.
	conflictRec := env.doJSON(t, http.MethodPut, "/api/v1/sync/me/saves/sudoku/"+dailySlot, map[string]any{
		"schemaVersion":   1,
		"baseRevision":    1,
		"puzzleId":        "daily-puz-1",
		"completed":       false,
		"elapsedMs":       19000,
		"filledCells":     20,
		"payload":         map[string]any{"board": "diverged"},
		"clientUpdatedAt": "2026-12-20T15:00:15Z",
	}, cookieA, nil)
	if conflictRec.Code != http.StatusConflict {
		t.Fatalf("conflict = %d, want 409", conflictRec.Code)
	}

	// 6. Records batch & preferences LWW + audio exclusion.
	*env.now = env.now.Add(10 * time.Second)
	recBatch1 := env.doJSON(t, http.MethodPost, "/api/v1/sync/me/records/batch", map[string]any{
		"records": []map[string]any{
			{
				"gameId":      "sudoku",
				"puzzleId":    "hs-rec-1",
				"difficulty":  "medium",
				"mode":        "standard",
				"status":      "completed",
				"elapsedMs":   62000,
				"hintsUsed":   1,
				"startedAt":   "2026-12-20T14:58:00Z",
				"completedAt": "2026-12-20T14:59:10Z",
			},
		},
	}, cookieA, nil)
	if recBatch1.Code != http.StatusOK {
		t.Fatalf("records batch 1 = %d (%s)", recBatch1.Code, recBatch1.Body.String())
	}

	prefRec := env.doJSON(t, http.MethodPut, "/api/v1/sync/me/preferences", map[string]any{
		"theme": "warm-hearthside",
		"mode":  "dark",
		"gameplay": map[string]any{
			"sudoku":   map[string]any{"flagDuplicateConflicts": true},
			"sfxMuted": true,
		},
		"updatedAt": "2026-12-20T15:00:50Z",
	}, cookieA, nil)
	if prefRec.Code != http.StatusOK {
		t.Fatalf("pref new = %d (%s)", prefRec.Code, prefRec.Body.String())
	}
	if strings.Contains(prefRec.Body.String(), "sfxMuted") {
		t.Fatalf("expected audio key stripped, got %s", prefRec.Body.String())
	}

	// 7. Full pull returns saved state; another user sees their own empty sync state.
	pullA := env.doJSON(t, http.MethodGet, "/api/v1/sync/me", nil, cookieA, nil)
	if pullA.Code != http.StatusOK {
		t.Fatalf("pullA = %d", pullA.Code)
	}
	var snapA cloudsync.PullSnapshot
	if err := json.NewDecoder(pullA.Body).Decode(&snapA); err != nil {
		t.Fatalf("decode snapA: %v", err)
	}
	if len(snapA.Saves) != 1 || len(snapA.Records) != 1 || snapA.Preferences == nil {
		t.Fatalf("unexpected snapA: %+v", snapA)
	}

	_, cookieB := env.seedSession(t, "sub-b", "bob@family.example", "Bob", "", true, false)
	pullB := env.doJSON(t, http.MethodGet, "/api/v1/sync/me", nil, cookieB, nil)
	var snapB cloudsync.PullSnapshot
	if err := json.NewDecoder(pullB.Body).Decode(&snapB); err != nil {
		t.Fatalf("decode snapB: %v", err)
	}
	if len(snapB.Saves) != 0 || len(snapB.Records) != 0 || snapB.Preferences != nil {
		t.Fatalf("expected isolated empty snapB, got %+v", snapB)
	}
}
