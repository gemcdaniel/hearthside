package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/gemcdaniel/hearthside/services/api/internal/challenges"
)

func TestFamilyChallengesHTTPFlows(t *testing.T) {
	env := newTestAPIEnv(t, nil)

	// 1. Unauthenticated requests reject with 401.
	unauth := env.doJSON(t, http.MethodGet, "/api/v1/challenges", nil, nil, nil)
	if unauth.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated GET /challenges = %d, want 401", unauth.Code)
	}

	// 2. Seed approved admin + two child members.
	_, cookieA := env.seedSession(t, "sub-robin", testAdminEmail, "Robin", "", true, false)
	_, cookieC1 := env.seedSession(t, "sub-pip", "pip@family.example", "Pip", "", true, true)
	_, cookieC2 := env.seedSession(t, "sub-kit", "kit@family.example", "Kit", "", true, true)

	// 3. Dictionary validation: rejects non-kid-friendly 4-letter word DAMN.
	badWord := env.doJSON(t, http.MethodPost, "/api/v1/challenges", map[string]any{
		"mode":       "4-letter",
		"secretWord": "DAMN",
		"hardMode":   false,
	}, cookieA, nil)
	if badWord.Code != http.StatusBadRequest || !strings.Contains(badWord.Body.String(), `"invalid_word"`) {
		t.Fatalf("expected 400 invalid_word for DAMN, got %d (%s)", badWord.Code, badWord.Body.String())
	}

	// 4. Create valid Hard Mode 5-letter challenge.
	createRec := env.doJSON(t, http.MethodPost, "/api/v1/challenges", map[string]any{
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
		"word":      "SLATE",
		"elapsedMs": 2000,
	}, cookieA, nil)
	if selfPlay.Code != http.StatusBadRequest || !strings.Contains(selfPlay.Body.String(), `"creator_cannot_play"`) {
		t.Fatalf("expected 400 creator_cannot_play, got %d (%s)", selfPlay.Code, selfPlay.Body.String())
	}

	// 6. Spoiler protection: list & get omit CRANE for child1 while playing.
	listC1 := env.doJSON(t, http.MethodGet, "/api/v1/challenges", nil, cookieC1, nil)
	if listC1.Code != http.StatusOK || strings.Contains(listC1.Body.String(), "CRANE") {
		t.Fatalf("secretWord leaked in list response: code=%d body=%s", listC1.Code, listC1.Body.String())
	}
	getC1 := env.doJSON(t, http.MethodGet, "/api/v1/challenges/"+chID, nil, cookieC1, nil)
	if getC1.Code != http.StatusOK || strings.Contains(getC1.Body.String(), "CRANE") {
		t.Fatalf("secretWord leaked in get response: code=%d body=%s", getC1.Code, getC1.Body.String())
	}

	// 7. Guess 1 ("CHIME") -> still playing, secretWord still omitted.
	g1 := env.doJSON(t, http.MethodPost, "/api/v1/challenges/"+chID+"/guesses", map[string]any{
		"word":      "CHIME",
		"elapsedMs": 4500,
	}, cookieC1, nil)
	if g1.Code != http.StatusOK || strings.Contains(g1.Body.String(), "CRANE") {
		t.Fatalf("secretWord leaked after non-winning guess: code=%d body=%s", g1.Code, g1.Body.String())
	}

	// 8. Hard Mode violation -> 400 hard_mode_violation.
	hmFail := env.doJSON(t, http.MethodPost, "/api/v1/challenges/"+chID+"/guesses", map[string]any{
		"word":      "SLATE",
		"elapsedMs": 6000,
	}, cookieC1, nil)
	if hmFail.Code != http.StatusBadRequest || !strings.Contains(hmFail.Body.String(), `"hard_mode_violation"`) {
		t.Fatalf("expected 400 hard_mode_violation, got %d (%s)", hmFail.Code, hmFail.Body.String())
	}

	// 9. Winning guess ("CRANE") -> reveals secretWord and records result.
	gWin := env.doJSON(t, http.MethodPost, "/api/v1/challenges/"+chID+"/guesses", map[string]any{
		"word":      "CRANE",
		"elapsedMs": 9500,
	}, cookieC1, nil)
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

	// 10. Archive permissions: non-creator member gets 403; creator/admin gets 200.
	childArch := env.doJSON(t, http.MethodDelete, "/api/v1/challenges/"+chID, nil, cookieC2, nil)
	if childArch.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-creator member archive, got %d", childArch.Code)
	}
	adultArch := env.doJSON(t, http.MethodDelete, "/api/v1/challenges/"+chID, nil, cookieA, nil)
	if adultArch.Code != http.StatusOK {
		t.Fatalf("expected 200 for creator archive, got %d (%s)", adultArch.Code, adultArch.Body.String())
	}

	// 11. Verify logs contain zero PII and zero secretWord.
	logs := env.logBuf.String()
	for _, forbidden := range []string{"CRANE", testAdminEmail, "pip@family.example"} {
		if strings.Contains(logs, forbidden) {
			t.Fatalf("log output leaked forbidden value %q: %s", forbidden, logs)
		}
	}
}
