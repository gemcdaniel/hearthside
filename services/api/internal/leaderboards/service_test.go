package leaderboards

import (
	"context"
	"database/sql"
	"encoding/json"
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

	now := time.Date(2026, 11, 28, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	authStore := auth.NewStore(database, nowFn)
	puzzleSvc := puzzles.NewService(database, config.PuzzleConfig{}, nil, nowFn)
	lbSvc := NewService(database, puzzleSvc, nowFn)
	return database, authStore, puzzleSvc, lbSvc, &now
}

func TestSubmitValidationSourcesClampingAndRanking(t *testing.T) {
	ctx := context.Background()
	database, authStore, puzzleSvc, lbSvc, now := openTestEnv(t)

	boot, err := authStore.BootstrapWithPassword(ctx, auth.BootstrapInput{
		HouseholdName: "Cedar Home",
		DisplayName:   "Sam",
		Email:         "sam@example.com",
		Password:      "cedar-pass-1234",
	}, "")
	if err != nil {
		t.Fatalf("BootstrapWithPassword failed: %v", err)
	}
	adultID := boot.Profiles[0].ID

	child, err := authStore.CreateChildProfile(ctx, boot.Household.ID, auth.CreateProfileInput{
		Name: "Maya",
	})
	if err != nil {
		t.Fatalf("CreateChildProfile failed: %v", err)
	}

	// 1. Authoritative Daily puzzle validation via DailySeed even before /puzzles/daily is called.
	dailyDate := "2026-11-28"
	dailySeed, err := sudoku.DailySeed(dailyDate, sudoku.DifficultyEasy, sudoku.EngineVersion)
	if err != nil {
		t.Fatalf("DailySeed failed: %v", err)
	}
	dailyGen, err := sudoku.Generate(dailySeed, sudoku.DifficultyEasy)
	if err != nil {
		t.Fatalf("Generate daily failed: %v", err)
	}

	// Future completedAt is clamped to serverNow; tampered solution is rejected.
	tamperedFirst := "1"
	if dailyGen.Solution[0] == '1' {
		tamperedFirst = "2"
	}
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:    adultID,
		GameID:       GameSudoku,
		PuzzleID:     dailyGen.ID,
		Mode:         ModeDaily,
		DailyDate:    dailyDate,
		SolutionGrid: tamperedFirst + dailyGen.Solution[1:],
		ElapsedMs:    30_000,
		HintsUsed:    0,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for tampered solution, got %v", err)
	}

	futureTime := now.Add(2 * time.Hour).Format(time.RFC3339)
	subAdult, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:    adultID,
		GameID:       GameSudoku,
		PuzzleID:     dailyGen.ID,
		Mode:         ModeDaily,
		DailyDate:    dailyDate,
		SolutionGrid: dailyGen.Solution,
		ElapsedMs:    45_000,
		HintsUsed:    1,
		CompletedAt:  futureTime,
	})
	if err != nil {
		t.Fatalf("SubmitResult(daily adult) failed: %v", err)
	}
	if !subAdult.Created || subAdult.HouseholdRank != 1 || subAdult.TotalHouseholdEntries != 1 {
		t.Fatalf("unexpected subAdult response: %+v", subAdult)
	}
	wantClamped := now.UTC().Format(canonicalTimestampLayout)
	if subAdult.Entry.CompletedAt != wantClamped {
		t.Fatalf("clamped CompletedAt = %q, want %q", subAdult.Entry.CompletedAt, wantClamped)
	}

	// First-completion lock ignores faster duplicate submission.
	subDup, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:    adultID,
		GameID:       GameSudoku,
		PuzzleID:     dailyGen.ID,
		Mode:         ModeDaily,
		DailyDate:    dailyDate,
		SolutionGrid: dailyGen.Solution,
		ElapsedMs:    12_000,
		HintsUsed:    0,
	})
	if err != nil {
		t.Fatalf("SubmitResult(duplicate) failed: %v", err)
	}
	if subDup.Created || subDup.Entry.ElapsedMs != 45_000 || subDup.Entry.HintsUsed != 1 {
		t.Fatalf("duplicate submission mutated canonical row: %+v", subDup)
	}

	// Same elapsedMs (45s), fewer hints (0 < 1) -> Child ranks #1 ahead of Adult!
	subChild, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:    child.ID,
		GameID:       GameSudoku,
		PuzzleID:     dailyGen.ID,
		Mode:         ModeDaily,
		DailyDate:    dailyDate,
		SolutionGrid: dailyGen.Solution,
		ElapsedMs:    45_000,
		HintsUsed:    0,
		CompletedAt:  now.Add(-time.Minute).Format(time.RFC3339),
	})
	if err != nil {
		t.Fatalf("SubmitResult(daily child) failed: %v", err)
	}
	if subChild.HouseholdRank != 1 || subChild.TotalHouseholdEntries != 2 {
		t.Fatalf("expected child rank 1/2, got %+v", subChild)
	}

	// 2. Starter-bank standard puzzle authoritative lookup + noHintsOnly filter.
	starterRec, found, err := sudoku.GenerateStarterBankPuzzle("hs-0.1.0-dev-easy-0000000000000001")
	if err != nil || !found {
		t.Fatalf("GenerateStarterBankPuzzle failed: found=%v err=%v", found, err)
	}
	subStarter, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:    child.ID,
		GameID:       GameSudoku,
		PuzzleID:     starterRec.ID,
		Mode:         ModeStandard,
		SolutionGrid: starterRec.Solution,
		ElapsedMs:    62_000,
		HintsUsed:    0,
	})
	if err != nil || !subStarter.Created {
		t.Fatalf("SubmitResult(starter) failed: %v", err)
	}

	// 3. SQLite bank puzzle authoritative lookup.
	bankGen, err := sudoku.Generate(1000042, sudoku.DifficultyMedium)
	if err != nil {
		t.Fatalf("Generate bank puzzle failed: %v", err)
	}
	techJSON, _ := json.Marshal(bankGen.TechniquesRequired)
	if _, err := database.ExecContext(ctx, `
		INSERT INTO puzzles (id, game_id, kind, difficulty, seed, engine_version, clues, solution, techniques_required, created_at)
		VALUES (?, 'sudoku', 'bank', ?, ?, ?, ?, ?, ?, ?)
	`, bankGen.ID, string(bankGen.Difficulty), int64(bankGen.Seed), bankGen.EngineVersion, bankGen.Clues, bankGen.Solution, string(techJSON), wantClamped); err != nil {
		t.Fatalf("insert bank puzzle failed: %v", err)
	}
	if _, err := puzzleSvc.GetByID(ctx, bankGen.ID); err != nil {
		t.Fatalf("GetByID bank puzzle failed: %v", err)
	}
	subBank, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:    adultID,
		GameID:       GameSudoku,
		PuzzleID:     bankGen.ID,
		Mode:         ModeStandard,
		SolutionGrid: bankGen.Solution,
		ElapsedMs:    88_000,
		HintsUsed:    2,
	})
	if err != nil || !subBank.Created {
		t.Fatalf("SubmitResult(bank) failed: %v", err)
	}

	dailyBoard, err := lbSvc.GetDailyLeaderboard(ctx, boot.Household.ID, DailyQueryOptions{
		Date:        dailyDate,
		Difficulty:  "easy",
		Scope:       ScopeHousehold,
		NoHintsOnly: true,
	})
	if err != nil {
		t.Fatalf("GetDailyLeaderboard(noHintsOnly) failed: %v", err)
	}
	if len(dailyBoard.Entries) != 1 || dailyBoard.Entries[0].ProfileID != child.ID {
		t.Fatalf("expected only hint-free child entry, got %+v", dailyBoard.Entries)
	}

	// 4. V2 mixed-symmetry starter bank and post-cutover Daily (>= 2026-12-13) validation.
	v2StarterID := sudoku.FormatStarterBankV2ID(sudoku.EngineVersion, sudoku.DifficultyEasy, 2)
	v2Rec, found, err := sudoku.GenerateStarterBankPuzzle(v2StarterID)
	if err != nil || !found {
		t.Fatalf("GenerateStarterBankPuzzle(%q) failed: found=%v err=%v", v2StarterID, found, err)
	}
	subV2, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:    adultID,
		GameID:       GameSudoku,
		PuzzleID:     v2Rec.ID,
		Mode:         ModeStandard,
		SolutionGrid: v2Rec.Solution,
		ElapsedMs:    52_000,
		HintsUsed:    0,
	})
	if err != nil || !subV2.Created {
		t.Fatalf("SubmitResult(v2 starter) failed: %v", err)
	}

	v3StarterID := sudoku.FormatStarterBankV3ID(sudoku.EngineVersion, sudoku.DifficultyEasy, 2)
	v3Rec, found, err := sudoku.GenerateStarterBankPuzzle(v3StarterID)
	if err != nil || !found {
		t.Fatalf("GenerateStarterBankPuzzle(%q) failed: found=%v err=%v", v3StarterID, found, err)
	}
	subV3, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:    child.ID,
		GameID:       GameSudoku,
		PuzzleID:     v3Rec.ID,
		Mode:         ModeStandard,
		SolutionGrid: v3Rec.Solution,
		ElapsedMs:    38_000,
		HintsUsed:    0,
	})
	if err != nil || !subV3.Created {
		t.Fatalf("SubmitResult(v3 starter) failed: %v", err)
	}

	postNow := time.Date(2026, 12, 14, 10, 0, 0, 0, time.UTC)
	postPuzzleSvc := puzzles.NewService(database, config.PuzzleConfig{}, nil, func() time.Time { return postNow })
	postLbSvc := NewService(database, postPuzzleSvc, func() time.Time { return postNow })
	postDailyRec, err := sudoku.GenerateDaily("2026-12-14", sudoku.DifficultyEasy)
	if err != nil {
		t.Fatalf("GenerateDaily(2026-12-14) failed: %v", err)
	}
	subPostDaily, err := postLbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:    adultID,
		GameID:       GameSudoku,
		PuzzleID:     postDailyRec.ID,
		Mode:         ModeDaily,
		DailyDate:    "2026-12-14",
		SolutionGrid: postDailyRec.Solution,
		ElapsedMs:    47_000,
		HintsUsed:    0,
	})
	if err != nil || !subPostDaily.Created || subPostDaily.Entry.ProfileName != "Sam" {
		t.Fatalf("SubmitResult(post-cutover daily) failed: sub=%+v err=%v", subPostDaily, err)
	}
}

