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

	bootA, err := authStore.BootstrapWithPassword(ctx, auth.BootstrapInput{
		HouseholdName: "Cedar Home",
		DisplayName:   "Sam",
		Email:         "sam@example.com",
		Password:      "cedar-pass-1234",
	}, "")
	if err != nil {
		t.Fatalf("BootstrapWithPassword failed: %v", err)
	}
	adultA := bootA.Profiles[0].ID

	child1, err := authStore.CreateChildProfile(ctx, bootA.Household.ID, auth.CreateProfileInput{Name: "Pip"})
	if err != nil {
		t.Fatalf("CreateChildProfile 1 failed: %v", err)
	}
	child2, err := authStore.CreateChildProfile(ctx, bootA.Household.ID, auth.CreateProfileInput{Name: "Kit"})
	if err != nil {
		t.Fatalf("CreateChildProfile 2 failed: %v", err)
	}

	// Household B for isolation check.
	_, rawInvite, err := authStore.CreateInvite(ctx, auth.SessionContext{
		User:      bootA.User,
		Household: bootA.Household,
	}, auth.CreateInviteInput{
		Mode:           auth.InviteModeNewHousehold,
		ExpiresInHours: 24,
	})
	if err != nil {
		t.Fatalf("CreateInvite failed: %v", err)
	}
	bootB, err := authStore.RegisterWithInvitePassword(ctx, auth.RegisterInviteInput{
		InviteToken:   rawInvite,
		HouseholdName: "Oak Home",
		DisplayName:   "Lee",
		Email:         "lee@example.com",
		Password:      "oak-pass-1234",
	})
	if err != nil {
		t.Fatalf("RegisterWithInvite failed: %v", err)
	}
	adultB := bootB.Profiles[0].ID

	// 1. Rejects non-dictionary and non-kid-friendly 4-letter words.
	if _, err := svc.CreateChallenge(ctx, bootA.Household.ID, CreateInput{
		ProfileID:  adultA,
		Mode:       "4-letter",
		SecretWord: "ZZZZ",
	}); !errors.Is(err, ErrInvalidWord) {
		t.Fatalf("expected ErrInvalidWord for ZZZZ, got %v", err)
	}
	if _, err := svc.CreateChallenge(ctx, bootA.Household.ID, CreateInput{
		ProfileID:  adultA,
		Mode:       "4-letter",
		SecretWord: "DAMN",
	}); !errors.Is(err, ErrInvalidWord) {
		t.Fatalf("expected ErrInvalidWord for non-kid-friendly 4-letter word, got %v", err)
	}

	// 2. Creator creates a Hard Mode 5-letter challenge.
	ch, err := svc.CreateChallenge(ctx, bootA.Household.ID, CreateInput{
		ProfileID:  adultA,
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
	if _, err := svc.SubmitGuess(ctx, bootA.Household.ID, ch.ID, SubmitGuessInput{
		ProfileID: adultA,
		Word:      "SLATE",
		ElapsedMs: 3_000,
	}); !errors.Is(err, ErrCreatorCannotPlay) {
		t.Fatalf("expected ErrCreatorCannotPlay, got %v", err)
	}

	// 4. Child 1 lists & gets challenge -> secretWord is hidden before completion.
	listC1, err := svc.ListChallenges(ctx, bootA.Household.ID, child1.ID)
	if err != nil || len(listC1) != 1 || listC1[0].SecretWord != "" {
		t.Fatalf("expected secretWord omitted for unfinished child1, got %+v err=%v", listC1, err)
	}
	detailC1, err := svc.GetChallenge(ctx, bootA.Household.ID, ch.ID, child1.ID)
	if err != nil || detailC1.SecretWord != "" {
		t.Fatalf("expected secretWord omitted on GetChallenge, got %+v err=%v", detailC1, err)
	}

	// 5. Child 1 submits guess 1 ("CHIME" -> C green at 0, E green at 4) -> still playing, secretWord hidden.
	after1, err := svc.SubmitGuess(ctx, bootA.Household.ID, ch.ID, SubmitGuessInput{
		ProfileID: child1.ID,
		Word:      "CHIME",
		ElapsedMs: 4_000,
	})
	if err != nil || after1.MyStatus != "playing" || after1.SecretWord != "" || len(after1.Rows) != 1 {
		t.Fatalf("unexpected after1: %+v err=%v", after1, err)
	}

	// 6. Hard Mode violation ("SLATE" omits locked C at 0).
	if _, err := svc.SubmitGuess(ctx, bootA.Household.ID, ch.ID, SubmitGuessInput{
		ProfileID: child1.ID,
		Word:      "SLATE",
		ElapsedMs: 6_000,
	}); !errors.Is(err, ErrHardModeViolation) {
		t.Fatalf("expected ErrHardModeViolation, got %v", err)
	}

	// 7. Child 1 wins on guess 2 -> secretWord revealed and results updated.
	won, err := svc.SubmitGuess(ctx, bootA.Household.ID, ch.ID, SubmitGuessInput{
		ProfileID: child1.ID,
		Word:      "CRANE",
		ElapsedMs: 9_500,
	})
	if err != nil || won.MyStatus != "won" || won.SecretWord != "CRANE" || len(won.Results) != 1 {
		t.Fatalf("unexpected win detail: %+v err=%v", won, err)
	}

	// 8. Child 2 loses after 6 non-winning guesses -> status=lost and secretWord revealed.
	ch2, err := svc.CreateChallenge(ctx, bootA.Household.ID, CreateInput{
		ProfileID:  adultA,
		Mode:       "5-letter",
		SecretWord: "APPLE",
		HardMode:   false,
	})
	if err != nil {
		t.Fatalf("CreateChallenge 2 failed: %v", err)
	}
	for i := 0; i < 6; i++ {
		res, err := svc.SubmitGuess(ctx, bootA.Household.ID, ch2.ID, SubmitGuessInput{
			ProfileID: child2.ID,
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

	// 9. Cross-household isolation returns ErrNotFound.
	if _, err := svc.GetChallenge(ctx, bootB.Household.ID, ch.ID, adultB); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound across households, got %v", err)
	}

	// 10. Non-creator child cannot archive; creator or household adult can.
	if err := svc.ArchiveChallenge(ctx, bootA.Household.ID, ch.ID, child1.ID); !errors.Is(err, ErrForbidden) {
		t.Fatalf("expected ErrForbidden when non-creator child archives, got %v", err)
	}
	if err := svc.ArchiveChallenge(ctx, bootA.Household.ID, ch.ID, adultA); err != nil {
		t.Fatalf("ArchiveChallenge by creator failed: %v", err)
	}
	remaining, err := svc.ListChallenges(ctx, bootA.Household.ID, adultA)
	if err != nil || len(remaining) != 1 || remaining[0].ID != ch2.ID {
		t.Fatalf("expected only ch2 remaining after archive, got %+v err=%v", remaining, err)
	}
}
