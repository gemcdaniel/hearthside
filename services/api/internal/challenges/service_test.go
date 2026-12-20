package challenges

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func openChallengeTestEnv(t *testing.T) (*auth.Store, *Service, *time.Time) {
	t.Helper()
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "challenges.db"))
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
	return auth.NewStore(database, nowFn), NewService(database, nowFn), &now
}

func TestChallengeLifecycleValidationAndSpoilers(t *testing.T) {
	ctx := context.Background()
	authStore, svc, _ := openChallengeTestEnv(t)
	const adminEmail = "sam@example.com"

	adminRes, err := authStore.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject:       "sub-sam",
		Email:         adminEmail,
		EmailVerified: true,
		DisplayName:   "Sam",
	}, adminEmail, "ua")
	if err != nil {
		t.Fatalf("admin login failed: %v", err)
	}
	adultA := adminRes.User.ID

	if _, err := authStore.UpsertPreapprovedEmail(ctx, "pip@example.com", true, adultA); err != nil {
		t.Fatalf("preapprove pip: %v", err)
	}
	if _, err := authStore.UpsertPreapprovedEmail(ctx, "kit@example.com", true, adultA); err != nil {
		t.Fatalf("preapprove kit: %v", err)
	}
	child1Res, err := authStore.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject:       "sub-pip",
		Email:         "pip@example.com",
		EmailVerified: true,
		DisplayName:   "Pip",
	}, adminEmail, "ua")
	if err != nil {
		t.Fatalf("child1 login: %v", err)
	}
	child2Res, err := authStore.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject:       "sub-kit",
		Email:         "kit@example.com",
		EmailVerified: true,
		DisplayName:   "Kit",
	}, adminEmail, "ua")
	if err != nil {
		t.Fatalf("child2 login: %v", err)
	}
	pendingRes, err := authStore.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject:       "sub-pending",
		Email:         "guest@example.com",
		EmailVerified: true,
		DisplayName:   "Guest",
	}, adminEmail, "ua")
	if err != nil {
		t.Fatalf("pending login: %v", err)
	}

	child1 := child1Res.User.ID
	child2 := child2Res.User.ID

	// 1. Rejects non-dictionary and non-kid-friendly 4-letter words.
	if _, err := svc.CreateChallenge(ctx, adultA, CreateInput{
		Mode:       "4-letter",
		SecretWord: "ZZZZ",
	}); !errors.Is(err, ErrInvalidWord) {
		t.Fatalf("expected ErrInvalidWord for ZZZZ, got %v", err)
	}
	if _, err := svc.CreateChallenge(ctx, adultA, CreateInput{
		Mode:       "4-letter",
		SecretWord: "DAMN",
	}); !errors.Is(err, ErrInvalidWord) {
		t.Fatalf("expected ErrInvalidWord for non-kid-friendly 4-letter word, got %v", err)
	}

	// 2. Creator creates a Hard Mode 5-letter challenge.
	ch, err := svc.CreateChallenge(ctx, adultA, CreateInput{
		Mode:       "5-letter",
		SecretWord: "crane",
		HardMode:   true,
	})
	if err != nil {
		t.Fatalf("CreateChallenge failed: %v", err)
	}
	if ch.SecretWord != "CRANE" || !ch.HardMode {
		t.Fatalf("unexpected created challenge: %+v", ch)
	}

	// 3. Creator cannot play their own challenge.
	if _, err := svc.SubmitGuess(ctx, adultA, ch.ID, SubmitGuessInput{
		Word:      "SLATE",
		ElapsedMs: 3_000,
	}); !errors.Is(err, ErrCreatorCannotPlay) {
		t.Fatalf("expected ErrCreatorCannotPlay, got %v", err)
	}

	// 4. Pending user cannot access challenges.
	if _, err := svc.GetChallenge(ctx, pendingRes.User.ID, ch.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound for pending user, got %v", err)
	}

	// 5. Child 1 lists & gets challenge -> secretWord is hidden before completion.
	listC1, err := svc.ListChallenges(ctx, child1)
	if err != nil || len(listC1) != 1 || listC1[0].SecretWord != "" {
		t.Fatalf("expected secretWord omitted for unfinished child1, got %+v err=%v", listC1, err)
	}
	detailC1, err := svc.GetChallenge(ctx, child1, ch.ID)
	if err != nil || detailC1.SecretWord != "" {
		t.Fatalf("expected secretWord omitted on GetChallenge, got %+v err=%v", detailC1, err)
	}

	// 6. Child 1 submits guess 1 ("CHIME" -> C green at 0, E green at 4) -> still playing, secretWord hidden.
	after1, err := svc.SubmitGuess(ctx, child1, ch.ID, SubmitGuessInput{
		Word:      "CHIME",
		ElapsedMs: 4_000,
	})
	if err != nil || after1.MyStatus != "playing" || after1.SecretWord != "" || len(after1.Rows) != 1 {
		t.Fatalf("unexpected after1: %+v err=%v", after1, err)
	}

	// 7. Hard Mode violation ("SLATE" omits locked C at 0).
	if _, err := svc.SubmitGuess(ctx, child1, ch.ID, SubmitGuessInput{
		Word:      "SLATE",
		ElapsedMs: 6_000,
	}); !errors.Is(err, ErrHardModeViolation) {
		t.Fatalf("expected ErrHardModeViolation, got %v", err)
	}

	// 8. Child 1 wins on guess 2 -> secretWord revealed and results updated.
	won, err := svc.SubmitGuess(ctx, child1, ch.ID, SubmitGuessInput{
		Word:      "CRANE",
		ElapsedMs: 9_500,
	})
	if err != nil || won.MyStatus != "won" || won.SecretWord != "CRANE" || len(won.Results) != 1 {
		t.Fatalf("unexpected win detail: %+v err=%v", won, err)
	}

	// 9. Child 2 loses after 6 non-winning guesses -> status=lost and secretWord revealed.
	ch2, err := svc.CreateChallenge(ctx, adultA, CreateInput{
		Mode:       "5-letter",
		SecretWord: "APPLE",
		HardMode:   false,
	})
	if err != nil {
		t.Fatalf("CreateChallenge 2 failed: %v", err)
	}
	for i := 0; i < 6; i++ {
		res, err := svc.SubmitGuess(ctx, child2, ch2.ID, SubmitGuessInput{
			Word:      "STOMP",
			ElapsedMs: int64((i + 1) * 1000),
		})
		if err != nil {
			t.Fatalf("guess %d failed: %v", i+1, err)
		}
		if i < 5 && (res.MyStatus != "playing" || res.SecretWord != "") {
			t.Fatalf("expected playing/hidden at guess %d, got %+v", i+1, res)
		}
		if i == 5 && (res.MyStatus != "lost" || res.SecretWord != "APPLE") {
			t.Fatalf("expected lost/revealed at guess 6, got %+v", res)
		}
	}

	// 10. Non-creator member cannot archive; creator or admin can.
	if err := svc.ArchiveChallenge(ctx, child1, ch.ID); !errors.Is(err, ErrForbidden) {
		t.Fatalf("expected ErrForbidden when non-creator member archives, got %v", err)
	}
	if err := svc.ArchiveChallenge(ctx, adultA, ch.ID); err != nil {
		t.Fatalf("ArchiveChallenge by creator failed: %v", err)
	}
	remaining, err := svc.ListChallenges(ctx, adultA)
	if err != nil || len(remaining) != 1 || remaining[0].ID != ch2.ID {
		t.Fatalf("expected only ch2 remaining after archive, got %+v err=%v", remaining, err)
	}
}