func TestWordtilesDailyValidationRankingAndSummary(t *testing.T) {
	ctx := context.Background()
	_, authStore, _, lbSvc, _ := openTestEnv(t)

	boot, err := authStore.BootstrapWithPassword(ctx, auth.BootstrapInput{
		HouseholdName: "Maple Home",
		DisplayName:   "Alex",
		Email:         "alex@example.com",
		Password:      "maple-pass-1234",
	}, "")
	if err != nil {
		t.Fatalf("BootstrapWithPassword failed: %v", err)
	}
	adultID := boot.Profiles[0].ID

	child, err := authStore.CreateChildProfile(ctx, boot.Household.ID, auth.CreateProfileInput{
		Name: "Pip",
	})
	if err != nil {
		t.Fatalf("CreateChildProfile failed: %v", err)
	}

	dailyDate := "2026-12-13"
	wt5, err := wordtiles.DailyPuzzle(dailyDate, wordtiles.Mode5Letter)
	if err != nil {
		t.Fatalf("DailyPuzzle(5-letter) failed: %v", err)
	}
	wt4, err := wordtiles.DailyPuzzle(dailyDate, wordtiles.Mode4Letter)
	if err != nil {
		t.Fatalf("DailyPuzzle(4-letter) failed: %v", err)
	}
	wt6, err := wordtiles.DailyPuzzle(dailyDate, wordtiles.Mode6Letter)
	if err != nil {
		t.Fatalf("DailyPuzzle(6-letter) failed: %v", err)
	}
	wtQ, err := wordtiles.DailyPuzzle(dailyDate, wordtiles.ModeQuordle)
	if err != nil {
		t.Fatalf("DailyPuzzle(quordle) failed: %v", err)
	}

	// Non-dictionary word rejects with ErrInvalidSolution.
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameWordtiles,
		PuzzleID:   wt5.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(wordtiles.Mode5Letter),
		Guesses:    []string{"ZZZZZ", wt5.Targets[0]},
		ElapsedMs:  15_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for invalid word, got %v", err)
	}

	// Unsolved guess list rejects with ErrInvalidSolution.
	nonTarget := "CRANE"
	if wt5.Targets[0] == "CRANE" {
		nonTarget = "SLATE"
	}
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameWordtiles,
		PuzzleID:   wt5.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(wordtiles.Mode5Letter),
		Guesses:    []string{nonTarget},
		ElapsedMs:  15_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for unsolved guesses, got %v", err)
	}

	// Adult solves 5-letter in 2 guesses (30s, Hard Mode OFF).
	subAdult, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameWordtiles,
		PuzzleID:   wt5.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(wordtiles.Mode5Letter),
		Guesses:    []string{nonTarget, wt5.Targets[0]},
		HardMode:   false,
		ElapsedMs:  30_000,
	})
	if err != nil || !subAdult.Created || subAdult.Entry.GuessesUsed == nil || *subAdult.Entry.GuessesUsed != 2 {
		t.Fatalf("SubmitResult(adult 5-letter) failed: sub=%+v err=%v", subAdult, err)
	}

	// Child solves 5-letter in 1 guess (50s, Hard Mode ON) -> ranks #1 ahead of Adult despite slower time.
	subChild, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  child.ID,
		GameID:     GameWordtiles,
		PuzzleID:   wt5.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(wordtiles.Mode5Letter),
		Guesses:    []string{wt5.Targets[0]},
		HardMode:   true,
		ElapsedMs:  50_000,
	})
	if err != nil || !subChild.Created || subChild.HouseholdRank != 1 {
		t.Fatalf("SubmitResult(child 5-letter) failed: sub=%+v err=%v", subChild, err)
	}

	// Duplicate submission locks first completion.
	dupChild, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  child.ID,
		GameID:     GameWordtiles,
		PuzzleID:   wt5.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(wordtiles.Mode5Letter),
		Guesses:    []string{nonTarget, wt5.Targets[0]},
		HardMode:   false,
		ElapsedMs:  10_000,
	})
	if err != nil || dupChild.Created || *dupChild.Entry.GuessesUsed != 1 {
		t.Fatalf("expected locked duplicate submission, got sub=%+v err=%v", dupChild, err)
	}

	// 4-letter, 6-letter, and Quordle submissions succeed.
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameWordtiles,
		PuzzleID:   wt4.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(wordtiles.Mode4Letter),
		Guesses:    []string{wt4.Targets[0]},
		ElapsedMs:  12_000,
	}); err != nil {
		t.Fatalf("SubmitResult(4-letter) failed: %v", err)
	}
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameWordtiles,
		PuzzleID:   wt6.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(wordtiles.Mode6Letter),
		Guesses:    []string{wt6.Targets[0]},
		ElapsedMs:  22_000,
	}); err != nil {
		t.Fatalf("SubmitResult(6-letter) failed: %v", err)
	}
	subQ, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameWordtiles,
		PuzzleID:   wtQ.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(wordtiles.ModeQuordle),
		Guesses:    append([]string(nil), wtQ.Targets...),
		HardMode:   false,
		ElapsedMs:  65_000,
	})
	if err != nil || !subQ.Created || subQ.Entry.MaxGuesses == nil || *subQ.Entry.MaxGuesses != 9 || *subQ.Entry.GuessesUsed != 4 {
		t.Fatalf("SubmitResult(quordle) failed: sub=%+v err=%v", subQ, err)
	}

	// Daily leaderboard hardModeOnly=true returns only Child.
	hmBoard, err := lbSvc.GetDailyLeaderboard(ctx, boot.Household.ID, DailyQueryOptions{
		GameID:       GameWordtiles,
		Date:         dailyDate,
		Difficulty:   string(wordtiles.Mode5Letter),
		Scope:        ScopeHousehold,
		HardModeOnly: true,
	})
	if err != nil || len(hmBoard.Entries) != 1 || hmBoard.Entries[0].ProfileID != child.ID {
		t.Fatalf("unexpected hardModeOnly board: %+v err=%v", hmBoard, err)
	}

	// Household daily summary for Wordtiles returns all 4 tiers.
	summary, err := lbSvc.GetHouseholdDailySummary(ctx, boot.Household.ID, dailyDate, GameWordtiles)
	if err != nil {
		t.Fatalf("GetHouseholdDailySummary(wordtiles) failed: %v", err)
	}
	if summary.GameID != GameWordtiles || len(summary.Profiles) != 2 {
		t.Fatalf("unexpected wordtiles summary: %+v", summary)
	}
	adultTiers := summary.Profiles[0].Tiers
	if !adultTiers["4-letter"].Solved || !adultTiers["5-letter"].Solved || !adultTiers["6-letter"].Solved || !adultTiers["quordle"].Solved {
		t.Fatalf("expected all 4 wordtiles tiers solved for adult, got %+v", adultTiers)
	}
	if *adultTiers["quordle"].GuessesUsed != 4 || *adultTiers["quordle"].MaxGuesses != 9 {
		t.Fatalf("unexpected quordle tier metrics: %+v", adultTiers["quordle"])
	}
}

