package rooms

import (
	"errors"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gemcdaniel/hearthside/engine/clearings"
	"github.com/gemcdaniel/hearthside/engine/crowns"
	"github.com/gemcdaniel/hearthside/engine/lettergrid"
	"github.com/gemcdaniel/hearthside/engine/nonograms"
	"github.com/gemcdaniel/hearthside/engine/sudoku"
	"github.com/gemcdaniel/hearthside/engine/wordsearch"
	"github.com/gemcdaniel/hearthside/engine/wordtiles"
)

// Supported room game identifiers.
const (
	GameSudoku     = "sudoku"
	GameWordtiles  = "wordtiles"
	GameWordsearch = "wordsearch"
	GameLettergrid = "lettergrid"
	GameNonograms  = "nonograms"
	GameClearings  = "clearings"
	GameCrowns     = "crowns"
)

// Room configuration defaults and capacity limits.
const (
	MaxPlayers               = 4
	MinPlayersToStart        = 2
	DefaultCountdownDuration = 3 * time.Second
	DefaultReconnectGrace    = 60 * time.Second
	DefaultIdleRoomTTL       = 30 * time.Minute
	DefaultEmptyRoomTTL      = 2 * time.Minute
	DefaultSweepInterval     = 30 * time.Second
	MaxRooms                 = 500

	canonicalTimestampLayout = "2006-01-02T15:04:05.000000Z"
	sendBufferSize           = 32
)

