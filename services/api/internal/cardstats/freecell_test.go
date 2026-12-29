package cardstats

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

func TestRecordFreeCellAndDailyLeaderboard(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = database.Close() }()
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatal(err)
	}
	if _, err := database.ExecContext(ctx, `INSERT INTO users (id, google_sub, email, nickname, status, role, preset_avatar_id, accent, is_child, created_at, updated_at) VALUES ('u1','sub1','u1@test.local','Alice','approved','member','fox','terracotta',0,'2026-12-29T00:00:00Z','2026-12-29T00:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	if _, err := database.ExecContext(ctx, `INSERT INTO users (id, google_sub, email, nickname, status, role, preset_avatar_id, accent, is_child, created_at, updated_at) VALUES ('u2','sub2','u2@test.local','Bob','approved','member','bear','sage',0,'2026-12-29T00:00:00Z','2026-12-29T00:00:00Z')`); err != nil {
		t.Fatal(err)
	}

	now := time.Date(2026, 12, 29, 12, 0, 0, 0, time.UTC)
	store := NewStore(database, func() time.Time { return now })

	// Same matchId used by two different users must NOT collide.
	r1, err := store.RecordFreeCellResult(ctx, FreeCellRecordInput{
		MatchID: "daily-2026-12-29", UserID: "u1", DailyDate: "2026-12-29", DealSeed: "123", Won: true, Moves: 62, ElapsedMs: 90000,
	})
	if err != nil || !r1.Recorded {
		t.Fatalf("r1 err=%v recorded=%v", err, r1.Recorded)
	}
	r2, err := store.RecordFreeCellResult(ctx, FreeCellRecordInput{
		MatchID: "daily-2026-12-29", UserID: "u2", DailyDate: "2026-12-29", DealSeed: "123", Won: true, Moves: 58, ElapsedMs: 75000,
	})
	if err != nil || !r2.Recorded {
		t.Fatalf("r2 err=%v recorded=%v", err, r2.Recorded)
	}
	// Duplicate replay is idempotent.
	dup, err := store.RecordFreeCellResult(ctx, FreeCellRecordInput{
		MatchID: "daily-2026-12-29", UserID: "u1", DailyDate: "2026-12-29", DealSeed: "123", Won: true, Moves: 62, ElapsedMs: 90000,
	})
	if err != nil || !dup.Duplicate {
		t.Fatalf("expected duplicate=true, got err=%v dup=%v", err, dup.Duplicate)
	}
	// Leaderboard ordered by elapsed_ms ASC.
	entries, err := store.GetFreeCellDailyLeaderboard(ctx, "2026-12-29")
	if err != nil || len(entries) != 2 || entries[0].UserID != "u2" {
		t.Fatalf("daily leaderboard unexpected: err=%v entries=%+v", err, entries)
	}
	// Dominoes board leaderboard allowed.
	if _, err := store.RecordMatch(ctx, RecordInput{
		MatchID: "dom-1", UserID: "u1", GameID: "dominoes", Won: true, Highlights: map[string]int{"allFivesScored": 25, "doublesPlayed": 3},
	}); err != nil {
		t.Fatalf("record dominoes: %v", err)
	}
	boardLB, err := store.Leaderboard(ctx, "board")
	if err != nil || len(boardLB) != 1 || boardLB[0].Highlights["allFivesScored"] != 25 {
		t.Fatalf("board lb unexpected: err=%v lb=%+v", err, boardLB)
	}
}