func TestWordsearchLeaderboardsVerificationAndRanking(t *testing.T) {
	ctx := context.Background()
	_, store, _, lbSvc, _ := openTestEnv(t)

	boot, err := store.BootstrapWithPassword(ctx, auth.BootstrapInput{
		HouseholdName: "Searchers",
		DisplayName:   "Sam",
		Email:         "ws@example.com",
		Password:      "CorrectHorseBattery9!",
	}, "")
	if err != nil {
		t.Fatalf("BootstrapWithPassword failed: %v", err)
	}
	adultID := boot.Profiles[0].ID

	child, err := store.CreateChildProfile(ctx, boot.Household.ID, auth.CreateProfileInput{
		Name:        "Riley",
		AvatarID:    "pup",
		AccentColor: "teal",
	})
	if err != nil {
		t.Fatalf("CreateChildProfile failed: %v", err)
	}

	dailyDate := "2026-12-13"
	wsEasy, err := wordsearch.DailyPuzzle(dailyDate, wordsearch.DifficultyEasy)
	if err != nil {
		t.Fatalf("wordsearch.DailyPuzzle failed: %v", err)
	}
	selections := make([]FoundSelection, len(wsEasy.Placements))
	for i, pl := range wsEasy.Placements {
		selections[i] = FoundSelection{
			StartRow: pl.Start.Row,
			StartCol: pl.Start.Col,
			EndRow:   pl.End.Row,
			EndCol:   pl.End.Col,
		}
	}

	// Incomplete selections rejected with ErrInvalidSolution.
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:       adultID,
		GameID:          GameWordsearch,
		PuzzleID:        wsEasy.ID,
		Mode:            ModeDaily,
		DailyDate:       dailyDate,
		Difficulty:      string(wordsearch.DifficultyEasy),
		FoundSelections: selections[:len(selections)-1],
		ElapsedMs:       25_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for incomplete selections, got %v", err)
	}

	// Out-of-bounds / tampered selection rejected.
	tampered := append([]FoundSelection(nil), selections...)
	tampered[0] = FoundSelection{StartRow: 0, StartCol: 0, EndRow: 99, EndCol: 99}
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:       adultID,
		GameID:          GameWordsearch,
		PuzzleID:        wsEasy.ID,
		Mode:            ModeDaily,
		DailyDate:       dailyDate,
		Difficulty:      string(wordsearch.DifficultyEasy),
		FoundSelections: tampered,
		ElapsedMs:       25_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for out-of-bounds selection, got %v", err)
	}

	// Adult finishes in 42s; Child finishes faster in 29s.
	subAdult, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:       adultID,
		GameID:          GameWordsearch,
		PuzzleID:        wsEasy.ID,
		Mode:            ModeDaily,
		DailyDate:       dailyDate,
		Difficulty:      string(wordsearch.DifficultyEasy),
		FoundSelections: selections,
		ElapsedMs:       42_000,
		CompletedAt:     "2026-12-13T10:00:00Z",
	})
	if err != nil || !subAdult.Created {
		t.Fatalf("SubmitResult(adult) failed: sub=%+v err=%v", subAdult, err)
	}

	subChild, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:       child.ID,
		GameID:          GameWordsearch,
		PuzzleID:        wsEasy.ID,
		Mode:            ModeDaily,
		DailyDate:       dailyDate,
		Difficulty:      string(wordsearch.DifficultyEasy),
		FoundSelections: selections,
		ElapsedMs:       29_000,
		CompletedAt:     "2026-12-13T10:05:00Z",
	})
	if err != nil || !subChild.Created || subChild.HouseholdRank != 1 {
		t.Fatalf("SubmitResult(child) failed: sub=%+v err=%v", subChild, err)
	}

	// Re-submit ignores second solve and locks canonical first completion.
	resub, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:       adultID,
		GameID:          GameWordsearch,
		PuzzleID:        wsEasy.ID,
		Mode:            ModeDaily,
		DailyDate:       dailyDate,
		Difficulty:      string(wordsearch.DifficultyEasy),
		FoundSelections: selections,
		ElapsedMs:       15_000,
	})
	if err != nil || resub.Created || resub.Entry.ElapsedMs != 42_000 {
		t.Fatalf("expected canonical lock on resubmit, got sub=%+v err=%v", resub, err)
	}

	// Household board ranks Child #1 (29s), Adult #2 (42s); Friends board excludes Child while friendsVisible=false.
	hhBoard, err := lbSvc.GetDailyLeaderboard(ctx, boot.Household.ID, DailyQueryOptions{
		GameID:     GameWordsearch,
		Date:       dailyDate,
		Difficulty: string(wordsearch.DifficultyEasy),
		Scope:      ScopeHousehold,
	})
	if err != nil || len(hhBoard.Entries) != 2 || hhBoard.Entries[0].ProfileID != child.ID || hhBoard.Entries[1].ProfileID != adultID {
		t.Fatalf("unexpected household board: %+v err=%v", hhBoard, err)
	}

	friendsBoard, err := lbSvc.GetDailyLeaderboard(ctx, boot.Household.ID, DailyQueryOptions{
		GameID:     GameWordsearch,
		Date:       dailyDate,
		Difficulty: string(wordsearch.DifficultyEasy),
		Scope:      ScopeFriends,
	})
	if err != nil || len(friendsBoard.Entries) != 1 || friendsBoard.Entries[0].ProfileID != adultID {
		t.Fatalf("unexpected friends board (child gated): %+v err=%v", friendsBoard, err)
	}

	// Household daily summary for wordsearch populates Easy/Medium/Hard cleanly.
	summary, err := lbSvc.GetHouseholdDailySummary(ctx, boot.Household.ID, dailyDate, GameWordsearch)
	if err != nil {
		t.Fatalf("GetHouseholdDailySummary(wordsearch) failed: %v", err)
	}
	if summary.GameID != GameWordsearch || len(summary.Profiles) != 2 || !summary.Profiles[0].Easy.Solved || *summary.Profiles[0].Easy.ElapsedMs != 42_000 {
		t.Fatalf("unexpected wordsearch summary: %+v", summary)
	}
}

