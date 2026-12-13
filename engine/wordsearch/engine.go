// Package wordsearch provides a pure standard-library Word Search engine supporting
// Easy (8x8), Medium (10x10), and Hard (12x12) difficulties, curated family-safe themed
// word packs, deterministic Daily/Practice generation, and authoritative session verification.
package wordsearch

import (
	"errors"
	"strings"
)

// EngineVersion identifies the Word Search engine build version for deterministic Daily generation.
const EngineVersion = "1.0.0"

// Version returns the Word Search engine version string.
func Version() string {
	return EngineVersion
}

// Difficulty identifies a Word Search grid size and directional rule tier.
type Difficulty string

const (
	// DifficultyEasy generates an 8x8 grid with 6-8 words (horizontal L->R and vertical T->B only).
	DifficultyEasy Difficulty = "easy"
	// DifficultyMedium generates a 10x10 grid with 10-12 words (horizontal, vertical, forward diagonals).
	DifficultyMedium Difficulty = "medium"
	// DifficultyHard generates a 12x12 grid with 12-15 words across all 8 directions.
	DifficultyHard Difficulty = "hard"
)

// Direction represents a unit step (DRow, DCol) on the letter grid.
type Direction struct {
	DRow int `json:"dRow"`
	DCol int `json:"dCol"`
}

// Coord identifies a zero-based cell coordinate (Row, Col) on the grid.
type Coord struct {
	Row int `json:"row"`
	Col int `json:"col"`
}

// Placement records the authoritative start and end coordinates of a target word on the grid.
type Placement struct {
	Word  string `json:"word"`
	Start Coord  `json:"start"`
	End   Coord  `json:"end"`
}

// Selection represents a player's straight-line drag or tap-to-select attempt.
type Selection struct {
	Start Coord `json:"start"`
	End   Coord `json:"end"`
}

// DifficultyConfig describes the grid dimensions, word count bounds, and allowed directions for a tier.
type DifficultyConfig struct {
	Difficulty Difficulty  `json:"difficulty"`
	Rows       int         `json:"rows"`
	Cols       int         `json:"cols"`
	MinWords   int         `json:"minWords"`
	MaxWords   int         `json:"maxWords"`
	MaxWordLen int         `json:"maxWordLen"`
	Directions []Direction `json:"directions"`
}

// Puzzle represents a generated Word Search board, target words, and canonical placements.
type Puzzle struct {
	ID            string      `json:"id"`
	Difficulty    Difficulty  `json:"difficulty"`
	Theme         string      `json:"theme"`
	ThemeName     string      `json:"themeName"`
	Rows          int         `json:"rows"`
	Cols          int         `json:"cols"`
	Grid          []string    `json:"grid"`
	Words         []string    `json:"words"`
	Placements    []Placement `json:"placements,omitempty"`
	Seed          uint64      `json:"seed"`
	DailyDate     string      `json:"dailyDate,omitempty"`
	EngineVersion string      `json:"engineVersion"`
}

// PublicCopy returns a copy of Puzzle with canonical Placements stripped for client distribution.
func (p Puzzle) PublicCopy() Puzzle {
	out := p
	out.Placements = nil
	if len(p.Grid) > 0 {
		out.Grid = make([]string, len(p.Grid))
		copy(out.Grid, p.Grid)
	}
	if len(p.Words) > 0 {
		out.Words = make([]string, len(p.Words))
		copy(out.Words, p.Words)
	}
	return out
}

// VerifyResult summarizes authoritative session verification for leaderboards and H2H races.
type VerifyResult struct {
	Valid        bool     `json:"valid"`
	FoundWords   []string `json:"foundWords"`
	MissingWords []string `json:"missingWords,omitempty"`
}

var (
	// ErrInvalidDifficulty indicates an unsupported difficulty tier.
	ErrInvalidDifficulty = errors.New("invalid wordsearch difficulty")
	// ErrInvalidTheme indicates an unknown theme identifier.
	ErrInvalidTheme = errors.New("invalid wordsearch theme")
	// ErrInvalidDate indicates a malformed YYYY-MM-DD calendar date.
	ErrInvalidDate = errors.New("invalid daily date")
	// ErrInvalidPuzzle indicates a malformed grid or word list.
	ErrInvalidPuzzle = errors.New("invalid wordsearch puzzle")
	// ErrInvalidSelection indicates a non-straight, out-of-bounds, or non-target selection.
	ErrInvalidSelection = errors.New("selection does not match a target word")
	// ErrDuplicateWord indicates the same target word was submitted multiple times.
	ErrDuplicateWord = errors.New("duplicate word selection")
	// ErrIncompleteSession indicates one or more target words remain unfound.
	ErrIncompleteSession = errors.New("wordsearch session incomplete")
)

var (
	easyDirections = []Direction{
		{DRow: 0, DCol: 1}, // Left -> Right
		{DRow: 1, DCol: 0}, // Top -> Bottom
	}
	mediumDirections = []Direction{
		{DRow: 0, DCol: 1},  // Left -> Right
		{DRow: 1, DCol: 0},  // Top -> Bottom
		{DRow: 1, DCol: 1},  // Diagonal Down-Right
		{DRow: -1, DCol: 1}, // Diagonal Up-Right
	}
	hardDirections = []Direction{
		{DRow: 0, DCol: 1},   // Right
		{DRow: 0, DCol: -1},  // Left
		{DRow: 1, DCol: 0},   // Down
		{DRow: -1, DCol: 0},  // Up
		{DRow: 1, DCol: 1},   // Down-Right
		{DRow: 1, DCol: -1},  // Down-Left
		{DRow: -1, DCol: 1},  // Up-Right
		{DRow: -1, DCol: -1}, // Up-Left
	}
)

// ParseDifficulty normalizes and validates a difficulty tier string.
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

// ConfigForDifficulty returns the grid dimensions, word count bounds, and allowed directions.
func ConfigForDifficulty(diff Difficulty) (DifficultyConfig, error) {
	switch diff {
	case DifficultyEasy:
		dirs := make([]Direction, len(easyDirections))
		copy(dirs, easyDirections)
		return DifficultyConfig{
			Difficulty: DifficultyEasy,
			Rows:       8,
			Cols:       8,
			MinWords:   6,
			MaxWords:   8,
			MaxWordLen: 7,
			Directions: dirs,
		}, nil
	case DifficultyMedium:
		dirs := make([]Direction, len(mediumDirections))
		copy(dirs, mediumDirections)
		return DifficultyConfig{
			Difficulty: DifficultyMedium,
			Rows:       10,
			Cols:       10,
			MinWords:   10,
			MaxWords:   12,
			MaxWordLen: 9,
			Directions: dirs,
		}, nil
	case DifficultyHard:
		dirs := make([]Direction, len(hardDirections))
		copy(dirs, hardDirections)
		return DifficultyConfig{
			Difficulty: DifficultyHard,
			Rows:       12,
			Cols:       12,
			MinWords:   12,
			MaxWords:   15,
			MaxWordLen: 10,
			Directions: dirs,
		}, nil
	default:
		return DifficultyConfig{}, ErrInvalidDifficulty
	}
}
