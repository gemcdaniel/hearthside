// Package wordtiles provides a pure standard-library Wordtiles game engine covering
// 4-letter (kid-friendly), 5-letter, 6-letter, and Quordle modes, Hard Mode validation,
// deterministic Daily/Practice puzzle selection, and authoritative session verification.
package wordtiles

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/wordtiles/dict"
)

// EngineVersion identifies the Wordtiles engine build version for deterministic puzzle generation.
const EngineVersion = "1.0.0"

// QuordleMaxGuesses is the maximum number of guesses permitted in Quordle mode.
const QuordleMaxGuesses = 9

// StandardMaxGuesses is the maximum number of guesses permitted in single-board 4/5/6-letter modes.
const StandardMaxGuesses = 6

// Mode identifies a supported Wordtiles game mode.
type Mode string

const (
	// Mode4Letter plays a single 4-letter kid-friendly board in up to 6 guesses.
	Mode4Letter Mode = "4-letter"
	// Mode5Letter plays a single 5-letter standard board in up to 6 guesses.
	Mode5Letter Mode = "5-letter"
	// Mode6Letter plays a single 6-letter standard board in up to 6 guesses.
	Mode6Letter Mode = "6-letter"
	// ModeQuordle plays 4 simultaneous 5-letter boards in up to 9 guesses.
	ModeQuordle Mode = "quordle"
)

// TileState describes the evaluation result for a single guessed letter position.
type TileState string

const (
	// TileAbsent indicates the letter is not present (or excess occurrences already matched).
	TileAbsent TileState = "absent"
	// TilePresent indicates the letter exists in the target at another position.
	TilePresent TileState = "present"
	// TileCorrect indicates the letter matches the target at the exact position.
	TileCorrect TileState = "correct"
)

// GameStatus describes the outcome or progress of a Wordtiles match.
type GameStatus string

const (
	// StatusPlaying indicates the match is still in progress.
	StatusPlaying GameStatus = "playing"
	// StatusWon indicates all target board(s) were solved within the guess limit.
	StatusWon GameStatus = "won"
	// StatusLost indicates the guess budget was exhausted without solving all board(s).
	StatusLost GameStatus = "lost"
)

// ModeConfig describes structural limits for a Wordtiles mode.
type ModeConfig struct {
	Mode       Mode `json:"mode"`
	WordLength int  `json:"wordLength"`
	BoardCount int  `json:"boardCount"`
	MaxGuesses int  `json:"maxGuesses"`
}

var (
	// ErrInvalidMode indicates an unsupported game mode identifier.
	ErrInvalidMode = errors.New("invalid wordtiles mode")
	// ErrInvalidWord indicates a non-ASCII or malformed word.
	ErrInvalidWord = errors.New("invalid wordtiles word")
	// ErrInvalidGuess indicates a guess missing from the mode's dictionary.
	ErrInvalidGuess = errors.New("guess is not in dictionary")
	// ErrLengthMismatch indicates target and guess lengths differ or do not match the mode.
	ErrLengthMismatch = errors.New("word length mismatch")
	// ErrInvalidDate indicates a malformed YYYY-MM-DD calendar date.
	ErrInvalidDate = errors.New("invalid daily date")
	// ErrTooManyGuesses indicates guesses exceeded the mode's guess limit.
	ErrTooManyGuesses = errors.New("too many guesses for mode")
	// ErrExtraGuessesAfterWin indicates additional guesses were supplied after winning.
	ErrExtraGuessesAfterWin = errors.New("extra guesses supplied after match was won")
	// ErrInvalidTargetCount indicates the target slice count does not match the mode's board count.
	ErrInvalidTargetCount = errors.New("invalid target count for mode")
)

// Version returns the current Wordtiles engine version.
func Version() string {
	return EngineVersion
}

// ConfigForMode returns the configuration for a supported Wordtiles mode.
func ConfigForMode(mode Mode) (ModeConfig, error) {
	switch mode {
	case Mode4Letter:
		return ModeConfig{
			Mode:       Mode4Letter,
			WordLength: 4,
			BoardCount: 1,
			MaxGuesses: StandardMaxGuesses,
		}, nil
	case Mode5Letter:
		return ModeConfig{
			Mode:       Mode5Letter,
			WordLength: 5,
			BoardCount: 1,
			MaxGuesses: StandardMaxGuesses,
		}, nil
	case Mode6Letter:
		return ModeConfig{
			Mode:       Mode6Letter,
			WordLength: 6,
			BoardCount: 1,
			MaxGuesses: StandardMaxGuesses,
		}, nil
	case ModeQuordle:
		return ModeConfig{
			Mode:       ModeQuordle,
			WordLength: 5,
			BoardCount: 4,
			MaxGuesses: QuordleMaxGuesses,
		}, nil
	default:
		return ModeConfig{}, ErrInvalidMode
	}
}

// NormalizeWord trims whitespace, uppercases ASCII letters, and validates A-Z only.
func NormalizeWord(raw string) (string, bool) {
	return dict.NormalizeWord(raw)
}

// IsValidGuess reports whether word is a valid dictionary guess for the given word length (4, 5, or 6).
func IsValidGuess(length int, word string) bool {
	return dict.IsValidGuess(length, word)
}

// IsValidAnswer reports whether word belongs to the answer dictionary for the given word length (4, 5, or 6).
func IsValidAnswer(length int, word string) bool {
	return dict.IsValidAnswer(length, word)
}