func TestLettergridDailySubmissionRankingAndChildGating(t *testing.T) {
	ctx := context.Background()
	_, store, _, lbSvc, _ := openTestEnv(t)

	boot, err := store.BootstrapWithPassword(ctx, auth.BootstrapInput{
		HouseholdName: "Boggle Home",
		DisplayName:   "Sam",
		Email:         "lg-adult@example.com",
		Password:      "CorrectHorseBattery9!",
	}, "")
	if err != nil {
		t.Fatalf("BootstrapWithPassword failed: %v", err)
	}
	adultID := boot.Profiles[0].ID

	child, err := store.CreateChildProfile(ctx, boot.Household.ID, auth.CreateProfileInput{
		Name:        "Piper",
		AvatarID:    "otter",
		AccentColor: "teal",
	})
	if err != nil {
		t.Fatalf("CreateChildProfile failed: %v", err)
	}

	dailyDate := "2026-12-19"
	lgEasy, err := lettergrid.DailyPuzzle(dailyDate, lettergrid.DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle(easy) failed: %v", err)
	}
	solved := lettergrid.SolveBoard(lgEasy)
	if len(solved) < 5 {
		t.Fatalf("expected >= 5 solved words on daily board, got %d", len(solved))
	}

	toSubs := func(words []lettergrid.SolvedWord) []LettergridSubmission {
		out := make([]LettergridSubmission, len(words))
		for i, w := range words {
			path := make([]LettergridCellCoord, len(w.Path))
			for j, c := range w.Path {
				path[j] = LettergridCellCoord{Row: c.Row, Col: c.Col}
			}
			out[i] = LettergridSubmission{Word: w.Word, Path: path}
		}
		return out
	}

	// Reject invalid / off-board path with ErrInvalidSolution.
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameLettergrid,
		PuzzleID:   lgEasy.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(lettergrid.DifficultyEasy),
		Submissions: []LettergridSubmission{
			{Word: "ZZZZZ", Path: []LettergridCellCoord{{Row: 0, Col: 0}, {Row: 3, Col: 3}}},
		},
		ElapsedMs: 60_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for tampered path, got %v", err)
	}

	// Child submits 5 highest-scoring words -> ranked #1 above adult's 2 words.
	childWords := solved[:5]
	adultWords := solved[:2]
	expectedChildScore := 0
	for _, w := range childWords {
		expectedChildScore += w.Score
	}

	subAdult, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:   adultID,
		GameID:      GameLettergrid,
		PuzzleID:    lgEasy.ID,
		Mode:        ModeDaily,
		DailyDate:   dailyDate,
		Difficulty:  string(lettergrid.DifficultyEasy),
		Submissions: toSubs(adultWords),
		ElapsedMs:   120_000,
		CompletedAt: "2026-12-19T10:00:00Z",
	})
	if err != nil || !subAdult.Created {
		t.Fatalf("SubmitResult(adult) failed: sub=%+v err=%v", subAdult, err)
	}

	subChild, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:   child.ID,
		GameID:      GameLettergrid,
		PuzzleID:    lgEasy.ID,
		Mode:        ModeDaily,
		DailyDate:   dailyDate,
		Difficulty:  string(lettergrid.DifficultyEasy),
		Submissions: toSubs(childWords),
		ElapsedMs:   120_000,
		CompletedAt: "2026-12-19T10:05:00Z",
	})
	if err != nil || !subChild.Created || subChild.HouseholdRank != 1 {
		t.Fatalf("SubmitResult(child) failed: sub=%+v err=%v", subChild, err)
	}
	if subChild.Entry.Score == nil || *subChild.Entry.Score != expectedChildScore || subChild.Entry.WordsFound == nil || *subChild.Entry.WordsFound != 5 {
		t.Fatalf("unexpected authoritative child metrics: %+v (want score=%d words=5)", subChild.Entry, expectedChildScore)
	}

	// Re-submit ignores second solve and locks canonical first completion.
	resub, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:   adultID,
		GameID:      GameLettergrid,
		PuzzleID:    lgEasy.ID,
		Mode:        ModeDaily,
		DailyDate:   dailyDate,
		Difficulty:  string(lettergrid.DifficultyEasy),
		Submissions: toSubs(childWords),
		ElapsedMs:   90_000,
	})
	if err != nil || resub.Created || resub.Entry.WordsFound == nil || *resub.Entry.WordsFound != 2 {
		t.Fatalf("expected canonical lock on resubmit, got sub=%+v err=%v", resub, err)
	}

	hhBoard, err := lbSvc.GetDailyLeaderboard(ctx, boot.Household.ID, DailyQueryOptions{
		GameID:     GameLettergrid,
		Date:       dailyDate,
		Difficulty: string(lettergrid.DifficultyEasy),
		Scope:      ScopeHousehold,
	})
	if err != nil || len(hhBoard.Entries) != 2 || hhBoard.Entries[0].ProfileID != child.ID || hhBoard.Entries[1].ProfileID != adultID {
		t.Fatalf("unexpected household board: %+v err=%v", hhBoard, err)
	}

	friendsBoard, err := lbSvc.GetDailyLeaderboard(ctx, boot.Household.ID, DailyQueryOptions{
		GameID:     GameLettergrid,
		Date:       dailyDate,
		Difficulty: string(lettergrid.DifficultyEasy),
		Scope:      ScopeFriends,
	})
	if err != nil || len(friendsBoard.Entries) != 1 || friendsBoard.Entries[0].ProfileID != adultID {
		t.Fatalf("unexpected friends board (child gated): %+v err=%v", friendsBoard, err)
	}

	summary, err := lbSvc.GetHouseholdDailySummary(ctx, boot.Household.ID, dailyDate, GameLettergrid)
	if err != nil {
		t.Fatalf("GetHouseholdDailySummary(lettergrid) failed: %v", err)
	}
	if summary.GameID != GameLettergrid || len(summary.Profiles) != 2 || !summary.Profiles[0].Easy.Solved || summary.Profiles[0].Easy.Score == nil {
		t.Fatalf("unexpected lettergrid summary: %+v", summary)
	}
}

