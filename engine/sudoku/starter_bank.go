package sudoku

import (
	"fmt"
	"strconv"
	"strings"
)

const (
	// StarterBankSeedStart is the first deterministic seed used for each difficulty tier
	// in the bundled 150-puzzle starter bank.
	StarterBankSeedStart uint64 = 1

	// StarterBankPerDifficulty is the number of puzzles per tier in the bundled starter bank.
	StarterBankPerDifficulty uint64 = 50
)

// FormatPuzzleID builds the canonical deterministic puzzle identifier for (version, diff, seed).
func FormatPuzzleID(version string, diff Difficulty, seed uint64) string {
	return fmt.Sprintf("hs-%s-%s-%016x", version, diff, seed)
}

// FormatPuzzleIDWithSymmetry builds the canonical deterministic puzzle identifier for
// (version, diff, seed, resolved), distinguishing asymmetric generations with "-a-".
func FormatPuzzleIDWithSymmetry(version string, diff Difficulty, seed uint64, resolved SymmetryMode) string {
	if resolved == SymmetryAsymmetric {
		return fmt.Sprintf("hs-%s-%s-a-%016x", version, diff, seed)
	}
	return FormatPuzzleID(version, diff, seed)
}

// StarterBankV2Symmetry assigns a balanced 50/50 split of rotational (odd seeds) and
// asymmetric (even seeds) puzzles across starter-bank v2 seeds 1..50.
func StarterBankV2Symmetry(seed uint64) SymmetryMode {
	if seed%2 == 0 {
		return SymmetryAsymmetric
	}
	return SymmetryRotational
}

// FormatStarterBankV2ID builds the versioned starter-bank v2 puzzle ID for (version, diff, seed).
func FormatStarterBankV2ID(version string, diff Difficulty, seed uint64) string {
	return fmt.Sprintf("starter-v2-%s-%s-%016x", version, diff, seed)
}

// FormatStarterBankV3ID builds the versioned starter-bank v3 puzzle ID for (version, diff, seed).
func FormatStarterBankV3ID(version string, diff Difficulty, seed uint64) string {
	return fmt.Sprintf("starter-v3-%s-%s-%016x", version, diff, seed)
}

func parseVersionedBankID(id, prefix string) (Difficulty, uint64, bool) {
	if !strings.HasPrefix(id, prefix) {
		return "", 0, false
	}

	rest := strings.TrimPrefix(id, prefix)
	sepIdx := strings.IndexByte(rest, '-')
	if sepIdx <= 0 {
		return "", 0, false
	}

	diff := Difficulty(rest[:sepIdx])
	switch diff {
	case DifficultyEasy, DifficultyMedium, DifficultyHard:
	default:
		return "", 0, false
	}

	hexPart := rest[sepIdx+1:]
	if len(hexPart) != 16 {
		return "", 0, false
	}
	for i := range len(hexPart) {
		ch := hexPart[i]
		isHexDigit := (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f')
		if !isHexDigit {
			return "", 0, false
		}
	}

	seed, err := strconv.ParseUint(hexPart, 16, 64)
	if err != nil {
		return "", 0, false
	}
	if seed < StarterBankSeedStart || seed >= StarterBankSeedStart+StarterBankPerDifficulty {
		return "", 0, false
	}
	return diff, seed, true
}

// ParseStarterBankID parses a legacy v1 bundled starter-bank puzzle ID for the active EngineVersion.
func ParseStarterBankID(id string) (Difficulty, uint64, bool) {
	diff, seed, ok := parseVersionedBankID(id, "hs-"+EngineVersion+"-")
	if !ok || FormatPuzzleID(EngineVersion, diff, seed) != id {
		return "", 0, false
	}
	return diff, seed, true
}

// ParseStarterBankV2ID parses a mixed-symmetry v2 starter-bank puzzle ID for the active EngineVersion.
func ParseStarterBankV2ID(id string) (Difficulty, uint64, bool) {
	diff, seed, ok := parseVersionedBankID(id, "starter-v2-"+EngineVersion+"-")
	if !ok || FormatStarterBankV2ID(EngineVersion, diff, seed) != id {
		return "", 0, false
	}
	return diff, seed, true
}

// ParseStarterBankV3ID parses a mixed-symmetry, gentler-Easy v3 starter-bank puzzle ID for EngineVersion.
func ParseStarterBankV3ID(id string) (Difficulty, uint64, bool) {
	diff, seed, ok := parseVersionedBankID(id, "starter-v3-"+EngineVersion+"-")
	if !ok || FormatStarterBankV3ID(EngineVersion, diff, seed) != id {
		return "", 0, false
	}
	return diff, seed, true
}

// GenerateStarterBankV2Puzzle deterministically generates a starter-bank v2 puzzle for (diff, seed)
// using a balanced 50/50 rotational/asymmetric schedule.
func GenerateStarterBankV2Puzzle(diff Difficulty, seed uint64) (PuzzleRecord, error) {
	rec, err := GenerateWithOptions(seed, diff, GenerateOptions{Symmetry: StarterBankV2Symmetry(seed)})
	if err != nil {
		return PuzzleRecord{}, err
	}
	rec.ID = FormatStarterBankV2ID(EngineVersion, diff, seed)
	return rec, nil
}

// GenerateStarterBankV3Puzzle deterministically generates a starter-bank v3 puzzle for (diff, seed)
// using a balanced 50/50 rotational/asymmetric schedule and DefaultEasyMinClues for Easy.
func GenerateStarterBankV3Puzzle(diff Difficulty, seed uint64) (PuzzleRecord, error) {
	rec, err := GenerateWithOptions(seed, diff, GenerateOptions{
		Symmetry:     StarterBankV2Symmetry(seed),
		EasyMinClues: DefaultEasyMinClues,
	})
	if err != nil {
		return PuzzleRecord{}, err
	}
	rec.ID = FormatStarterBankV3ID(EngineVersion, diff, seed)
	return rec, nil
}

// GenerateStarterBankPuzzle deterministically regenerates a bundled starter-bank puzzle by ID,
// supporting legacy v1 ("hs-..."), v2 ("starter-v2-..."), and v3 ("starter-v3-...") IDs.
// It returns found=false cleanly without error when id is outside any starter-bank schedule.
func GenerateStarterBankPuzzle(id string) (PuzzleRecord, bool, error) {
	if diff, seed, ok := ParseStarterBankID(id); ok {
		rec, err := Generate(seed, diff)
		if err != nil {
			return PuzzleRecord{}, false, fmt.Errorf("generate starter-bank puzzle %s: %w", id, err)
		}
		if rec.ID != id {
			return PuzzleRecord{}, false, nil
		}
		return rec, true, nil
	}

	if diff, seed, ok := ParseStarterBankV2ID(id); ok {
		rec, err := GenerateStarterBankV2Puzzle(diff, seed)
		if err != nil {
			return PuzzleRecord{}, false, fmt.Errorf("generate starter-bank v2 puzzle %s: %w", id, err)
		}
		if rec.ID != id {
			return PuzzleRecord{}, false, nil
		}
		return rec, true, nil
	}

	if diff, seed, ok := ParseStarterBankV3ID(id); ok {
		rec, err := GenerateStarterBankV3Puzzle(diff, seed)
		if err != nil {
			return PuzzleRecord{}, false, fmt.Errorf("generate starter-bank v3 puzzle %s: %w", id, err)
		}
		if rec.ID != id {
			return PuzzleRecord{}, false, nil
		}
		return rec, true, nil
	}

	return PuzzleRecord{}, false, nil
}
