// Package challenges implements Custom Family Word Challenges (D56, D64) for approved family accounts.
package challenges

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/wordtiles"
)

// Domain errors returned by Service methods.
var (
	ErrNotFound          = errors.New("challenge not found")
	ErrInvalidInput      = errors.New("invalid challenge input")
	ErrInvalidWord       = errors.New("word is not in the dictionary")
	ErrCreatorCannotPlay = errors.New("challenge creator cannot play their own challenge")
	ErrHardModeViolation = errors.New("guess violates Hard Mode clues")
	ErrAlreadyCompleted  = errors.New("challenge attempt is already completed")
	ErrForbidden         = errors.New("not permitted to modify this challenge")
)

// HardModeError wraps ErrHardModeViolation with a player-facing clue message.
type HardModeError struct {
	Message string
}

// Error implements error.
func (e *HardModeError) Error() string {
	return e.Message
}

// Unwrap allows errors.Is(err, ErrHardModeViolation).
func (e *HardModeError) Unwrap() error {
	return ErrHardModeViolation
}

// PlayerInfo holds zero-PII user metadata for challenge creators and participants.
type PlayerInfo struct {
	UserID         string `json:"userId"`
	Nickname       string `json:"nickname"`
	AvatarSource   string `json:"avatarSource"`
	PresetAvatarID string `json:"presetAvatarId"`
	AvatarURL      string `json:"avatarUrl,omitempty"`
	Accent         string `json:"accent"`
	IsChild        bool   `json:"isChild"`
}

// ResultRow represents one finished family member's outcome on a challenge.
type ResultRow struct {
	PlayerInfo
	Status      string `json:"status"`
	GuessesUsed int    `json:"guessesUsed"`
	ElapsedMs   int64  `json:"elapsedMs"`
	CompletedAt string `json:"completedAt"`
}

// ChallengeSummary describes an active family challenge and the requesting user's progress.
type ChallengeSummary struct {
	ID            string      `json:"id"`
	Creator       PlayerInfo  `json:"creator"`
	Mode          string      `json:"mode"`
	WordLength    int         `json:"wordLength"`
	MaxGuesses    int         `json:"maxGuesses"`
	HardMode      bool        `json:"hardMode"`
	CreatedAt     string      `json:"createdAt"`
	IsCreator     bool        `json:"isCreator"`
	CanArchive    bool        `json:"canArchive"`
	MyStatus      string      `json:"myStatus"`
	MyGuessesUsed int         `json:"myGuessesUsed"`
	MyElapsedMs   int64       `json:"myElapsedMs"`
	Results       []ResultRow `json:"results"`
	SecretWord    string      `json:"secretWord,omitempty"`
}

// ChallengeDetail includes the requesting user's evaluated guess rows for resume/play.
type ChallengeDetail struct {
	ChallengeSummary
	Rows []wordtiles.EvaluatedGuess `json:"rows"`
}

// CreateInput holds parameters for creating a Family Word Challenge.
type CreateInput struct {
	Mode       string `json:"mode"`
	SecretWord string `json:"secretWord"`
	HardMode   bool   `json:"hardMode"`
}

// SubmitGuessInput holds parameters for submitting a guess on a Family Word Challenge.
type SubmitGuessInput struct {
	Word      string `json:"word"`
	ElapsedMs int64  `json:"elapsedMs"`
}
