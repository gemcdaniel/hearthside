// Package crowns provides a pure standard-library Crowns (Queens / Star Battle) logic engine
// supporting Easy (6x6), Medium (8x8), and Hard (10x10) boards with 4-connected contiguous
// regions verified to have exact solution count == 1, conflict detection, and authoritative
// solution verification.
package crowns

import (
	"errors"
	"strings"
)

// EngineVersion identifies the Crowns engine version for deterministic Daily generation.
const EngineVersion = "1.0.0"

// Version returns the Crowns engine version string.
func Version() string {
	return EngineVersion
}

// Difficulty identifies a Crowns board size tier.
type Difficulty string

const (
	// DifficultyEasy generates a 6x6 board (6 regions, 6 crowns).
	DifficultyEasy Difficulty = "easy"
	// DifficultyMedium generates an 8x8 board (8 regions, 8 crowns).
	DifficultyMedium Difficulty = "medium"
	// DifficultyHard generates a 10x10 board (10 regions, 10 crowns).
	DifficultyHard Difficulty = "hard"
)

// DifficultyConfig describes the board dimensions for a difficulty tier.
type DifficultyConfig struct {
	Difficulty Difficulty `json:"difficulty"`
	Size       int        `json:"size"`
}

// Puzzle represents a generated Crowns board and its unique canonical solution.
type Puzzle struct {
	ID            string     `json:"id"`
	Difficulty    Difficulty `json:"difficulty"`
	Size          int        `json:"size"`
	Regions       []int      `json:"regions"`
	Solution      []int      `json:"solution,omitempty"`
	Seed          uint64     `json:"seed"`
	DailyDate     string     `json:"dailyDate,omitempty"`
	EngineVersion string     `json:"engineVersion"`
}

// PublicCopy returns a copy of p with Solution omitted for spoiler-free broadcasts.
func (p Puzzle) PublicCopy() Puzzle {
	pub := p
	pub.Regions = append([]int(nil), p.Regions...)
	pub.Solution = nil
	return pub
}

var (
	// ErrInvalidDifficulty indicates an unsupported difficulty tier.
	ErrInvalidDifficulty = errors.New("invalid crowns difficulty")
	// ErrInvalidDate indicates a malformed YYYY-MM-DD calendar date.
	ErrInvalidDate = errors.New("invalid daily date")
	// ErrInvalidBoard indicates invalid board dimensions or mismatched slice lengths.
	ErrInvalidBoard = errors.New("invalid crowns board")
	// ErrGenerationFailed indicates the generator exceeded its attempt limit without finding a unique board.
	ErrGenerationFailed = errors.New("failed to generate unique crowns board")
)

// ParseDifficulty normalizes and validates a Crowns difficulty string.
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

// ConfigForDifficulty returns the board size for diff.
func ConfigForDifficulty(diff Difficulty) (DifficultyConfig, error) {
	parsed, err := ParseDifficulty(string(diff))
	if err != nil {
		return DifficultyConfig{}, err
	}
	switch parsed {
	case DifficultyEasy:
		return DifficultyConfig{Difficulty: DifficultyEasy, Size: 6}, nil
	case DifficultyMedium:
		return DifficultyConfig{Difficulty: DifficultyMedium, Size: 8}, nil
	case DifficultyHard:
		return DifficultyConfig{Difficulty: DifficultyHard, Size: 10}, nil
	default:
		return DifficultyConfig{}, ErrInvalidDifficulty
	}
}
