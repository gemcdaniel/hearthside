// Package nonograms provides a pure standard-library Nonograms (Picross) engine
// supporting Easy (5x5), Medium (10x10), and Hard (15x15) puzzles with an exact
// line-logic solver, curated cozy pixel-art packs, deterministic procedural generation,
// clue-dimming evaluation, and authoritative solution verification.
package nonograms

import (
	"errors"
	"strings"
)

// EngineVersion identifies the Nonograms engine build version for deterministic Daily generation.
const EngineVersion = "1.0.0"

// Version returns the Nonograms engine version string.
func Version() string {
	return EngineVersion
}

// Difficulty identifies a Nonograms board size tier.
type Difficulty string

const (
	// DifficultyEasy generates a 5x5 Nonogram board.
	DifficultyEasy Difficulty = "easy"
	// DifficultyMedium generates a 10x10 Nonogram board.
	DifficultyMedium Difficulty = "medium"
	// DifficultyHard generates a 15x15 Nonogram board.
	DifficultyHard Difficulty = "hard"
)

// DifficultyConfig describes the board size and density bounds for a difficulty tier.
type DifficultyConfig struct {
	Difficulty Difficulty `json:"difficulty"`
	Size       int        `json:"size"`
	MinDensity float64    `json:"minDensity"`
	MaxDensity float64    `json:"maxDensity"`
}

// CellState represents a player's mark on a Nonogram cell.
type CellState uint8

const (
	// CellUnknown indicates an unmarked cell.
	CellUnknown CellState = 0
	// CellFilled indicates a filled/painted cell.
	CellFilled CellState = 1
	// CellEmpty indicates a cell marked empty (X).
	CellEmpty CellState = 2
)

// Puzzle represents a generated or curated Nonogram puzzle and its canonical clues.
type Puzzle struct {
	ID            string     `json:"id"`
	Difficulty    Difficulty `json:"difficulty"`
	Size          int        `json:"size"`
	RowClues      [][]int    `json:"rowClues"`
	ColClues      [][]int    `json:"colClues"`
	TotalFilled   int        `json:"totalFilled"`
	Title         string     `json:"title,omitempty"`
	Category      string     `json:"category,omitempty"`
	Curated       bool       `json:"curated,omitempty"`
	Solution      []bool     `json:"solution,omitempty"`
	Seed          uint64     `json:"seed"`
	DailyDate     string     `json:"dailyDate,omitempty"`
	EngineVersion string     `json:"engineVersion"`
}

// PublicCopy returns a copy of p with Solution omitted for spoiler-free broadcasts.
func (p Puzzle) PublicCopy() Puzzle {
	pub := p
	pub.Solution = nil
	return pub
}

var (
	// ErrInvalidDifficulty indicates an unsupported difficulty tier.
	ErrInvalidDifficulty = errors.New("invalid nonograms difficulty")
	// ErrInvalidDate indicates a malformed YYYY-MM-DD calendar date.
	ErrInvalidDate = errors.New("invalid daily date")
	// ErrInvalidGrid indicates a malformed grid length or dimension.
	ErrInvalidGrid = errors.New("invalid nonograms grid")
	// ErrInvalidClues indicates malformed row or column clues.
	ErrInvalidClues = errors.New("invalid nonograms clues")
	// ErrGenerationFailed indicates the generator exceeded its attempt limit without finding a unique line-solvable board.
	ErrGenerationFailed = errors.New("failed to generate unique line-solvable nonogram")
)

// ParseDifficulty normalizes and validates a Nonograms difficulty string.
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

// ConfigForDifficulty returns the board dimensions and fill density targets for diff.
func ConfigForDifficulty(diff Difficulty) (DifficultyConfig, error) {
	parsed, err := ParseDifficulty(string(diff))
	if err != nil {
		return DifficultyConfig{}, err
	}
	switch parsed {
	case DifficultyEasy:
		return DifficultyConfig{
			Difficulty: DifficultyEasy,
			Size:       5,
			MinDensity: 0.45,
			MaxDensity: 0.65,
		}, nil
	case DifficultyMedium:
		return DifficultyConfig{
			Difficulty: DifficultyMedium,
			Size:       10,
			MinDensity: 0.45,
			MaxDensity: 0.65,
		}, nil
	case DifficultyHard:
		return DifficultyConfig{
			Difficulty: DifficultyHard,
			Size:       15,
			MinDensity: 0.45,
			MaxDensity: 0.65,
		}, nil
	default:
		return DifficultyConfig{}, ErrInvalidDifficulty
	}
}
