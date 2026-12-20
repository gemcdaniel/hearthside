package leaderboards

import "errors"

// Domain errors returned by Service methods.
var (
	ErrNotFound        = errors.New("not found")
	ErrPuzzleNotFound  = errors.New("puzzle not found")
	ErrInvalidInput    = errors.New("invalid leaderboard input")
	ErrInvalidSolution = errors.New("submitted solution does not match puzzle solution")
)

// Leaderboard constraints and game modes (D35–D37, D64).
const (
	GameSudoku     = "sudoku"
	GameWordtiles  = "wordtiles"
	GameWordsearch = "wordsearch"
	GameLettergrid = "lettergrid"
	GameNonograms  = "nonograms"
	GameClearings  = "clearings"
	GameCrowns     = "crowns"

	ModeStandard = "standard"
	ModeDaily    = "daily"

	MinElapsedMs int64 = 1_000
	MaxElapsedMs int64 = 86_400_000
)

// FoundSelection identifies a straight-line start/end coordinate pair for a Word Search word.
type FoundSelection struct {
	StartRow int `json:"startRow"`
	StartCol int `json:"startCol"`
	EndRow   int `json:"endRow"`
	EndCol   int `json:"endCol"`
}

// LettergridCellCoord identifies a zero-based (row, col) cell coordinate on a Lettergrid board.
type LettergridCellCoord struct {
	Row int `json:"row"`
	Col int `json:"col"`
}

// LettergridSubmission represents a player-submitted word/path pair for authoritative verification.
type LettergridSubmission struct {
	Word string                `json:"word,omitempty"`
	Path []LettergridCellCoord `json:"path,omitempty"`
}

// SubmitResultInput describes a completed puzzle submission to verify and record.
type SubmitResultInput struct {
	GameID          string                 `json:"gameId"`
	PuzzleID        string                 `json:"puzzleId"`
	Mode            string                 `json:"mode"`
	DailyDate       string                 `json:"dailyDate,omitempty"`
	Difficulty      string                 `json:"difficulty,omitempty"`
	SolutionGrid    string                 `json:"solutionGrid,omitempty"`
	Guesses         []string               `json:"guesses,omitempty"`
	HardMode        bool                   `json:"hardMode,omitempty"`
	FoundSelections []FoundSelection       `json:"foundSelections,omitempty"`
	Submissions     []LettergridSubmission `json:"submissions,omitempty"`
	Grid            []bool                 `json:"grid,omitempty"`
	Revealed        []bool                 `json:"revealed,omitempty"`
	Crowns          []bool                 `json:"crowns,omitempty"`
	ElapsedMs       int64                  `json:"elapsedMs"`
	HintsUsed       int                    `json:"hintsUsed"`
	CompletedAt     string                 `json:"completedAt,omitempty"`
}

// LeaderboardEntry is a zero-PII ranked entry row (never exposing emails or Google subjects).
type LeaderboardEntry struct {
	Rank           int    `json:"rank"`
	UserID         string `json:"userId"`
	Nickname       string `json:"nickname"`
	AvatarSource   string `json:"avatarSource"`
	PresetAvatarID string `json:"presetAvatarId"`
	AvatarURL      string `json:"avatarUrl,omitempty"`
	Accent         string `json:"accent"`
	IsChild        bool   `json:"isChild"`
	ElapsedMs      int64  `json:"elapsedMs"`
	HintsUsed      int    `json:"hintsUsed"`
	GuessesUsed    *int   `json:"guessesUsed,omitempty"`
	MaxGuesses     *int   `json:"maxGuesses,omitempty"`
	HardMode       *bool  `json:"hardMode,omitempty"`
	Score          *int   `json:"score,omitempty"`
	WordsFound     *int   `json:"wordsFound,omitempty"`
	CompletedAt    string `json:"completedAt"`
}

// SubmitResultResponse reports whether a verified completion created the canonical lock entry.
type SubmitResultResponse struct {
	Created      bool             `json:"created"`
	Entry        LeaderboardEntry `json:"entry"`
	Rank         int              `json:"rank"`
	TotalEntries int              `json:"totalEntries"`
}

// QueryOptions configures filter options on leaderboard queries.
type QueryOptions struct {
	GameID       string
	NoHintsOnly  bool
	HardModeOnly bool
}

// DailyQueryOptions configures a Daily leaderboard query.
type DailyQueryOptions struct {
	GameID       string
	Date         string
	Difficulty   string
	NoHintsOnly  bool
	HardModeOnly bool
}

// DailyLeaderboardResponse returns the ranked unified Family Daily leaderboard.
type DailyLeaderboardResponse struct {
	GameID       string             `json:"gameId"`
	Date         string             `json:"date"`
	Difficulty   string             `json:"difficulty"`
	NoHintsOnly  bool               `json:"noHintsOnly"`
	HardModeOnly bool               `json:"hardModeOnly,omitempty"`
	Entries      []LeaderboardEntry `json:"entries"`
}

// PuzzleLeaderboardResponse returns the ranked leaderboard for a specific puzzleId.
type PuzzleLeaderboardResponse struct {
	GameID       string             `json:"gameId"`
	PuzzleID     string             `json:"puzzleId"`
	NoHintsOnly  bool               `json:"noHintsOnly"`
	HardModeOnly bool               `json:"hardModeOnly,omitempty"`
	Entries      []LeaderboardEntry `json:"entries"`
}

// DailyTierStatus holds one user's Daily completion status for a difficulty or mode tier.
type DailyTierStatus struct {
	Solved      bool   `json:"solved"`
	ElapsedMs   *int64 `json:"elapsedMs,omitempty"`
	HintsUsed   *int   `json:"hintsUsed,omitempty"`
	GuessesUsed *int   `json:"guessesUsed,omitempty"`
	MaxGuesses  *int   `json:"maxGuesses,omitempty"`
	HardMode    *bool  `json:"hardMode,omitempty"`
	Score       *int   `json:"score,omitempty"`
	WordsFound  *int   `json:"wordsFound,omitempty"`
	CompletedAt string `json:"completedAt,omitempty"`
}

// DailyUserSummary summarizes one approved family member's Today's Family Daily progress.
type DailyUserSummary struct {
	UserID         string                     `json:"userId"`
	Nickname       string                     `json:"nickname"`
	AvatarSource   string                     `json:"avatarSource"`
	PresetAvatarID string                     `json:"presetAvatarId"`
	AvatarURL      string                     `json:"avatarUrl,omitempty"`
	Accent         string                     `json:"accent"`
	IsChild        bool                       `json:"isChild"`
	Easy           DailyTierStatus            `json:"easy"`
	Medium         DailyTierStatus            `json:"medium"`
	Hard           DailyTierStatus            `json:"hard"`
	Tiers          map[string]DailyTierStatus `json:"tiers,omitempty"`
}

// DailySummaryResponse summarizes Daily Puzzle progress across all approved family accounts.
type DailySummaryResponse struct {
	GameID string             `json:"gameId"`
	Date   string             `json:"date"`
	Users  []DailyUserSummary `json:"users"`
}
