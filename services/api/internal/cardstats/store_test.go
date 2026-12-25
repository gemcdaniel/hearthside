package cardstats

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func TestCardStatsPersistenceIdempotencyAndLeaderboard(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "cardstats.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	now := time.Date(2026, 12, 25, 18, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	authStore := auth.NewStore(database, nowFn)

	alice, err := authStore.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject:       "sub-alice",
		Email:         "alice@family.example",
		EmailVerified: true,
		DisplayName:   "Alice",
	}, "alice@family.example", "ua")
	if err != nil {
		t.Fatalf("alice login: %v", err)
	}
	_, _ = authStore.UpsertPreapprovedEmail(ctx, "bob@family.example", false, alice.User.ID)
	bob, err := authStore.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject:       "sub-bob",
		Email:         "bob@family.example",
		EmailVerified: true,
		DisplayName:   "Bob",
	}, "alice@family.example", "ua")
	if err != nil {
		t.Fatalf("bob login: %v", err)
	}

	store := NewStore(database, nowFn)

	// Record a Hearts win with moonShot highlight for Alice.
	r1, err := store.RecordMatch(ctx, RecordInput{
		MatchID:    "solo-hearts-1",
		UserID:     alice.User.ID,
		GameID:     "hearts",
		Won:        true,
		Highlights: map[string]int{"moonShots": 1},
	})
	if err != nil || !r1.Recorded || r1.Duplicate {
		t.Fatalf("expected recorded=true dup=false, got %+v err=%v", r1, err)
	}

	// Duplicate matchId must NOT double-count.
	rDup, err := store.RecordMatch(ctx, RecordInput{
		MatchID:    "solo-hearts-1",
		UserID:     alice.User.ID,
		GameID:     "hearts",
		Won:        true,
		Highlights: map[string]int{"moonShots": 1},
	})
	if err != nil || rDup.Recorded || !rDup.Duplicate || rDup.Stats.GamesPlayed != 1 || rDup.Stats.Highlights["moonShots"] != 1 {
		t.Fatalf("expected duplicate no-op, got %+v err=%v", rDup, err)
	}

	// Bob plays 2 games, wins 1.
	_, err = store.RecordMatch(ctx, RecordInput{
		MatchID: "solo-hearts-2", UserID: bob.User.ID, GameID: "hearts", Won: true,
	})
	if err != nil {
		t.Fatalf("bob win: %v", err)
	}
	_, err = store.RecordMatch(ctx, RecordInput{
		MatchID: "solo-hearts-3", UserID: bob.User.ID, GameID: "hearts", Won: false,
	})
	if err != nil {
		t.Fatalf("bob loss: %v", err)
	}

	// Hearts leaderboard ranks Alice (1 win, 100%) above Bob (1 win, 50%).
	lb, err := store.Leaderboard(ctx, "hearts")
	if err != nil {
		t.Fatalf("Leaderboard hearts: %v", err)
	}
	if len(lb) != 2 || lb[0].UserID != alice.User.ID || lb[1].UserID != bob.User.ID {
		t.Fatalf("unexpected leaderboard order: %+v", lb)
	}
	if lb[0].Highlights["moonShots"] != 1 || lb[0].WinRate != 1.0 || lb[1].WinRate != 0.5 {
		t.Fatalf("unexpected stats values: %+v", lb)
	}

	// Reject out-of-range highlight value.
	if _, err := store.RecordMatch(ctx, RecordInput{
		MatchID: "bad-hl", UserID: alice.User.ID, GameID: "hearts", Highlights: map[string]int{"moonShots": 5000},
	}); err == nil {
		t.Fatalf("expected out-of-range highlight error")
	}
}