func TestNonogramsDailyLeaderboardVerificationAndRanking(t *testing.T) {
	ctx := context.Background()
	_, authStore, _, lbSvc, _ := openTestEnv(t)

	boot, err := authStore.BootstrapWithPassword(ctx, auth.BootstrapInput{
		HouseholdName: "Maple Home",
		DisplayName:   "Parent",
		Email:         "ng-parent@example.com",
		Password:      "CorrectHorseBattery9!",
	}, "")
	if err != nil {
		t.Fatalf("BootstrapWithPassword failed: %v", err)
	}
	adultID := boot.Profiles[0].ID
	child, err := authStore.CreateChildProfile(ctx, boot.Household.ID, auth.CreateProfileInput{
		Name: "Kiddo",
	})
	if err != nil {
		t.Fatalf("CreateChildProfile failed: %v", err)
	}

	dailyDate := "2026-12-19"
	ngDaily, err := nonograms.DailyPuzzle(dailyDate, nonograms.DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle(nonograms) failed: %v", err)
	}

	// Wrong-length grid -> ErrInvalidSolution.
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameNonograms,
		PuzzleID:   ngDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(nonograms.DifficultyEasy),
		Grid:       []bool{true, false},
		ElapsedMs:  45_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for short grid, got %v", err)
	}

	// Tampered grid -> ErrInvalidSolution.
	tampered := append([]bool(nil), ngDaily.Solution...)
	tampered[0] = !tampered[0]
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameNonograms,
		PuzzleID:   ngDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(nonograms.DifficultyEasy),
		Grid:       tampered,
		ElapsedMs:  45_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for tampered grid, got %v", err)
	}

	// Mismatched puzzleId -> ErrInvalidSolution.
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameNonograms,
		PuzzleID:   "nonograms-daily-wrong-id",
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(nonograms.DifficultyEasy),
		Grid:       ngDaily.Solution,
		ElapsedMs:  45_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for wrong puzzleId, got %v", err)
	}

	// Adult solves in 60s, child solves in 40s (ranked #1 in household, hidden on friends).
	subAdult, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameNonograms,
		PuzzleID:   ngDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(nonograms.DifficultyEasy),
		Grid:       ngDaily.Solution,
		ElapsedMs:  60_000,
	})
	if err != nil || !subAdult.Created || subAdult.HouseholdRank != 1 {
		t.Fatalf("unexpected adult submit: %+v err=%v", subAdult, err)
	}

	subChild, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  child.ID,
		GameID:     GameNonograms,
		PuzzleID:   ngDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(nonograms.DifficultyEasy),
		Grid:       ngDaily.Solution,
		ElapsedMs:  40_000,
	})
	if err != nil || !subChild.Created || subChild.HouseholdRank != 1 {
		t.Fatalf("unexpected child submit: %+v err=%v", subChild, err)
	}

	// Repeat submission locks first verified entry.
	resub, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameNonograms,
		PuzzleID:   ngDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(nonograms.DifficultyEasy),
		Grid:       ngDaily.Solution,
		ElapsedMs:  15_000,
	})
	if err != nil || resub.Created || resub.Entry.ElapsedMs != 60_000 {
		t.Fatalf("expected locked first entry on resubmit, got %+v err=%v", resub, err)
	}

	hhBoard, err := lbSvc.GetDailyLeaderboard(ctx, boot.Household.ID, DailyQueryOptions{
		GameID:     GameNonograms,
		Date:       dailyDate,
		Difficulty: string(nonograms.DifficultyEasy),
		Scope:      ScopeHousehold,
	})
	if err != nil || len(hhBoard.Entries) != 2 || hhBoard.Entries[0].ProfileID != child.ID || hhBoard.Entries[1].ProfileID != adultID {
		t.Fatalf("unexpected household board: %+v err=%v", hhBoard, err)
	}

	friendsBoard, err := lbSvc.GetDailyLeaderboard(ctx, boot.Household.ID, DailyQueryOptions{
		GameID:     GameNonograms,
		Date:       dailyDate,
		Difficulty: string(nonograms.DifficultyEasy),
		Scope:      ScopeFriends,
	})
	if err != nil || len(friendsBoard.Entries) != 1 || friendsBoard.Entries[0].ProfileID != adultID {
		t.Fatalf("unexpected friends board (child gated): %+v err=%v", friendsBoard, err)
	}

	summary, err := lbSvc.GetHouseholdDailySummary(ctx, boot.Household.ID, dailyDate, GameNonograms)
	if err != nil {
		t.Fatalf("GetHouseholdDailySummary(nonograms) failed: %v", err)
	}
	if summary.GameID != GameNonograms || len(summary.Profiles) != 2 || !summary.Profiles[0].Easy.Solved || !summary.Profiles[1].Easy.Solved {
		t.Fatalf("unexpected nonograms summary: %+v", summary)
	}
}

