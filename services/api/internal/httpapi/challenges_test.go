package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/challenges"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func TestFamilyChallengesHTTPFlows(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "challenges-http.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	t.Cleanup(func() {
		_ = database.Close()
	})
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate failed: %v", err)
	}

	var logBuf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logBuf, nil))
	now := time.Date(2026, 12, 13, 15, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }

	handler := NewHandler(Dependencies{
		DB:     database,
		Logger: logger,
		Config: config.Config{
			Addr:          config.DefaultAddr,
			PublicBaseURL: testPublicBaseURL,
			CookieSecure:  false,
		},
		Now: nowFn,
	})
	env := &testAPIEnv{
		handler: handler,
		now:     &now,
	}

	// 1. Unauthenticated requests reject with 401.
	unauth := env.doJSON(t, http.MethodGet, "/api/v1/challenges?profileId=p1", nil, nil, nil)
	if unauth.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated GET /challenges = %d, want 401", unauth.Code)
	}

	// 2. Bootstrap Household A + two children, plus Household B.
	bootA := env.doJSON(t, http.MethodPost, "/api/v1/auth/bootstrap", map[string]string{
		"householdName": "Cedar Home",
		"displayName":   "Robin",
		"email":         "robin-ch@example.com",
		"password":      "cedar-pass-123",
	}, nil, nil)
	if bootA.Code != http.StatusCreated {
		t.Fatalf("bootstrap A = %d", bootA.Code)
	}
	var resA auth.Result
	_ = json.NewDecoder(bootA.Body).Decode(&resA)
	cookieA := extractSessionCookie(t, bootA)
	adultA := resA.Profiles[0]

	child1Rec := env.doJSON(t, http.MethodPost, "/api/v1/household/profiles", map[string]string{"name": "Pip"}, cookieA, nil)
	var child1Resp struct {
		Profile auth.Profile `json:"profile"`
	}
	_ = json.NewDecoder(child1Rec.Body).Decode(&child1Resp)
	child1 := child1Resp.Profile

	child2Rec := env.doJSON(t, http.MethodPost, "/api/v1/household/profiles", map[string]string{"name": "Kit"}, cookieA, nil)
	var child2Resp struct {
		Profile auth.Profile `json:"profile"`
	}
	_ = json.NewDecoder(child2Rec.Body).Decode(&child2Resp)
	child2 := child2Resp.Profile

	invRec := env.doJSON(t, http.MethodPost, "/api/v1/invites", map[string]string{"mode": "new_household"}, cookieA, nil)
	var invResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(invRec.Body).Decode(&invResp)

	bootB := env.doJSON(t, http.MethodPost, "/api/v1/auth/register", map[string]string{
		"inviteToken":   invResp.Token,
		"householdName": "Oak Home",
		"displayName":   "Jordan",
		"email":         "jordan-ch@example.com",
		"password":      "oak-pass-123",
	}, nil, nil)
	var resB auth.Result
	_ = json.NewDecoder(bootB.Body).Decode(&resB)
	cookieB := extractSessionCookie(t, bootB)
	adultB := resB.Profiles[0]

	// 3. Dictionary validation: rejects ZZZZ and non-kid-friendly 4-letter word DAMN.
	badWord := env.doJSON(t, http.MethodPost, "/api/v1/challenges", map[string]any{
		"profileId":  adultA.ID,
		"mode":       "4-letter",
		"secretWord": "DAMN",
		"hardMode":   false,
	}, cookieA, nil)
	if badWord.Code != http.StatusBadRequest || !strings.Contains(badWord.Body.String(), `"invalid_word"`) {
		t.Fatalf("expected 400 invalid_word for DAMN, got %d (%s)", badWord.Code, badWord.Body.String())
	}

	// 4. Create valid Hard Mode 5-letter challenge.
	createRec := env.doJSON(t, http.MethodPost, "/api/v1/challenges", map[string]any{
		"profileId":  adultA.ID,
		"mode":       "5-letter",
		"secretWord": "CRANE",
		"hardMode":   true,
	}, cookieA, nil)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create challenge = %d (%s)", createRec.Code, createRec.Body.String())
	}
	var createPayload struct {
		Challenge challenges.ChallengeSummary `json:"challenge"`
	}
	_ = json.NewDecoder(createRec.Body).Decode(&createPayload)
	chID := createPayload.Challenge.ID

	// 5. Creator cannot play their own challenge.
	selfPlay := env.doJSON(t, http.MethodPost, "/api/v1/challenges/"+chID+"/guesses", map[string]any{
		"profileId": adultA.ID,
		"word":      "SLATE",
		"elapsedMs": 2000,
	}, cookieA, nil)
	if selfPlay.Code != http.StatusBadRequest || !strings.Contains(selfPlay.Body.String(), `"creator_cannot_play"`) {
		t.Fatalf("expected 400 creator_cannot_play, got %d (%s)", selfPlay.Code, selfPlay.Body.String())
	}

	// 6. Spoiler protection: list & get omit CRANE for child1 while playing.
	listC1 := env.doJSON(t, http.MethodGet, "/api/v1/challenges?profileId="+child1.ID, nil, cookieA, nil)
	if listC1.Code != http.StatusOK || strings.Contains(listC1.Body.String(), "CRANE") {
		t.Fatalf("secretWord leaked in list response: code=%d body=%s", listC1.Code, listC1.Body.String())
	}
	getC1 := env.doJSON(t, http.MethodGet, "/api/v1/challenges/"+chID+"?profileId="+child1.ID, nil, cookieA, nil)
	if getC1.Code != http.StatusOK || strings.Contains(getC1.Body.String(), "CRANE") {
		t.Fatalf("secretWord leaked in get response: code=%d body=%s", getC1.Code, getC1.Body.String())
	}

	// 7. Submit guess 1 ("CHIME") -> still playing, secretWord still omitted.
	g1 := env.doJSON(t, http.MethodPost, "/api/v1/challenges/"+chID+"/guesses", map[string]any{
		"profileId": child1.ID,
		"word":      "CHIME",
		"elapsedMs": 4500,
	}, cookieA, nil)
	if g1.Code != http.StatusOK || strings.Contains(g1.Body.String(), "CRANE") {
		t.Fatalf("secretWord leaked after non-winning guess: code=%d body=%s", g1.Code, g1.Body.String())
	}

	// 8. Hard Mode violation -> 400 hard_mode_violation.
	hmFail := env.doJSON(t, http.MethodPost, "/api/v1/challenges/"+chID+"/guesses", map[string]any{
		"profileId": child1.ID,
		"word":      "SLATE",
		"elapsedMs": 6000,
	}, cookieA, nil)
	if hmFail.Code != http.StatusBadRequest || !strings.Contains(hmFail.Body.String(), `"hard_mode_violation"`) {
		t.Fatalf("expected 400 hard_mode_violation, got %d (%s)", hmFail.Code, hmFail.Body.String())
	}

	// 9. Winning guess ("CRANE") -> reveals secretWord and records result.
	gWin := env.doJSON(t, http.MethodPost, "/api/v1/challenges/"+chID+"/guesses", map[string]any{
		"profileId": child1.ID,
		"word":      "CRANE",
		"elapsedMs": 9500,
	}, cookieA, nil)
	if gWin.Code != http.StatusOK {
		t.Fatalf("winning guess = %d (%s)", gWin.Code, gWin.Body.String())
	}
	var winPayload struct {
		Challenge challenges.ChallengeDetail `json:"challenge"`
	}
	_ = json.NewDecoder(gWin.Body).Decode(&winPayload)
	if winPayload.Challenge.MyStatus != "won" || winPayload.Challenge.SecretWord != "CRANE" || len(winPayload.Challenge.Results) != 1 {
		t.Fatalf("unexpected win payload: %+v", winPayload.Challenge)
	}

	// 10. Cross-household isolation -> 404.
	cross := env.doJSON(t, http.MethodGet, "/api/v1/challenges/"+chID+"?profileId="+adultB.ID, nil, cookieB, nil)
	if cross.Code != http.StatusNotFound {
		t.Fatalf("expected 404 across households, got %d", cross.Code)
	}

	// 11. Archive permissions: non-creator child2 gets 403; adultA gets 200.
	childArch := env.doJSON(t, http.MethodDelete, "/api/v1/challenges/"+chID+"?profileId="+child2.ID, nil, cookieA, nil)
	if childArch.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-creator child archive, got %d", childArch.Code)
	}
	adultArch := env.doJSON(t, http.MethodDelete, "/api/v1/challenges/"+chID+"?profileId="+adultA.ID, nil, cookieA, nil)
	if adultArch.Code != http.StatusOK {
		t.Fatalf("expected 200 for adult archive, got %d (%s)", adultArch.Code, adultArch.Body.String())
	}

	// 12. Verify logs contain zero PII and zero secretWord.
	logs := logBuf.String()
	for _, forbidden := range []string{"CRANE", "robin-ch@example.com", "jordan-ch@example.com"} {
		if strings.Contains(logs, forbidden) {
			t.Fatalf("log output leaked forbidden value %q: %s", forbidden, logs)
		}
	}
}
