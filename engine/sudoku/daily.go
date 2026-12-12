package sudoku

import (
	"fmt"
	"hash/fnv"
	"strings"
	"time"
)

const (
	safe53BitMask   uint64 = 0x1fffffffffffff
	dailyDateLayout        = "2006-01-02"

	// DailyMixedSymmetryStartDate is the UTC/local YYYY-MM-DD cutover date from which
	// canonical Daily puzzles switch from pure rotational symmetry to mixed symmetry.
	DailyMixedSymmetryStartDate = "2026-12-13"
)

// DailySymmetryMode returns SymmetryRotational for pre-cutover dates (< 2026-12-13)
// and SymmetryMixed for cutover and later dates (>= 2026-12-13).
func DailySymmetryMode(dateYYYYMMDD string) SymmetryMode {
	if dateYYYYMMDD >= DailyMixedSymmetryStartDate {
		return SymmetryMixed
	}
	return SymmetryRotational
}

// DailyPuzzleID computes the canonical deterministic puzzle ID for (dateYYYYMMDD, diff, engineVersion)
// honoring the mixed-symmetry cutover rule.
func DailyPuzzleID(dateYYYYMMDD string, diff Difficulty, engineVersion string) (string, error) {
	seed, err := DailySeed(dateYYYYMMDD, diff, engineVersion)
	if err != nil {
		return "", err
	}
	resolved := ResolveSymmetryMode(seed, diff, DailySymmetryMode(dateYYYYMMDD))
	return FormatPuzzleIDWithSymmetry(engineVersion, diff, seed, resolved), nil
}

// GenerateDaily deterministically generates the canonical Daily Puzzle for (dateYYYYMMDD, diff)
// using EngineVersion, DailySymmetryMode(dateYYYYMMDD), and gentler Easy bounds on/after cutover.
func GenerateDaily(dateYYYYMMDD string, diff Difficulty) (PuzzleRecord, error) {
	seed, err := DailySeed(dateYYYYMMDD, diff, EngineVersion)
	if err != nil {
		return PuzzleRecord{}, err
	}
	easyMinClues := 0
	if dateYYYYMMDD >= DailyMixedSymmetryStartDate {
		easyMinClues = DefaultEasyMinClues
	}
	return GenerateWithOptions(seed, diff, GenerateOptions{
		Symmetry:     DailySymmetryMode(dateYYYYMMDD),
		EasyMinClues: easyMinClues,
	})
}

// DailySeed computes the canonical deterministic 53-bit-safe seed from
// (dateYYYYMMDD, difficulty, engineVersion), matching the TypeScript client's
// computeDailySeed FNV-1a 64-bit hash and 53-bit mask bit-for-bit.
func DailySeed(dateYYYYMMDD string, diff Difficulty, engineVersion string) (uint64, error) {
	if len(dateYYYYMMDD) != len(dailyDateLayout) {
		return 0, fmt.Errorf("%w: invalid daily date %q (expected YYYY-MM-DD)", ErrInvalidInput, dateYYYYMMDD)
	}
	parsed, err := time.Parse(dailyDateLayout, dateYYYYMMDD)
	if err != nil || parsed.Format(dailyDateLayout) != dateYYYYMMDD {
		return 0, fmt.Errorf("%w: invalid daily date %q (expected YYYY-MM-DD)", ErrInvalidInput, dateYYYYMMDD)
	}

	if diff != DifficultyEasy && diff != DifficultyMedium && diff != DifficultyHard {
		return 0, fmt.Errorf("%w: unsupported difficulty %q", ErrInvalidInput, diff)
	}

	if strings.TrimSpace(engineVersion) == "" {
		return 0, fmt.Errorf("%w: engineVersion must not be empty", ErrInvalidInput)
	}

	h := fnv.New64a()
	_, _ = h.Write([]byte(dateYYYYMMDD + ":" + string(diff) + ":" + engineVersion))
	masked := h.Sum64() & safe53BitMask
	if masked < 1 {
		return 1, nil
	}
	return masked, nil
}
