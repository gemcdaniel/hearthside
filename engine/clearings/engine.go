// Package clearings provides a pure standard-library No-Guess Minesweeper engine
// supporting Easy (8x8, 10 mines), Medium (12x12, 24 mines), and Hard (16x16, 48 mines)
// boards with a deterministic safe 3x3 opening clearing, an exact logic solver
// (single-cell, coupled subset/overlap, and global mine-count rules), reveal/chord
// gameplay helpers, and authoritative session verification.
package clearings

import (
	"errors"
	"strings"
)

// EngineVersion identifies the Clearings engine version for deterministic Daily generation.
const EngineVersion = "1.0.0"

// Version returns the Clearings engine version string.
func Version() string {
	return EngineVersion
}

// Difficulty identifies a Clearings board size and mine-density tier.
type Difficulty string

const (
	// DifficultyEasy generates an 8x8 board with 10 mines (54 safe cells).
	DifficultyEasy Difficulty = "easy"
	// DifficultyMedium generates a 12x12 board with 24 mines (120 safe cells).
	DifficultyMedium Difficulty = "medium"
	// DifficultyHard generates a 16x16 board with 48 mines (208 safe cells).
	DifficultyHard Difficulty = "hard"
)

// DifficultyConfig describes the dimensions and mine counts for a difficulty tier.
type DifficultyConfig struct {
	Difficulty Difficulty `json:"difficulty"`
	Rows       int        `json:"rows"`
	Cols       int        `json:"cols"`
	MineCount  int        `json:"mineCount"`
	TotalSafe  int        `json:"totalSafe"`
}

// Puzzle represents a generated Clearings board and its safe opening coordinates.
type Puzzle struct {
	ID            string     `json:"id"`
	Difficulty    Difficulty `json:"difficulty"`
	Rows          int        `json:"rows"`
	Cols          int        `json:"cols"`
	MineCount     int        `json:"mineCount"`
	StartRow      int        `json:"startRow"`
	StartCol      int        `json:"startCol"`
	TotalSafe     int        `json:"totalSafe"`
	Mines         []bool     `json:"mines,omitempty"`
	Seed          uint64     `json:"seed"`
	DailyDate     string     `json:"dailyDate,omitempty"`
	EngineVersion string     `json:"engineVersion"`
}

// PublicCopy returns a copy of p with Mines omitted for spoiler-free broadcasts.
func (p Puzzle) PublicCopy() Puzzle {
	pub := p
	pub.Mines = nil
	return pub
}

// RevealResult reports the outcome of a FloodReveal or ChordReveal action.
type RevealResult struct {
	HitMine       bool  `json:"hitMine"`
	MineIndex     int   `json:"mineIndex,omitempty"`
	NewlyRevealed []int `json:"newlyRevealed"`
	Won           bool  `json:"won"`
}

var (
	// ErrInvalidDifficulty indicates an unsupported difficulty tier.
	ErrInvalidDifficulty = errors.New("invalid clearings difficulty")
	// ErrInvalidDate indicates a malformed YYYY-MM-DD calendar date.
	ErrInvalidDate = errors.New("invalid daily date")
	// ErrInvalidBoard indicates invalid board dimensions or mismatched slice lengths.
	ErrInvalidBoard = errors.New("invalid clearings board")
	// ErrOutOfBounds indicates a row/col coordinate outside the board.
	ErrOutOfBounds = errors.New("coordinate out of bounds")
	// ErrGenerationFailed indicates the generator exceeded its attempt limit without finding a no-guess board.
	ErrGenerationFailed = errors.New("failed to generate no-guess clearings board")
)

// ParseDifficulty normalizes and validates a Clearings difficulty string.
func ParseDifficulty(raw string) (Difficulty, error) {
	switch Difficulty(strings.ToLower(strings.TrimSpace(raw))) {
	case DifficultyEasy:
		return DifficultyEasy, nil
	case DifficultyMedium:
		return DifficultyMedium, nil
	case DifficultyHard:
		return DifficultyHard, nil
	default:
		return "", ErrInvalidDifficulty
	}
}

// ConfigForDifficulty returns the board dimensions and mine count for diff.
func ConfigForDifficulty(diff Difficulty) (DifficultyConfig, error) {
	parsed, err := ParseDifficulty(string(diff))
	if err != nil {
		return DifficultyConfig{}, err
	}
	switch parsed {
	case DifficultyEasy:
		return DifficultyConfig{
			Difficulty: DifficultyEasy,
			Rows:       8,
			Cols:       8,
			MineCount:  10,
			TotalSafe:  8*8 - 10,
		}, nil
	case DifficultyMedium:
		return DifficultyConfig{
			Difficulty: DifficultyMedium,
			Rows:       12,
			Cols:       12,
			MineCount:  24,
			TotalSafe:  12*12 - 24,
		}, nil
	case DifficultyHard:
		return DifficultyConfig{
			Difficulty: DifficultyHard,
			Rows:       16,
			Cols:       16,
			MineCount:  48,
			TotalSafe:  16*16 - 48,
		}, nil
	default:
		return DifficultyConfig{}, ErrInvalidDifficulty
	}
}
