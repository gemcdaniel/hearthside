package leaderboards

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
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
	"github.com/gemcdaniel/hearthside/services/api/internal/puzzles"
)

func openTestEnv(t *testing.T) (*sql.DB, *auth.Store, *puzzles.Service, *Service, *time.Time) {
	t.Helper()
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "leaderboards.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	t.Cleanup(func() {
		_ = database.Close()
	})
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate failed: %v", err)
	}

	now := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	return database, auth.NewStore(database, nowFn), puzzles.NewService(database, config.PuzzleConfig{}, nil, nowFn), NewService(database, puzzles.NewService(database, config.PuzzleConfig{}, nil, nowFn), nowFn), &now
}

func seedUser(t *testing.T, store *auth.Store, sub, email, adminEmail, name string, isChild bool) string {
	t.Helper()
	ctx := context.Background()
	if email != adminEmail && isChild {
		if _, err := store.UpsertPreapprovedEmail(ctx, email, true, "admin-seed"); err != nil {
			t.Fatalf("preapprove %s: %v", email, err)
		}
	} else if email != adminEmail {
		if _, err := store.UpsertPreapprovedEmail(ctx, email, false, "admin-seed"); err != nil {
			t.Fatalf("preapprove %s: %v", email, err)
		}
	}
	res, err := store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject:       sub,
		Email:         email,
		EmailVerified: true,
		DisplayName:   name,
	}, adminEmail, "ua")
	if err != nil {
		t.Fatalf("login %s: %v", email, err)
	}
	return res.User.ID
}

func TestUnifiedFamilySudokuLeaderboardsAndPendingExclusion(t *testing.T) {
	ctx := context.Background()
	_, authStore, _, lbSvc, now := openTestEnv(t)
	const adminEmail = "admin@family.example"

	adultID := seedUser(t, authStore, "sub-adult", adminEmail, adminEmail, "Sam", false)
	childID := seedUser(t, authStore, "sub-child", "maya@family.example", adminEmail, "Maya", true)
	pendingRes, err := authStore.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Subject:       "sub-pending",
		Email:         "guest@example.com",
		EmailVerified: true,
		DisplayName:   "Guest",
	}, adminEmail, "ua")
	if err != nil {
		t.Fatalf("pending login: %v", err)
	}

	dailyDate := "2026-12-20"
	dailySeed, err := sudoku.DailySeed(dailyDate, sudoku.DifficultyEasy, sudoku.EngineVersion)
	if err != nil {
		t.Fatalf("DailySeed: %v", err)
	}
	dailyGen, err := sudoku.GenerateWithOptions(dailySeed, sudoku.DifficultyEasy, sudoku.GenerateOptions{Symmetry: sudoku.SymmetryMixed})
	if err != nil {
		t.Fatalf("Generate daily: %v", err)
	}

	// Pending user rejected.
	if _, err := lbSvc.SubmitResult(ctx, pendingRes.User.ID, SubmitResultInput{
		GameID:       GameSudoku,
		PuzzleID:     dailyGen.ID,
		Mode:         ModeDaily,
		DailyDate:    dailyDate,
		SolutionGrid: dailyGen.Solution,
		ElapsedMs:    20_000,
	}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound for pending user, got %v", err)
	}

	// Tampered solution rejected.
	tampered := "1"
	if dailyGen.Solution[0] == '1' {
		tampered = "2"
	}
	if _, err := lbSvc.SubmitResult(ctx, adultID, SubmitResultInput{
		GameID:       GameSudoku,
		PuzzleID:     dailyGen.ID,
		Mode:         ModeDaily,
		DailyDate:    dailyDate,
		SolutionGrid: tampered + dailyGen.Solution[1:],
		ElapsedMs:    20_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution, got %v", err)
	}

	// Adult solves with 1 hint in 45s.
	subAdult, err := lbSvc.SubmitResult(ctx, adultID, SubmitResultInput{
		GameID:       GameSudoku,
		PuzzleID:     dailyGen.ID,
		Mode:         ModeDaily,
		DailyDate:    dailyDate,
		SolutionGrid: dailyGen.Solution,
		ElapsedMs:    45_000,
		HintsUsed:    1,
		CompletedAt:  now.Add(2 * time.Hour).Format(time.RFC3339),
	})
	if err != nil || !subAdult.Created || subAdult.Rank != 1 {
		t.Fatalf("unexpected subAdult: %+v err=%v", subAdult, err)
	}

	// Duplicate submission ignored (first-completion lock).
	subDup, err := lbSvc.SubmitResult(ctx, adultID, SubmitResultInput{
		GameID:       GameSudoku,
		PuzzleID:     dailyGen.ID,
		Mode:         ModeDaily,
		DailyDate:    dailyDate,
		SolutionGrid: dailyGen.Solution,
		ElapsedMs:    10_000,
		HintsUsed:    0,
	})
	if err != nil || subDup.Created || subDup.Entry.ElapsedMs != 45_000 {
		t.Fatalf("duplicate mutated canonical row: %+v err=%v", subDup, err)
	}

	// Child solves same time with 0 hints -> ranks #1 ahead of adult.
	subChild, err := lbSvc.SubmitResult(ctx, childID, SubmitResultInput{
		GameID:       GameSudoku,
		PuzzleID:     dailyGen.ID,
		Mode:         ModeDaily,
		DailyDate:    dailyDate,
		SolutionGrid: dailyGen.Solution,
		ElapsedMs:    45_000,
		HintsUsed:    0,
	})
	if err != nil || subChild.Rank != 1 || subChild.TotalEntries != 2 {
		t.Fatalf("expected child rank 1/2, got %+v err=%v", subChild, err)
	}

	board, err := lbSvc.GetDailyLeaderboard(ctx, DailyQueryOptions{
		GameID:      GameSudoku,
		Date:        dailyDate,
		Difficulty:  "easy",
		NoHintsOnly: true,
	})
	if err != nil || len(board.Entries) != 1 || board.Entries[0].UserID != childID {
		t.Fatalf("expected only hint-free child entry, got %+v err=%v", board, err)
	}

	summary, err := lbSvc.GetDailySummary(ctx, dailyDate, GameSudoku)
	if err != nil || len(summary.Users) != 2 {
		t.Fatalf("expected 2 approved users in daily summary (pending excluded), got %+v err=%v", summary, err)
	}
}