func TestClearingsDailyLeaderboardVerificationAndRanking(t *testing.T) {
	ctx := context.Background()
	_, authStore, _, lbSvc, _ := openTestEnv(t)

	boot, err := authStore.BootstrapWithPassword(ctx, auth.BootstrapInput{
		HouseholdName: "Meadow Home",
		DisplayName:   "Parent",
		Email:         "cl-parent@example.com",
		Password:      "CorrectHorseBattery9!",
	}, "")
	if err != nil {
		t.Fatalf("BootstrapWithPassword failed: %v", err)
	}
	adultID := boot.Profiles[0].ID
	child, err := authStore.CreateChildProfile(ctx, boot.Household.ID, auth.CreateProfileInput{
		Name: "Kiddo",
	})
	if err != nil {
		t.Fatalf("CreateChildProfile failed: %v", err)
	}

	dailyDate := "2026-12-19"
	clDaily, err := clearings.DailyPuzzle(dailyDate, clearings.DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle(clearings) failed: %v", err)
	}

	safeRevealed := make([]bool, len(clDaily.Mines))
	mineIdx := -1
	for i, isMine := range clDaily.Mines {
		safeRevealed[i] = !isMine
		if isMine && mineIdx == -1 {
			mineIdx = i
		}
	}

	// Wrong-length revealed -> ErrInvalidSolution.
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameClearings,
		PuzzleID:   clDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(clearings.DifficultyEasy),
		Revealed:   []bool{true, false},
		ElapsedMs:  45_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for short revealed, got %v", err)
	}

	// Revealed includes a mine -> ErrInvalidSolution.
	withMine := append([]bool(nil), safeRevealed...)
	withMine[mineIdx] = true
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameClearings,
		PuzzleID:   clDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(clearings.DifficultyEasy),
		Revealed:   withMine,
		ElapsedMs:  45_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for mined reveal, got %v", err)
	}

	// Incomplete reveal -> ErrInvalidSolution.
	incomplete := append([]bool(nil), safeRevealed...)
	for i, ok := range incomplete {
		if ok {
			incomplete[i] = false
			break
		}
	}
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameClearings,
		PuzzleID:   clDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(clearings.DifficultyEasy),
		Revealed:   incomplete,
		ElapsedMs:  45_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for incomplete reveal, got %v", err)
	}

	// Adult solves in 50s, child solves in 30s (ranked #1 in household, hidden on friends).
	subAdult, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameClearings,
		PuzzleID:   clDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(clearings.DifficultyEasy),
		Revealed:   safeRevealed,
		ElapsedMs:  50_000,
	})
	if err != nil || !subAdult.Created || subAdult.HouseholdRank != 1 {
		t.Fatalf("unexpected adult submit: %+v err=%v", subAdult, err)
	}

	subChild, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  child.ID,
		GameID:     GameClearings,
		PuzzleID:   clDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(clearings.DifficultyEasy),
		Revealed:   safeRevealed,
		ElapsedMs:  30_000,
	})
	if err != nil || !subChild.Created || subChild.HouseholdRank != 1 {
		t.Fatalf("unexpected child submit: %+v err=%v", subChild, err)
	}

	hhBoard, err := lbSvc.GetDailyLeaderboard(ctx, boot.Household.ID, DailyQueryOptions{
		GameID:     GameClearings,
		Date:       dailyDate,
		Difficulty: string(clearings.DifficultyEasy),
		Scope:      ScopeHousehold,
	})
	if err != nil || len(hhBoard.Entries) != 2 || hhBoard.Entries[0].ProfileID != child.ID || hhBoard.Entries[1].ProfileID != adultID {
		t.Fatalf("unexpected household board: %+v err=%v", hhBoard, err)
	}

	friendsBoard, err := lbSvc.GetDailyLeaderboard(ctx, boot.Household.ID, DailyQueryOptions{
		GameID:     GameClearings,
		Date:       dailyDate,
		Difficulty: string(clearings.DifficultyEasy),
		Scope:      ScopeFriends,
	})
	if err != nil || len(friendsBoard.Entries) != 1 || friendsBoard.Entries[0].ProfileID != adultID {
		t.Fatalf("unexpected friends board (child gated): %+v err=%v", friendsBoard, err)
	}

	summary, err := lbSvc.GetHouseholdDailySummary(ctx, boot.Household.ID, dailyDate, GameClearings)
	if err != nil {
		t.Fatalf("GetHouseholdDailySummary(clearings) failed: %v", err)
	}
	if summary.GameID != GameClearings || len(summary.Profiles) != 2 || !summary.Profiles[0].Easy.Solved || !summary.Profiles[1].Easy.Solved {
		t.Fatalf("unexpected clearings summary: %+v", summary)
	}
}

