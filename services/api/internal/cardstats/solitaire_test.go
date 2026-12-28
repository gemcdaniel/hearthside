package cardstats

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func openTestDB(t *testing.T) (*Store, func(string, string)) {
	t.Helper()
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}

	seedUser := func(id, nickname string) {
		t.Helper()
		_, err := database.ExecContext(ctx, `
			INSERT INTO users (id, google_sub, email, nickname, role, status, is_child, preset_avatar_id, accent, avatar_source, created_at, updated_at)
			VALUES (?, ?, ?, ?, 'member', 'approved', 0, 'fox', 'terracotta', 'preset', '2026-12-27T00:00:00Z', '2026-12-27T00:00:00Z')
		`, id, "sub-"+id, id+"@example.com", nickname)
		if err != nil {
			t.Fatalf("seed user %s: %v", id, err)
		}
	}
	now := time.Date(2026, 12, 28, 12, 0, 0, 0, time.UTC)
	return NewStore(database, func() time.Time { return now }), seedUser
}

func TestSolitaireStatsAndDailyLeaderboard(t *testing.T) {
	ctx := context.Background()
	store, seedUser := openTestDB(t)
	seedUser("u1", "Alice")
	seedUser("u2", "Bob")

	// Invalid inputs rejected.
	badInputs := []SolitaireRecordInput{
		{MatchID: "", UserID: "u1", DrawCount: 1, ScoringMode: "standard", Won: true, Moves: 10, Score: 100},
		{MatchID: "m1", UserID: "u1", DrawCount: 2, ScoringMode: "standard", Won: true, Moves: 10, Score: 100},
		{MatchID: "m1", UserID: "u1", DrawCount: 1, ScoringMode: "bad", Won: true, Moves: 10, Score: 100},
		{MatchID: "m1", UserID: "u1", DrawCount: 1, ScoringMode: "standard", Won: true, Moves: 0, Score: 100},
		{MatchID: "m1", UserID: "u1", DrawCount: 1, ScoringMode: "standard", Won: true, Moves: 10, Score: 100, DailyDate: "bad"},
		{MatchID: "m1", UserID: "u1", DrawCount: 1, ScoringMode: "standard", Won: true, Moves: 10, Score: 100, DailyDate: "2099-01-01"},
		{MatchID: "m1", UserID: "u1", DrawCount: 1, ScoringMode: "standard", Won: true, Moves: 10, Score: 100, DailyDate: "2020-01-01"},
		{MatchID: "m1", UserID: "u1", DrawCount: 1, ScoringMode: "standard", Won: true, Moves: 10, Score: 100, ElapsedMs: -5},
	}
	for i, bad := range badInputs {
		if _, err := store.RecordSolitaireResult(ctx, bad); err == nil {
			t.Fatalf("badInput[%d] should have failed", i)
		}
	}

	// Alice wins Daily on Dec 27 then Dec 28 -> streak = 2.
	r1, err := store.RecordSolitaireResult(ctx, SolitaireRecordInput{
		MatchID: "sol-u1-d27", UserID: "u1", DailyDate: "2026-12-27",
		DrawCount: 1, ScoringMode: "standard", Won: true, Score: 420, Moves: 112, ElapsedMs: 180000,
	})
	if err != nil || !r1.Recorded || r1.Stats.DailyStreak != 1 {
		t.Fatalf("day 1: err=%v res=%+v", err, r1)
	}
	// Duplicate matchId is deduplicated cleanly.
	dup, err := store.RecordSolitaireResult(ctx, SolitaireRecordInput{
		MatchID: "sol-u1-d27", UserID: "u1", DailyDate: "2026-12-27",
		DrawCount: 1, ScoringMode: "standard", Won: true, Score: 999, Moves: 1, ElapsedMs: 1000,
	})
	if err != nil || !dup.Duplicate || dup.Stats.HighScore != 420 {
		t.Fatalf("dup check failed: err=%v res=%+v", err, dup)
	}

	r2, err := store.RecordSolitaireResult(ctx, SolitaireRecordInput{
		MatchID: "sol-u1-d28", UserID: "u1", DailyDate: "2026-12-28",
		DrawCount: 1, ScoringMode: "standard", Won: true, Score: 510, Moves: 98, ElapsedMs: 145000, AutoComplete: true,
	})
	if err != nil || r2.Stats.DailyStreak != 2 || r2.Stats.BestDailyStreak != 2 || !r2.Stats.DailySolved {
		t.Fatalf("day 2 streak: err=%v stats=%+v", err, r2.Stats)
	}
	if r2.Stats.BestTimeMs == nil || *r2.Stats.BestTimeMs != 145000 || r2.Stats.FewestMoves == nil || *r2.Stats.FewestMoves != 98 {
		t.Fatalf("personal bests wrong: %+v", r2.Stats)
	}

	// Bob scores higher on Dec 28 -> ranks above Alice.
	if _, err := store.RecordSolitaireResult(ctx, SolitaireRecordInput{
		MatchID: "sol-u2-d28", UserID: "u2", DailyDate: "2026-12-28",
		DrawCount: 3, ScoringMode: "standard", Won: true, Score: 640, Moves: 90, ElapsedMs: 160000,
	}); err != nil {
		t.Fatalf("bob daily: %v", err)
	}

	entries, err := store.GetSolitaireDailyLeaderboard(ctx, "2026-12-28")
	if err != nil {
		t.Fatalf("daily leaderboard: %v", err)
	}
	if len(entries) != 2 || entries[0].UserID != "u2" || entries[1].UserID != "u1" {
		t.Fatalf("unexpected daily order: %+v", entries)
	}

	// Unified card leaderboard includes solitaire.
	cardEntries, err := store.Leaderboard(ctx, "solitaire")
	if err != nil || len(cardEntries) != 2 {
		t.Fatalf("card leaderboard solitaire: err=%v len=%d", err, len(cardEntries))
	}
}