// Domain sentinel errors returned by Manager operations.
var (
	ErrRoomNotFound      = errors.New("room not found")
	ErrInvalidRoomCode   = errors.New("invalid room code")
	ErrRoomFull          = errors.New("room is full")
	ErrMatchInProgress   = errors.New("match already in progress")
	ErrNotHost           = errors.New("only the room host can perform this action")
	ErrNotEnoughPlayers  = errors.New("at least 2 connected players are required to start")
	ErrNotAllReady       = errors.New("all connected players must be ready")
	ErrInvalidState      = errors.New("action not allowed in current room state")
	ErrInvalidInput      = errors.New("invalid room input")
	ErrInvalidSolution   = errors.New("solution does not match puzzle")
	ErrInvalidWord       = errors.New("word is not in the dictionary")
	ErrHardModeViolation = errors.New("guess violates Hard Mode clues")
	ErrPlayerNotInRoom   = errors.New("player is not seated in room")
	ErrPlayerForfeited   = errors.New("player seat was forfeited")
	ErrTooManyRooms      = errors.New("server room capacity reached")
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

// RoomState represents the lifecycle phase of a head-to-head race room.
type RoomState string

const (
	// StateLobby collects 2-4 players and host rules before a match starts.
	StateLobby RoomState = "lobby"
	// StateCountdown is the synchronized 3-second pre-start window carrying clues and startAt.
	StateCountdown RoomState = "countdown"
	// StatePlaying marks active independent solving until completion or forfeit.
	StatePlaying RoomState = "playing"
	// StateFinished marks completed podium standings ready for rematch or exit.
	StateFinished RoomState = "finished"
)

// PlayerStatus tracks an individual racer's lifecycle within the current match.
type PlayerStatus string

const (
	// PlayerActive means the player is seated in lobby or currently solving.
	PlayerActive PlayerStatus = "active"
	// PlayerFinished means the player solved the puzzle and passed server verification.
	PlayerFinished PlayerStatus = "finished"
	// PlayerDNF means a Wordtiles racer exhausted all guesses without solving.
	PlayerDNF PlayerStatus = "dnf"
	// PlayerForfeited means the player left or exceeded the disconnect grace window mid-match.
	PlayerForfeited PlayerStatus = "forfeited"
)

// WebSocket wire message types exchanged between client and server.
const (
	MsgTypeRoomState      = "room_state"
	MsgTypeError          = "error"
	MsgTypeReady          = "ready"
	MsgTypeUpdateSettings = "update_settings"
	MsgTypeStartMatch     = "start_match"
	MsgTypeProgress       = "progress"
	MsgTypeSubmitSolution = "submit_solution"
	MsgTypeSubmitGuess    = "submit_guess"
	MsgTypeSubmitWord     = "submit_word"
	MsgTypeRevealCell     = "reveal_cell"
	MsgTypeChordCell      = "chord_cell"
	MsgTypeFinishEarly    = "finish_early"
	MsgTypeRematch        = "rematch"
	MsgTypeLeave          = "leave"
)

// CreateRoomOptions configures a new Sudoku, Wordtiles, or Word Search Head-to-Head room.
type CreateRoomOptions struct {
	GameID          string
	Difficulty      string
	HintsAllowed    bool
	WordtilesMode   string
	HardMode        bool
	WordsearchTheme string
}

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

// LettergridPuzzleSnapshot contains public Lettergrid board metadata and cells.
type LettergridPuzzleSnapshot struct {
	PuzzleID    string                `json:"puzzleId"`
	Difficulty  lettergrid.Difficulty `json:"difficulty"`
	Size        int                   `json:"size"`
	MinWordLen  int                   `json:"minWordLen"`
	DurationSec int                   `json:"durationSec"`
	Cells       []string              `json:"cells"`
	TotalWords  int                   `json:"totalWords"`
	MaxScore    int                   `json:"maxScore"`
}

// LettergridFoundWord represents a player's validated word, score, and traced path.
type LettergridFoundWord struct {
	Word  string                `json:"word"`
	Score int                   `json:"score"`
	Path  []LettergridCellCoord `json:"path"`
}

// LettergridPlayerView holds the receiving player's own validated Lettergrid state.
type LettergridPlayerView struct {
	FoundWords []LettergridFoundWord `json:"foundWords"`
	Score      int                   `json:"score"`
}

// LettergridPlayerBreakdown summarizes one player's unique and shared words on the Match Podium.
type LettergridPlayerBreakdown struct {
	ProfileID   string                  `json:"profileId"`
	Nickname    string                  `json:"nickname"`
	UniqueWords []lettergrid.ScoredWord `json:"uniqueWords"`
	SharedWords []lettergrid.ScoredWord `json:"sharedWords"`
}

// LettergridMatchBreakdown is broadcast on match finish with unique/shared/missed words.
type LettergridMatchBreakdown struct {
	TotalPossibleWords int                         `json:"totalPossibleWords"`
	Players            []LettergridPlayerBreakdown `json:"players"`
	TopMissedWords     []lettergrid.ScoredWord     `json:"topMissedWords"`
}

// NonogramsPuzzleSnapshot contains public Nonograms clues while playing.
// Title, Category, and Solution are omitted until the receiving player finishes (D61).
type NonogramsPuzzleSnapshot struct {
	PuzzleID    string               `json:"puzzleId"`
	Difficulty  nonograms.Difficulty `json:"difficulty"`
	Size        int                  `json:"size"`
	RowClues    [][]int              `json:"rowClues"`
	ColClues    [][]int              `json:"colClues"`
	TotalFilled int                  `json:"totalFilled"`
	Title       string               `json:"title,omitempty"`
	Category    string               `json:"category,omitempty"`
	Solution    []bool               `json:"solution,omitempty"`
}

// ClearingsPuzzleSnapshot contains public Clearings board metadata (never mines while playing, D62).
type ClearingsPuzzleSnapshot struct {
	PuzzleID   string               `json:"puzzleId"`
	Difficulty clearings.Difficulty `json:"difficulty"`
	Rows       int                  `json:"rows"`
	Cols       int                  `json:"cols"`
	MineCount  int                  `json:"mineCount"`
	StartRow   int                  `json:"startRow"`
	StartCol   int                  `json:"startCol"`
	TotalSafe  int                  `json:"totalSafe"`
}

// ClearingsPlayerView holds the receiving player's own revealed Clearings state.
// AdjacentCounts is masked (-1) for unrevealed cells; Mines is omitted while active.
type ClearingsPlayerView struct {
	Revealed       []bool `json:"revealed"`
	AdjacentCounts []int  `json:"adjacentCounts"`
	HitMineIndex   *int   `json:"hitMineIndex,omitempty"`
	Mines          []bool `json:"mines,omitempty"`
}

// CrownsPuzzleSnapshot contains public Crowns board metadata (strictly omitting Solution, D63).
type CrownsPuzzleSnapshot struct {
	PuzzleID   string            `json:"puzzleId"`
	Difficulty crowns.Difficulty `json:"difficulty"`
	Size       int               `json:"size"`
	Regions    []int             `json:"regions"`
}

// WordsearchPuzzleSnapshot contains public Word Search race grid and words (never canonical placements).
type WordsearchPuzzleSnapshot struct {
	PuzzleID   string                `json:"puzzleId"`
	Difficulty wordsearch.Difficulty `json:"difficulty"`
	Theme      string                `json:"theme"`
	ThemeName  string                `json:"themeName"`
	Rows       int                   `json:"rows"`
	Cols       int                   `json:"cols"`
	Grid       []string              `json:"grid"`
	Words      []string              `json:"words"`
}

// WordtilesPuzzleSnapshot contains ONLY public Wordtiles race metadata (never targets).
type WordtilesPuzzleSnapshot struct {
	PuzzleID   string         `json:"puzzleId"`
	Mode       wordtiles.Mode `json:"mode"`
	WordLength int            `json:"wordLength"`
	BoardCount int            `json:"boardCount"`
	MaxGuesses int            `json:"maxGuesses"`
	HardMode   bool           `json:"hardMode"`
}

// WordtilesPlayerView holds the receiving player's own evaluated Wordtiles state.
// Targets is omitted while the player is still actively playing.
type WordtilesPlayerView struct {
	Guesses []string                      `json:"guesses"`
	Rows    []wordtiles.EvaluatedGuess    `json:"rows"`
	Boards  []wordtiles.QuordleBoardState `json:"boards"`
	Targets []string                      `json:"targets,omitempty"`
}

// PlayerIdentity describes a verified approved user joining or hosting a room (zero PII).
type PlayerIdentity struct {
	ProfileID   string
	Nickname    string
	AvatarID    string
	AvatarURL   string
	AccentColor string
	IsChild     bool
}

// PuzzleSnapshot contains ONLY the public puzzle metadata and clues sent to clients (never solution).
type PuzzleSnapshot struct {
	PuzzleID     string            `json:"puzzleId"`
	Difficulty   sudoku.Difficulty `json:"difficulty"`
	Clues        string            `json:"clues"`
	HintsAllowed bool              `json:"hintsAllowed"`
}

// PlayerSnapshot carries spoiler-free racer state broadcast to all players in the room.
type PlayerSnapshot struct {
	ProfileID         string                  `json:"profileId"`
	Nickname          string                  `json:"nickname"`
	AvatarID          string                  `json:"avatarId"`
	AvatarURL         string                  `json:"avatarUrl,omitempty"`
	AccentColor       string                  `json:"accentColor"`
	IsChild           bool                    `json:"isChild"`
	IsHost            bool                    `json:"isHost"`
	Connected         bool                    `json:"connected"`
	Ready             bool                    `json:"ready"`
	Progress          int                     `json:"progress"`
	GuessesUsed       int                     `json:"guessesUsed,omitempty"`
	MaxGuesses        int                     `json:"maxGuesses,omitempty"`
	Pips              [][]wordtiles.TileState `json:"pips,omitempty"`
	FoundCount        int                     `json:"foundCount,omitempty"`
	TotalWords        int                     `json:"totalWords,omitempty"`
	Score             int                     `json:"score,omitempty"`
	WordsFound        int                     `json:"wordsFound,omitempty"`
	Status            PlayerStatus            `json:"status"`
	Rank              *int                    `json:"rank,omitempty"`
	ElapsedMs         *int64                  `json:"elapsedMs,omitempty"`
	FinishedAt        *string                 `json:"finishedAt,omitempty"`
	ReconnectDeadline *string                 `json:"reconnectDeadline,omitempty"`
}

// RoomSnapshot represents the authoritative, spoiler-free state of a room.
type RoomSnapshot struct {
	Code                string                    `json:"code"`
	GameID              string                    `json:"gameId"`
	State               RoomState                 `json:"state"`
	HostProfileID       string                    `json:"hostProfileId"`
	Difficulty          sudoku.Difficulty         `json:"difficulty"`
	HintsAllowed        bool                      `json:"hintsAllowed"`
	WordtilesMode       wordtiles.Mode            `json:"wordtilesMode,omitempty"`
	HardMode            bool                      `json:"hardMode,omitempty"`
	WordsearchTheme     string                    `json:"wordsearchTheme,omitempty"`
	MaxPlayers          int                       `json:"maxPlayers"`
	MinPlayers          int                       `json:"minPlayers"`
	MatchNumber         int                       `json:"matchNumber"`
	CreatedAt           string                    `json:"createdAt"`
	StartAt             *string                   `json:"startAt,omitempty"`
	EndsAt              *string                   `json:"endsAt,omitempty"`
	FinishedAt          *string                   `json:"finishedAt,omitempty"`
	ServerTime          string                    `json:"serverTime"`
	Puzzle              *PuzzleSnapshot           `json:"puzzle,omitempty"`
	WordtilesPuzzle     *WordtilesPuzzleSnapshot  `json:"wordtilesPuzzle,omitempty"`
	WordsearchPuzzle    *WordsearchPuzzleSnapshot `json:"wordsearchPuzzle,omitempty"`
	LettergridPuzzle    *LettergridPuzzleSnapshot `json:"lettergridPuzzle,omitempty"`
	NonogramsPuzzle     *NonogramsPuzzleSnapshot  `json:"nonogramsPuzzle,omitempty"`
	ClearingsPuzzle     *ClearingsPuzzleSnapshot  `json:"clearingsPuzzle,omitempty"`
	CrownsPuzzle        *CrownsPuzzleSnapshot     `json:"crownsPuzzle,omitempty"`
	MyWordtiles         *WordtilesPlayerView      `json:"myWordtiles,omitempty"`
	MyLettergrid        *LettergridPlayerView     `json:"myLettergrid,omitempty"`
	MyClearings         *ClearingsPlayerView      `json:"myClearings,omitempty"`
	LettergridBreakdown *LettergridMatchBreakdown `json:"lettergridBreakdown,omitempty"`
	Players             []PlayerSnapshot          `json:"players"`
}

// RoomSummary provides authenticated lookup metadata before upgrading to WebSocket.
type RoomSummary struct {
	Code            string            `json:"code"`
	GameID          string            `json:"gameId"`
	State           RoomState         `json:"state"`
	Difficulty      sudoku.Difficulty `json:"difficulty"`
	HintsAllowed    bool              `json:"hintsAllowed"`
	WordtilesMode   wordtiles.Mode    `json:"wordtilesMode,omitempty"`
	HardMode        bool              `json:"hardMode,omitempty"`
	WordsearchTheme string            `json:"wordsearchTheme,omitempty"`
	PlayerCount     int               `json:"playerCount"`
	MaxPlayers      int               `json:"maxPlayers"`
	Joinable        bool              `json:"joinable"`
	Seated          bool              `json:"seated,omitempty"`
	HostNickname    string            `json:"hostNickname"`
	HostAvatarID    string            `json:"hostAvatarId,omitempty"`
	HostAvatarURL   string            `json:"hostAvatarUrl,omitempty"`
	HostAccentColor string            `json:"hostAccentColor,omitempty"`
	CreatedAt       string            `json:"createdAt,omitempty"`
}

// ClientMessage represents inbound WebSocket JSON events from a connected player.
type ClientMessage struct {
	Type            string                `json:"type"`
	Ready           *bool                 `json:"ready,omitempty"`
	Difficulty      string                `json:"difficulty,omitempty"`
	HintsAllowed    *bool                 `json:"hintsAllowed,omitempty"`
	WordtilesMode   string                `json:"wordtilesMode,omitempty"`
	HardMode        *bool                 `json:"hardMode,omitempty"`
	WordsearchTheme *string               `json:"wordsearchTheme,omitempty"`
	Force           bool                  `json:"force,omitempty"`
	FilledCount     *int                  `json:"filledCount,omitempty"`
	SolutionGrid    string                `json:"solutionGrid,omitempty"`
	Grid            []bool                `json:"grid,omitempty"`
	Crowns          []bool                `json:"crowns,omitempty"`
	FoundSelections []FoundSelection      `json:"foundSelections,omitempty"`
	Path            []LettergridCellCoord `json:"path,omitempty"`
	Word            string                `json:"word,omitempty"`
	Row             *int                  `json:"row,omitempty"`
	Col             *int                  `json:"col,omitempty"`
	Flagged         []int                 `json:"flagged,omitempty"`
}

// ErrorPayload represents a non-fatal room protocol error sent over WebSocket.
type ErrorPayload struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

// ServerMessage is the envelope broadcast to subscribed WebSocket clients.
type ServerMessage struct {
	Type  string        `json:"type"`
	Room  *RoomSnapshot `json:"room,omitempty"`
	Error *ErrorPayload `json:"error,omitempty"`
}

// Subscription represents an active WebSocket client attached to a room seat.
type Subscription struct {
	RoomCode  string
	ProfileID string
	ConnID    uint64
	SendCh    <-chan []byte
	Done      <-chan struct{}

	sendCh    chan []byte
	done      chan struct{}
	closeOnce sync.Once
	closed    atomic.Bool
}

func newSubscription(roomCode, profileID string, connID uint64) *Subscription {
	sendCh := make(chan []byte, sendBufferSize)
	done := make(chan struct{})
	return &Subscription{
		RoomCode:  roomCode,
		ProfileID: profileID,
		ConnID:    connID,
		SendCh:    sendCh,
		Done:      done,
		sendCh:    sendCh,
		done:      done,
	}
}

func (s *Subscription) close() {
	if s == nil {
		return
	}
	s.closeOnce.Do(func() {
		s.closed.Store(true)
		close(s.done)
	})
}

func (s *Subscription) enqueue(payload []byte) {
	if s == nil || s.closed.Load() {
		return
	}
	select {
	case s.sendCh <- payload:
		return
	default:
	}
	// Buffer is full: drop the oldest queued snapshot to favor the freshest state.
	select {
	case <-s.sendCh:
	default:
	}
	if s.closed.Load() {
		return
	}
	select {
	case s.sendCh <- payload:
	default:
	}
}
