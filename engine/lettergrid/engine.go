// Package lettergrid provides a pure standard-library Boggle-style word-hunt engine
// supporting Easy (4x4, 120s, min 3 letters) and Hard (5x5, 180s, min 4 letters) boards
// with QU tile support, deterministic Daily/Practice generation, a prefix-trie DFS solver,
// path validation, length-based scoring, and authoritative session verification.
package lettergrid

import (
	"errors"
	"strings"

	"github.com/gemcdaniel/hearthside/engine/lettergrid/dict"
)

// EngineVersion identifies the Lettergrid engine build version for deterministic Daily generation.
const EngineVersion = "1.0.0"

// Version returns the Lettergrid engine version string.
func Version() string {
	return EngineVersion
}

// Difficulty identifies a Lettergrid board size, minimum word length, and timer tier.
type Difficulty string

const (
	// DifficultyEasy generates a 4x4 board (3-letter minimum, 120s timer, >= 25 valid words).
	DifficultyEasy Difficulty = "easy"
	// DifficultyHard generates a 5x5 board (4-letter minimum, 180s timer, >= 35 valid words).
	DifficultyHard Difficulty = "hard"
)

// DifficultyConfig describes the board size, word-length rules, timer, and minimum word density.
type DifficultyConfig struct {
	Difficulty    Difficulty `json:"difficulty"`
	Size          int        `json:"size"`
	MinWordLen    int        `json:"minWordLen"`
	DurationSec   int        `json:"durationSec"`
	MinBoardWords int        `json:"minBoardWords"`
}

// CellCoord identifies a zero-based cell coordinate (Row, Col) on the grid.
type CellCoord struct {
	Row int `json:"row"`
	Col int `json:"col"`
}

// SolvedWord represents a valid dictionary word discoverable on a board with its score and canonical path.
type SolvedWord struct {
	Word  string      `json:"word"`
	Score int         `json:"score"`
	Path  []CellCoord `json:"path"`
}

// WordSubmission represents a player-submitted word and optional cell path for verification.
type WordSubmission struct {
	Word string      `json:"word,omitempty"`
	Path []CellCoord `json:"path,omitempty"`
}

// ScoredWord represents an accepted word and its authoritative point value.
type ScoredWord struct {
	Word  string `json:"word"`
	Score int    `json:"score"`
}

// Puzzle represents a generated Lettergrid board and summary metadata.
type Puzzle struct {
	ID            string     `json:"id"`
	Difficulty    Difficulty `json:"difficulty"`
	Size          int        `json:"size"`
	MinWordLen    int        `json:"minWordLen"`
	DurationSec   int        `json:"durationSec"`
	Cells         []string   `json:"cells"`
	TotalWords    int        `json:"totalWords"`
	MaxScore      int        `json:"maxScore"`
	Seed          uint64     `json:"seed"`
	DailyDate     string     `json:"dailyDate,omitempty"`
	EngineVersion string     `json:"engineVersion"`
}

// VerifyResult summarizes authoritative session verification for leaderboards and H2H matches.
type VerifyResult struct {
	Valid         bool         `json:"valid"`
	Score         int          `json:"score"`
	WordsFound    int          `json:"wordsFound"`
	AcceptedWords []ScoredWord `json:"acceptedWords"`
}

var (
	// ErrInvalidDifficulty indicates an unsupported difficulty tier.
	ErrInvalidDifficulty = errors.New("invalid lettergrid difficulty")
	// ErrInvalidDate indicates a malformed YYYY-MM-DD calendar date.
	ErrInvalidDate = errors.New("invalid daily date")
	// ErrInvalidPuzzle indicates a malformed board configuration or cell slice.
	ErrInvalidPuzzle = errors.New("invalid lettergrid puzzle")
	// ErrInvalidPath indicates an empty, out-of-bounds, non-adjacent, or cell-reusing path.
	ErrInvalidPath = errors.New("invalid lettergrid path")
	// ErrWordTooShort indicates a word shorter than the board's minimum length.
	ErrWordTooShort = errors.New("word is shorter than minimum length")
	// ErrNotInDictionary indicates a word not present in the embedded English dictionary.
	ErrNotInDictionary = errors.New("word not in dictionary")
	// ErrWordNotOnBoard indicates a word that cannot be traced on the board.
	ErrWordNotOnBoard = errors.New("word not found on board")
	// ErrDuplicateWord indicates a word submitted more than once in the same session.
	ErrDuplicateWord = errors.New("duplicate word submission")
	// ErrInvalidSubmission indicates a malformed submission or mismatched word/path pair.
	ErrInvalidSubmission = errors.New("invalid word submission")
)

// ParseDifficulty normalizes and validates a Lettergrid difficulty string.
func ParseDifficulty(raw string) (Difficulty, error) {
	switch Difficulty(strings.ToLower(strings.TrimSpace(raw))) {
	case DifficultyEasy:
		return DifficultyEasy, nil
	case DifficultyHard:
		return DifficultyHard, nil
	default:
		return "", ErrInvalidDifficulty
	}
}

// ConfigForDifficulty returns the rule configuration for the requested difficulty tier.
func ConfigForDifficulty(diff Difficulty) (DifficultyConfig, error) {
	parsed, err := ParseDifficulty(string(diff))
	if err != nil {
		return DifficultyConfig{}, err
	}
	switch parsed {
	case DifficultyEasy:
		return DifficultyConfig{
			Difficulty:    DifficultyEasy,
			Size:          4,
			MinWordLen:    3,
			DurationSec:   120,
			MinBoardWords: 25,
		}, nil
	case DifficultyHard:
		return DifficultyConfig{
			Difficulty:    DifficultyHard,
			Size:          5,
			MinWordLen:    4,
			DurationSec:   180,
			MinBoardWords: 35,
		}, nil
	default:
		return DifficultyConfig{}, ErrInvalidDifficulty
	}
}

// ScoreLength returns the standard Boggle-style point value for a word of the given letter length:
// 3-4 letters = 1, 5 = 2, 6 = 3, 7 = 5, 8+ = 11.
func ScoreLength(length int) int {
	switch {
	case length < 3:
		return 0
	case length <= 4:
		return 1
	case length == 5:
		return 2
	case length == 6:
		return 3
	case length == 7:
		return 5
	default:
		return 11
	}
}

// ScoreWord normalizes word and returns its point value if it meets minWordLen, or 0 otherwise.
func ScoreWord(word string, minWordLen int) int {
	norm, ok := dict.NormalizeWord(word)
	if !ok || len(norm) < minWordLen || len(norm) < 3 {
		return 0
	}
	return ScoreLength(len(norm))
}