func TestAllSevenGamesAuthoritativeDailyLeaderboards(t *testing.T) {
	ctx := context.Background()
	_, authStore, _, lbSvc, _ := openTestEnv(t)
	const adminEmail = "admin@family.example"
	userA := seedUser(t, authStore, "sub-a", adminEmail, adminEmail, "Alex", false)
	userB := seedUser(t, authStore, "sub-b", "bob@family.example", adminEmail, "Bob", false)
	const dailyDate = "2026-12-20"

	// 1. Wordtiles (5-letter + Hard Mode).
	wt, err := wordtiles.DailyPuzzle(dailyDate, wordtiles.Mode5Letter)
	if err != nil {
		t.Fatalf("wordtiles.DailyPuzzle: %v", err)
	}
	if _, err := lbSvc.SubmitResult(ctx, userA, SubmitResultInput{
		GameID:     GameWordtiles,
		PuzzleID:   wt.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: "5-letter",
		Guesses:    wt.Targets,
		HardMode:   true,
		ElapsedMs:  18_000,
	}); err != nil {
		t.Fatalf("wordtiles submit failed: %v", err)
	}
	if _, err := lbSvc.SubmitResult(ctx, userB, SubmitResultInput{
		GameID:     GameWordtiles,
		PuzzleID:   wt.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: "5-letter",
		Guesses:    []string{"CRANE"},
		ElapsedMs:  10_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for bad wordtiles guess, got %v", err)
	}

	// 2. Wordsearch (easy).
	ws, err := wordsearch.DailyPuzzle(dailyDate, wordsearch.DifficultyEasy)
	if err != nil {
		t.Fatalf("wordsearch.DailyPuzzle: %v", err)
	}
	sels := make([]FoundSelection, len(ws.Placements))
	for i, pl := range ws.Placements {
		sels[i] = FoundSelection{
			StartRow: pl.Start.Row,
			StartCol: pl.Start.Col,
			EndRow:   pl.End.Row,
			EndCol:   pl.End.Col,
		}
	}
	if _, err := lbSvc.SubmitResult(ctx, userA, SubmitResultInput{
		GameID:          GameWordsearch,
		PuzzleID:        ws.ID,
		Mode:            ModeDaily,
		DailyDate:       dailyDate,
		Difficulty:      "easy",
		FoundSelections: sels,
		ElapsedMs:       25_000,
	}); err != nil {
		t.Fatalf("wordsearch submit failed: %v", err)
	}

	// 3. Lettergrid (easy).
	lg, err := lettergrid.DailyPuzzle(dailyDate, lettergrid.DifficultyEasy)
	if err != nil {
		t.Fatalf("lettergrid.DailyPuzzle: %v", err)
	}
	solvedLG := lettergrid.SolveBoard(lg)
	if len(solvedLG) == 0 {
		t.Fatalf("expected at least 1 word on lettergrid daily")
	}
	lgPath := make([]LettergridCellCoord, len(solvedLG[0].Path))
	for i, pt := range solvedLG[0].Path {
		lgPath[i] = LettergridCellCoord{Row: pt.Row, Col: pt.Col}
	}
	if _, err := lbSvc.SubmitResult(ctx, userA, SubmitResultInput{
		GameID:      GameLettergrid,
		PuzzleID:    lg.ID,
		Mode:        ModeDaily,
		DailyDate:   dailyDate,
		Difficulty:  "easy",
		Submissions: []LettergridSubmission{{Word: solvedLG[0].Word, Path: lgPath}},
		ElapsedMs:   60_000,
	}); err != nil {
		t.Fatalf("lettergrid submit failed: %v", err)
	}

	// 4. Nonograms (easy).
	ng, err := nonograms.DailyPuzzle(dailyDate, nonograms.DifficultyEasy)
	if err != nil {
		t.Fatalf("nonograms.DailyPuzzle: %v", err)
	}
	if _, err := lbSvc.SubmitResult(ctx, userA, SubmitResultInput{
		GameID:     GameNonograms,
		PuzzleID:   ng.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: "easy",
		Grid:       ng.Solution,
		ElapsedMs:  35_000,
	}); err != nil {
		t.Fatalf("nonograms submit failed: %v", err)
	}

	// 5. Clearings (easy).
	cl, err := clearings.DailyPuzzle(dailyDate, clearings.DifficultyEasy)
	if err != nil {
		t.Fatalf("clearings.DailyPuzzle: %v", err)
	}
	revealed := make([]bool, len(cl.Mines))
	for i, m := range cl.Mines {
		revealed[i] = !m
	}
	if _, err := lbSvc.SubmitResult(ctx, userA, SubmitResultInput{
		GameID:     GameClearings,
		PuzzleID:   cl.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: "easy",
		Revealed:   revealed,
		ElapsedMs:  40_000,
	}); err != nil {
		t.Fatalf("clearings submit failed: %v", err)
	}

	// 6. Crowns (easy).
	cr, err := crowns.DailyPuzzle(dailyDate, crowns.DifficultyEasy)
	if err != nil {
		t.Fatalf("crowns.DailyPuzzle: %v", err)
	}
	crCrowns := make([]bool, cr.Size*cr.Size)
	for r, c := range cr.Solution {
		crCrowns[r*cr.Size+c] = true
	}
	if _, err := lbSvc.SubmitResult(ctx, userA, SubmitResultInput{
		GameID:     GameCrowns,
		PuzzleID:   cr.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: "easy",
		Crowns:     crCrowns,
		ElapsedMs:  22_000,
	}); err != nil {
		t.Fatalf("crowns submit failed: %v", err)
	}
}