func TestSolitaireCrossUserDedupAndStreakOrder(t *testing.T) {
	ctx := context.Background()
	store, seedUser := openTestDB(t)
	seedUser("u1", "Alice")
	seedUser("u2", "Bob")

	// Two different users sharing the exact same client matchId must both succeed.
	sharedMatchID := "solitaire-2026-12-28-12345-100"
	r1, err := store.RecordSolitaireResult(ctx, SolitaireRecordInput{
		MatchID: sharedMatchID, UserID: "u1", DailyDate: "2026-12-28",
		DrawCount: 1, ScoringMode: "standard", Won: true, Score: 400, Moves: 100, ElapsedMs: 120000,
	})
	if err != nil || !r1.Recorded || r1.Duplicate {
		t.Fatalf("u1 shared matchId failed: err=%v res=%+v", err, r1)
	}
	r2, err := store.RecordSolitaireResult(ctx, SolitaireRecordInput{
		MatchID: sharedMatchID, UserID: "u2", DailyDate: "2026-12-28",
		DrawCount: 1, ScoringMode: "standard", Won: true, Score: 450, Moves: 95, ElapsedMs: 110000,
	})
	if err != nil || !r2.Recorded || r2.Duplicate {
		t.Fatalf("u2 shared matchId was poisoned by u1: err=%v res=%+v", err, r2)
	}
	// Re-submitting same matchId for u1 is still deduplicated.
	dup, err := store.RecordSolitaireResult(ctx, SolitaireRecordInput{
		MatchID: sharedMatchID, UserID: "u1", DailyDate: "2026-12-28",
		DrawCount: 1, ScoringMode: "standard", Won: true, Score: 999, Moves: 50, ElapsedMs: 50000,
	})
	if err != nil || !dup.Duplicate || dup.Recorded {
		t.Fatalf("u1 duplicate not detected: err=%v res=%+v", err, dup)
	}

	// Late/back-dated Daily win must NOT rewind lastDailyDate or reset dailyStreak.
	late, err := store.RecordSolitaireResult(ctx, SolitaireRecordInput{
		MatchID: "sol-u1-backdated", UserID: "u1", DailyDate: "2026-12-20",
		DrawCount: 1, ScoringMode: "standard", Won: true, Score: 300, Moves: 110, ElapsedMs: 140000,
	})
	if err != nil || !late.Recorded {
		t.Fatalf("back-dated record failed: err=%v res=%+v", err, late)
	}
	if late.Stats.LastDailyDate != "2026-12-28" || late.Stats.DailyStreak != 1 {
		t.Fatalf("back-dated daily corrupted streak state: last=%s streak=%d", late.Stats.LastDailyDate, late.Stats.DailyStreak)
	}
}