func TestCrownsDailyLeaderboardVerificationAndRanking(t *testing.T) {
	ctx := context.Background()
	_, authStore, _, lbSvc, _ := openTestEnv(t)

	boot, err := authStore.BootstrapWithPassword(ctx, auth.BootstrapInput{
		HouseholdName: "Crown Home",
		DisplayName:   "Parent",
		Email:         "cr-parent@example.com",
		Password:      "CorrectHorseBattery9!",
	}, "")
	if err != nil {
		t.Fatalf("BootstrapWithPassword failed: %v", err)
	}
	adultID := boot.Profiles[0].ID
	child, err := authStore.CreateChildProfile(ctx, boot.Household.ID, auth.CreateProfileInput{
		Name: "Kiddo",
	})
	if err != nil {
		t.Fatalf("CreateChildProfile failed: %v", err)
	}

	dailyDate := "2026-12-19"
	crDaily, err := crowns.DailyPuzzle(dailyDate, crowns.DifficultyEasy)
	if err != nil {
		t.Fatalf("DailyPuzzle(crowns) failed: %v", err)
	}
	validCrowns := make([]bool, crDaily.Size*crDaily.Size)
	for r, c := range crDaily.Solution {
		validCrowns[r*crDaily.Size+c] = true
	}

	// Wrong-length crowns -> ErrInvalidSolution.
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameCrowns,
		PuzzleID:   crDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(crowns.DifficultyEasy),
		Crowns:     []bool{true, false},
		ElapsedMs:  45_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for short crowns, got %v", err)
	}

	// Conflicting/incomplete crowns -> ErrInvalidSolution.
	badCrowns := make([]bool, crDaily.Size*crDaily.Size)
	badCrowns[0] = true
	badCrowns[1] = true
	if _, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameCrowns,
		PuzzleID:   crDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(crowns.DifficultyEasy),
		Crowns:     badCrowns,
		ElapsedMs:  45_000,
	}); !errors.Is(err, ErrInvalidSolution) {
		t.Fatalf("expected ErrInvalidSolution for conflicting crowns, got %v", err)
	}

	subAdult, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  adultID,
		GameID:     GameCrowns,
		PuzzleID:   crDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(crowns.DifficultyEasy),
		Crowns:     validCrowns,
		ElapsedMs:  52_000,
	})
	if err != nil || !subAdult.Created || subAdult.HouseholdRank != 1 {
		t.Fatalf("unexpected adult submit: %+v err=%v", subAdult, err)
	}

	subChild, err := lbSvc.SubmitResult(ctx, boot.Household.ID, SubmitResultInput{
		ProfileID:  child.ID,
		GameID:     GameCrowns,
		PuzzleID:   crDaily.ID,
		Mode:       ModeDaily,
		DailyDate:  dailyDate,
		Difficulty: string(crowns.DifficultyEasy),
		Crowns:     validCrowns,
		ElapsedMs:  28_000,
	})
	if err != nil || !subChild.Created || subChild.HouseholdRank != 1 {
		t.Fatalf("unexpected child submit: %+v err=%v", subChild, err)
	}

	hhBoard, err := lbSvc.GetDailyLeaderboard(ctx, boot.Household.ID, DailyQueryOptions{
		GameID:     GameCrowns,
		Date:       dailyDate,
		Difficulty: string(crowns.DifficultyEasy),
		Scope:      ScopeHousehold,
	})
	if err != nil || len(hhBoard.Entries) != 2 || hhBoard.Entries[0].ProfileID != child.ID || hhBoard.Entries[1].ProfileID != adultID {
		t.Fatalf("unexpected household board: %+v err=%v", hhBoard, err)
	}

	friendsBoard, err := lbSvc.GetDailyLeaderboard(ctx, boot.Household.ID, DailyQueryOptions{
		GameID:     GameCrowns,
		Date:       dailyDate,
		Difficulty: string(crowns.DifficultyEasy),
		Scope:      ScopeFriends,
	})
	if err != nil || len(friendsBoard.Entries) != 1 || friendsBoard.Entries[0].ProfileID != adultID {
		t.Fatalf("unexpected friends board (child gated): %+v err=%v", friendsBoard, err)
	}

	summary, err := lbSvc.GetHouseholdDailySummary(ctx, boot.Household.ID, dailyDate, GameCrowns)
	if err != nil {
		t.Fatalf("GetHouseholdDailySummary(crowns) failed: %v", err)
	}
	if summary.GameID != GameCrowns || len(summary.Profiles) != 2 || !summary.Profiles[0].Easy.Solved || !summary.Profiles[1].Easy.Solved {
		t.Fatalf("unexpected crowns summary: %+v", summary)
	}
}
