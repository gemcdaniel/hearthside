package rooms

import (
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/gemcdaniel/hearthside/engine/clearings"
	"github.com/gemcdaniel/hearthside/engine/crowns"
	"github.com/gemcdaniel/hearthside/engine/lettergrid"
	"github.com/gemcdaniel/hearthside/engine/nonograms"
	"github.com/gemcdaniel/hearthside/engine/sudoku"
	"github.com/gemcdaniel/hearthside/engine/wordsearch"
	"github.com/gemcdaniel/hearthside/engine/wordsearch/packs"
	"github.com/gemcdaniel/hearthside/engine/wordtiles"
)

// ManagerOptions configures timing, puzzle generation, and logging for a Manager.
type ManagerOptions struct {
	Logger                     *slog.Logger
	Now                        func() time.Time
	CountdownDuration          time.Duration
	ReconnectGrace             time.Duration
	IdleRoomTTL                time.Duration
	EmptyRoomTTL               time.Duration
	SweepInterval              time.Duration
	PuzzleGenerator            func(sudoku.Difficulty) (sudoku.PuzzleRecord, error)
	WordtilesGenerator         func(wordtiles.Mode) (wordtiles.Puzzle, error)
	WordsearchGenerator        func(wordsearch.Difficulty, string) (wordsearch.Puzzle, error)
	LettergridGenerator        func(lettergrid.Difficulty) (lettergrid.Puzzle, error)
	NonogramsGenerator         func(nonograms.Difficulty) (nonograms.Puzzle, error)
	ClearingsGenerator         func(clearings.Difficulty) (clearings.Puzzle, error)
	CrownsGenerator            func(crowns.Difficulty) (crowns.Puzzle, error)
	LettergridDurationOverride time.Duration
}

type matchPuzzle struct {
	snapshot PuzzleSnapshot
	solution string
}

type wordtilesMatchPuzzle struct {
	snapshot WordtilesPuzzleSnapshot
	targets  []string
}

type wordsearchMatchPuzzle struct {
	snapshot WordsearchPuzzleSnapshot
	puzzle   wordsearch.Puzzle
}

type lettergridMatchPuzzle struct {
	snapshot lettergridMatchSnapshot
	puzzle   lettergrid.Puzzle
}

type lettergridMatchSnapshot struct {
	pub LettergridPuzzleSnapshot
}

type nonogramsMatchPuzzle struct {
	pub    NonogramsPuzzleSnapshot
	puzzle nonograms.Puzzle
}

type clearingsMatchPuzzle struct {
	pub    ClearingsPuzzleSnapshot
	puzzle clearings.Puzzle
	counts []int
}

type crownsMatchPuzzle struct {
	pub    CrownsPuzzleSnapshot
	puzzle crowns.Puzzle
}

type playerSeat struct {
	identity          PlayerIdentity
	connected         bool
	ready             bool
	progress          int
	status            PlayerStatus
	rank              *int
	elapsedMs         *int64
	finishedAt        *time.Time
	reconnectDeadline *time.Time
	wtGuesses         []string
	wtRows            []wordtiles.EvaluatedGuess
	wtBoards          []wordtiles.QuordleBoardState
	wtPips            [][]wordtiles.TileState
	wsFoundCount      int
	lgFoundWords      []LettergridFoundWord
	lgFoundSet        map[string]struct{}
	lgScore           int
	clRevealed        []bool
	clHitMineIndex    *int
	connID            uint64
	sub               *Subscription
	graceTimer        *time.Timer
}

type room struct {
	mu              sync.Mutex
	code            string
	gameID          string
	state           RoomState
	hostProfileID   string
	hostHouseholdID string
	difficulty      sudoku.Difficulty
	hintsAllowed    bool
	wordtilesMode   wordtiles.Mode
	hardMode        bool
	wsTheme         string
	matchNumber     int
	createdAt       time.Time
	lastActiveAt    time.Time
	emptySince      *time.Time
	startAt         *time.Time
	endsAt          *time.Time
	finishedAt      *time.Time
	nextRank        int
	puzzle          *matchPuzzle
	pendingPuzzle   *matchPuzzle
	wtPuzzle        *wordtilesMatchPuzzle
	wtPendingPuzzle *wordtilesMatchPuzzle
	wsPuzzle        *wordsearchMatchPuzzle
	wsPendingPuzzle *wordsearchMatchPuzzle
	lgPuzzle        *lettergridMatchPuzzle
	lgPendingPuzzle *lettergridMatchPuzzle
	lgBreakdown     *LettergridMatchBreakdown
	ngPuzzle        *nonogramsMatchPuzzle
	ngPendingPuzzle *nonogramsMatchPuzzle
	clPuzzle        *clearingsMatchPuzzle
	clPendingPuzzle *clearingsMatchPuzzle
	crPuzzle        *crownsMatchPuzzle
	crPendingPuzzle *crownsMatchPuzzle
	countdownTimer  *time.Timer
	endTimer        *time.Timer
	players         []*playerSeat
	closed          bool
}

// Manager coordinates in-memory real-time head-to-head rooms and their lifecycles.
// Lock ordering invariant: never acquire Manager.mu while holding room.mu.
type Manager struct {
	mu                         sync.RWMutex
	rooms                      map[string]*room
	closed                     bool
	reaperRunning              bool
	logger                     *slog.Logger
	now                        func() time.Time
	countdownDuration          time.Duration
	reconnectGrace             time.Duration
	idleRoomTTL                time.Duration
	emptyRoomTTL               time.Duration
	sweepInterval              time.Duration
	generatePuzzle             func(sudoku.Difficulty) (sudoku.PuzzleRecord, error)
	generateWordtiles          func(wordtiles.Mode) (wordtiles.Puzzle, error)
	generateWordsearch         func(wordsearch.Difficulty, string) (wordsearch.Puzzle, error)
	generateLettergrid         func(lettergrid.Difficulty) (lettergrid.Puzzle, error)
	generateNonograms          func(nonograms.Difficulty) (nonograms.Puzzle, error)
	generateClearings          func(clearings.Difficulty) (clearings.Puzzle, error)
	generateCrowns             func(crowns.Difficulty) (crowns.Puzzle, error)
	lettergridDurationOverride time.Duration

	stopCh   chan struct{}
	stopOnce sync.Once
	wg       sync.WaitGroup
}

// NewManager initializes a Manager and starts its background room reaper.
func NewManager(opts ManagerOptions) *Manager {
	logger := opts.Logger
	if logger == nil {
		logger = slog.New(slog.NewJSONHandler(io.Discard, nil))
	}
	nowFn := opts.Now
	if nowFn == nil {
		nowFn = time.Now
	}
	countdown := opts.CountdownDuration
	if countdown <= 0 {
		countdown = DefaultCountdownDuration
	}
	grace := opts.ReconnectGrace
	if grace <= 0 {
		grace = DefaultReconnectGrace
	}
	idleTTL := opts.IdleRoomTTL
	if idleTTL <= 0 {
		idleTTL = DefaultIdleRoomTTL
	}
	emptyTTL := opts.EmptyRoomTTL
	if emptyTTL <= 0 {
		emptyTTL = DefaultEmptyRoomTTL
	}
	sweepInterval := opts.SweepInterval
	if sweepInterval <= 0 {
		sweepInterval = DefaultSweepInterval
	}
	genFn := opts.PuzzleGenerator
	if genFn == nil {
		genFn = defaultGeneratePuzzle
	}
	wtGenFn := opts.WordtilesGenerator
	if wtGenFn == nil {
		wtGenFn = defaultGenerateWordtilesPuzzle
	}
	wsGenFn := opts.WordsearchGenerator
	if wsGenFn == nil {
		wsGenFn = defaultGenerateWordsearchPuzzle
	}
	lgGenFn := opts.LettergridGenerator
	if lgGenFn == nil {
		lgGenFn = defaultGenerateLettergridPuzzle
	}
	ngGenFn := opts.NonogramsGenerator
	if ngGenFn == nil {
		ngGenFn = defaultGenerateNonogramsPuzzle
	}
	clGenFn := opts.ClearingsGenerator
	if clGenFn == nil {
		clGenFn = defaultGenerateClearingsPuzzle
	}
	crGenFn := opts.CrownsGenerator
	if crGenFn == nil {
		crGenFn = defaultGenerateCrownsPuzzle
	}

	m := &Manager{
		rooms:                      make(map[string]*room),
		logger:                     logger,
		now:                        nowFn,
		countdownDuration:          countdown,
		reconnectGrace:             grace,
		idleRoomTTL:                idleTTL,
		emptyRoomTTL:               emptyTTL,
		sweepInterval:              sweepInterval,
		generatePuzzle:             genFn,
		generateWordtiles:          wtGenFn,
		generateWordsearch:         wsGenFn,
		generateLettergrid:         lgGenFn,
		generateNonograms:          ngGenFn,
		generateClearings:          clGenFn,
		generateCrowns:             crGenFn,
		lettergridDurationOverride: opts.LettergridDurationOverride,
		stopCh:                     make(chan struct{}),
	}

	return m
}

// Close stops the background reaper, cancels active room timers, and closes all subscriptions.
func (m *Manager) Close() {
	m.stopOnce.Do(func() {
		close(m.stopCh)

		m.mu.Lock()
		m.closed = true
		activeRooms := make([]*room, 0, len(m.rooms))
		for _, r := range m.rooms {
			activeRooms = append(activeRooms, r)
		}
		m.rooms = make(map[string]*room)
		m.mu.Unlock()

		for _, r := range activeRooms {
			r.mu.Lock()
			r.closeLocked()
			r.mu.Unlock()
		}
	})
	m.wg.Wait()
}

// CreateRoom allocates a new private Sudoku room hosted by host with the requested difficulty and hint rules.
func (m *Manager) CreateRoom(host PlayerIdentity, rawDifficulty string, hintsAllowed bool) (RoomSnapshot, error) {
	return m.CreateRoomWithOptions(host, CreateRoomOptions{
		GameID:       GameSudoku,
		Difficulty:   rawDifficulty,
		HintsAllowed: hintsAllowed,
	})
}

// CreateRoomWithOptions allocates a new private Sudoku or Wordtiles room hosted by host.
func (m *Manager) CreateRoomWithOptions(host PlayerIdentity, opts CreateRoomOptions) (RoomSnapshot, error) {
	if strings.TrimSpace(host.ProfileID) == "" {
		return RoomSnapshot{}, fmt.Errorf("%w: host profileId is required", ErrInvalidInput)
	}
	gameID, err := parseGameIDOrDefault(opts.GameID)
	if err != nil {
		return RoomSnapshot{}, err
	}

	diff := sudoku.DifficultyMedium
	wtMode := wordtiles.Mode5Letter
	var wsTheme string
	switch gameID {
	case GameSudoku, GameNonograms, GameClearings, GameCrowns:
		parsedDiff, parseErr := parseDifficultyOrDefault(opts.Difficulty)
		if parseErr != nil {
			return RoomSnapshot{}, parseErr
		}
		diff = parsedDiff
	case GameWordsearch:
		parsedDiff, parseErr := parseDifficultyOrDefault(opts.Difficulty)
		if parseErr != nil {
			return RoomSnapshot{}, parseErr
		}
		parsedTheme, themeErr := parseWordsearchThemeOrDefault(opts.WordsearchTheme)
		if themeErr != nil {
			return RoomSnapshot{}, themeErr
		}
		diff = parsedDiff
		wsTheme = parsedTheme
	case GameLettergrid:
		parsedDiff, parseErr := lettergrid.ParseDifficulty(opts.Difficulty)
		if parseErr != nil {
			if strings.TrimSpace(opts.Difficulty) == "" {
				parsedDiff = lettergrid.DifficultyEasy
			} else {
				return RoomSnapshot{}, fmt.Errorf("%w: difficulty must be easy or hard", ErrInvalidInput)
			}
		}
		diff = sudoku.Difficulty(parsedDiff)
	default:
		parsedMode, _, parseErr := parseWordtilesModeOrDefault(opts.WordtilesMode)
		if parseErr != nil {
			return RoomSnapshot{}, parseErr
		}
		wtMode = parsedMode
	}

	now := m.now().UTC()
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return RoomSnapshot{}, ErrRoomNotFound
	}
	if len(m.rooms) >= MaxRooms {
		m.mu.Unlock()
		return RoomSnapshot{}, ErrTooManyRooms
	}

	var code string
	for range 16 {
		candidate, genErr := GenerateRoomCode()
		if genErr != nil {
			m.mu.Unlock()
			return RoomSnapshot{}, genErr
		}
		if _, exists := m.rooms[candidate]; !exists {
			code = candidate
			break
		}
	}
	if code == "" {
		m.mu.Unlock()
		return RoomSnapshot{}, ErrTooManyRooms
	}

	emptySince := now
	r := &room{
		code:            code,
		gameID:          gameID,
		state:           StateLobby,
		hostProfileID:   host.ProfileID,
		hostHouseholdID: host.HouseholdID,
		difficulty:      diff,
		hintsAllowed:    opts.HintsAllowed,
		wordtilesMode:   wtMode,
		hardMode:        opts.HardMode,
		wsTheme:         wsTheme,
		createdAt:       now,
		lastActiveAt:    now,
		emptySince:      &emptySince,
		nextRank:        1,
		players: []*playerSeat{
			{
				identity: host,
				status:   PlayerActive,
			},
		},
	}
	m.rooms[code] = r
	m.ensureReaperLocked()
	snapshot := r.snapshotForPlayerLocked(now, host.ProfileID)
	m.mu.Unlock()

	m.logger.Info(
		"room created",
		slog.String("room_code", code),
		slog.String("game_id", gameID),
	)
	return snapshot, nil
}

// GetSummary returns joinability and rule metadata for an existing room code.
func (m *Manager) GetSummary(rawCode, profileID string) (RoomSummary, error) {
	code, err := NormalizeCode(rawCode)
	if err != nil {
		return RoomSummary{}, err
	}

	m.mu.RLock()
	r, ok := m.rooms[code]
	if !ok {
		m.mu.RUnlock()
		return RoomSummary{}, ErrRoomNotFound
	}
	r.mu.Lock()
	m.mu.RUnlock()
	defer r.mu.Unlock()

	if r.closed {
		return RoomSummary{}, ErrRoomNotFound
	}

	return r.summaryLocked(profileID), nil
}

// ListVisibleRooms returns open lobby rooms hosted by householdID and any active rooms
// where profileID currently holds a non-forfeited seat (for one-tap Join or Rejoin).
func (m *Manager) ListVisibleRooms(householdID, profileID string) []RoomSummary {
	m.mu.RLock()
	roomList := make([]*room, 0, len(m.rooms))
	for _, r := range m.rooms {
		roomList = append(roomList, r)
	}
	m.mu.RUnlock()

	visible := make([]RoomSummary, 0, len(roomList))
	for _, r := range roomList {
		r.mu.Lock()
		if r.closed {
			r.mu.Unlock()
			continue
		}
		summary := r.summaryLocked(profileID)
		isHouseholdLobby := householdID != "" &&
			r.hostHouseholdID == householdID &&
			r.state == StateLobby &&
			len(r.players) < MaxPlayers
		r.mu.Unlock()

		if summary.Seated || isHouseholdLobby {
			visible = append(visible, summary)
		}
	}

	sort.Slice(visible, func(i, j int) bool {
		if visible[i].Seated != visible[j].Seated {
			return visible[i].Seated
		}
		return visible[i].CreatedAt > visible[j].CreatedAt
	})
	return visible
}

func (r *room) summaryLocked(profileID string) RoomSummary {
	var hostNickname, hostAvatarID, hostAccentColor string
	hasEligibleSeat := false
	for _, seat := range r.players {
		if seat.identity.ProfileID == r.hostProfileID {
			hostNickname = seat.identity.Nickname
			hostAvatarID = seat.identity.AvatarID
			hostAccentColor = seat.identity.AccentColor
		}
		if profileID != "" && seat.identity.ProfileID == profileID && seat.status != PlayerForfeited {
			hasEligibleSeat = true
		}
	}

	joinable := hasEligibleSeat || (r.state == StateLobby && len(r.players) < MaxPlayers)
	return RoomSummary{
		Code:            r.code,
		GameID:          r.gameID,
		State:           r.state,
		Difficulty:      r.difficulty,
		HintsAllowed:    r.hintsAllowed,
		WordtilesMode:   r.wordtilesMode,
		HardMode:        r.hardMode,
		WordsearchTheme: r.wsTheme,
		PlayerCount:     len(r.players),
		MaxPlayers:      MaxPlayers,
		Joinable:        joinable,
		Seated:          hasEligibleSeat,
		HostNickname:    hostNickname,
		HostAvatarID:    hostAvatarID,
		HostAccentColor: hostAccentColor,
		CreatedAt:       r.createdAt.UTC().Format(canonicalTimestampLayout),
	}
}

// CanJoin validates before WebSocket upgrade whether profileID may join or reconnect to rawCode.
func (m *Manager) CanJoin(rawCode, profileID string) error {
	if strings.TrimSpace(profileID) == "" {
		return fmt.Errorf("%w: profileId is required", ErrInvalidInput)
	}
	code, err := NormalizeCode(rawCode)
	if err != nil {
		return err
	}

	m.mu.RLock()
	r, ok := m.rooms[code]
	if !ok {
		m.mu.RUnlock()
		return ErrRoomNotFound
	}
	r.mu.Lock()
	m.mu.RUnlock()
	defer r.mu.Unlock()

	if r.closed {
		return ErrRoomNotFound
	}

	for _, seat := range r.players {
		if seat.identity.ProfileID == profileID {
			if seat.status == PlayerForfeited {
				return ErrPlayerForfeited
			}
			return nil
		}
	}

	if r.state != StateLobby {
		return ErrMatchInProgress
	}
	if len(r.players) >= MaxPlayers {
		return ErrRoomFull
	}
	return nil
}

// JoinOrReconnect seats a new lobby player or restores an existing seat inside the grace window.
func (m *Manager) JoinOrReconnect(rawCode string, player PlayerIdentity) (*Subscription, error) {
	if strings.TrimSpace(player.ProfileID) == "" {
		return nil, fmt.Errorf("%w: profileId is required", ErrInvalidInput)
	}
	code, err := NormalizeCode(rawCode)
	if err != nil {
		return nil, err
	}

	m.mu.RLock()
	r, ok := m.rooms[code]
	if !ok {
		m.mu.RUnlock()
		return nil, ErrRoomNotFound
	}
	r.mu.Lock()
	m.mu.RUnlock()

	if r.closed {
		r.mu.Unlock()
		return nil, ErrRoomNotFound
	}

	now := m.now().UTC()
	var seat *playerSeat
	for _, existing := range r.players {
		if existing.identity.ProfileID == player.ProfileID {
			seat = existing
			break
		}
	}

	var replacedSub *Subscription
	reconnected := false

	if seat != nil {
		if seat.status == PlayerForfeited {
			r.mu.Unlock()
			return nil, ErrPlayerForfeited
		}
		reconnected = !seat.connected
		if seat.graceTimer != nil {
			seat.graceTimer.Stop()
			seat.graceTimer = nil
		}
		if seat.sub != nil {
			replacedSub = seat.sub
			seat.sub = nil
		}
		seat.identity = player
		seat.connected = true
		seat.reconnectDeadline = nil
	} else {
		if r.state != StateLobby {
			r.mu.Unlock()
			return nil, ErrMatchInProgress
		}
		if len(r.players) >= MaxPlayers {
			r.mu.Unlock()
			return nil, ErrRoomFull
		}
		seat = &playerSeat{
			identity:  player,
			connected: true,
			status:    PlayerActive,
		}
		r.players = append(r.players, seat)
	}

	seat.connID++
	sub := newSubscription(code, player.ProfileID, seat.connID)
	seat.sub = sub
	r.emptySince = nil
	r.lastActiveAt = now

	playerCount := len(r.players)
	roomState := r.state
	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()

	if replacedSub != nil {
		replacedSub.close()
	}
	fanOutPersonal(msgs)

	if reconnected {
		m.logger.Info(
			"room player reconnected",
			slog.String("room_code", code),
			slog.String("state", string(roomState)),
			slog.Int("player_count", playerCount),
		)
	} else {
		m.logger.Info(
			"room player connected",
			slog.String("room_code", code),
			slog.String("state", string(roomState)),
			slog.Int("player_count", playerCount),
		)
	}

	return sub, nil
}

// Disconnect detaches a connection (matching connID) and starts the reconnect grace window if needed.
func (m *Manager) Disconnect(rawCode, profileID string, connID uint64) {
	code, err := NormalizeCode(rawCode)
	if err != nil {
		return
	}

	m.mu.RLock()
	r, ok := m.rooms[code]
	if !ok {
		m.mu.RUnlock()
		return
	}
	r.mu.Lock()
	m.mu.RUnlock()

	if r.closed {
		r.mu.Unlock()
		return
	}

	seat := r.findPlayerLocked(profileID)
	if seat == nil || seat.connID != connID {
		r.mu.Unlock()
		return
	}

	if seat.sub != nil {
		seat.sub.close()
		seat.sub = nil
	}
	seat.connected = false

	now := m.now().UTC()
	r.lastActiveAt = now
	if !r.hasConnectedPlayerLocked() {
		emptySince := now
		r.emptySince = &emptySince
	}

	if seat.graceTimer != nil {
		seat.graceTimer.Stop()
		seat.graceTimer = nil
	}

	if seat.status == PlayerActive {
		deadline := now.Add(m.reconnectGrace)
		seat.reconnectDeadline = &deadline
		expectedConnID := seat.connID
		seat.graceTimer = time.AfterFunc(m.reconnectGrace, func() {
			m.expireGrace(code, profileID, expectedConnID)
		})
	} else {
		seat.reconnectDeadline = nil
	}

	roomState := r.state
	playerCount := len(r.players)
	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()

	fanOutPersonal(msgs)

	m.logger.Info(
		"room player disconnected",
		slog.String("room_code", code),
		slog.String("state", string(roomState)),
		slog.Int("player_count", playerCount),
	)
}

// HandleMessage validates and applies a client WebSocket command to the room.
func (m *Manager) HandleMessage(rawCode, profileID string, connID uint64, msg ClientMessage) error {
	code, err := NormalizeCode(rawCode)
	if err != nil {
		return err
	}

	switch msg.Type {
	case MsgTypeReady:
		if msg.Ready == nil {
			return fmt.Errorf("%w: ready boolean is required", ErrInvalidInput)
		}
		return m.handleReady(code, profileID, connID, *msg.Ready)
	case MsgTypeUpdateSettings:
		return m.handleUpdateSettings(code, profileID, connID, msg)
	case MsgTypeStartMatch:
		return m.handleStartMatch(code, profileID, connID, msg.Force)
	case MsgTypeProgress:
		if msg.FilledCount == nil {
			return fmt.Errorf("%w: filledCount is required", ErrInvalidInput)
		}
		return m.handleProgress(code, profileID, connID, *msg.FilledCount)
	case MsgTypeSubmitSolution:
		return m.handleSubmitSolution(code, profileID, connID, msg.SolutionGrid, msg.FoundSelections, msg.Grid, msg.Crowns)
	case MsgTypeSubmitGuess:
		return m.handleSubmitGuess(code, profileID, connID, msg.Word)
	case MsgTypeSubmitWord:
		return m.handleSubmitWord(code, profileID, connID, msg.Path)
	case MsgTypeRevealCell:
		if msg.Row == nil || msg.Col == nil {
			return fmt.Errorf("%w: row and col are required", ErrInvalidInput)
		}
		return m.handleClearingsAction(code, profileID, connID, false, *msg.Row, *msg.Col, msg.Flagged)
	case MsgTypeChordCell:
		if msg.Row == nil || msg.Col == nil {
			return fmt.Errorf("%w: row and col are required", ErrInvalidInput)
		}
		return m.handleClearingsAction(code, profileID, connID, true, *msg.Row, *msg.Col, msg.Flagged)
	case MsgTypeFinishEarly:
		return m.handleFinishEarly(code, profileID, connID)
	case MsgTypeRematch:
		return m.handleRematch(code, profileID, connID)
	case MsgTypeLeave:
		return m.handleLeave(code, profileID, connID)
	default:
		return fmt.Errorf("%w: unsupported message type %q", ErrInvalidInput, msg.Type)
	}
}

func (m *Manager) handleReady(code, profileID string, connID uint64, ready bool) error {
	r, seat, err := m.lockRoomForSeat(code, profileID, connID)
	if err != nil {
		return err
	}

	if r.state != StateLobby {
		r.mu.Unlock()
		return ErrInvalidState
	}

	seat.ready = ready
	now := m.now().UTC()
	r.lastActiveAt = now
	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()

	fanOutPersonal(msgs)
	return nil
}

func (m *Manager) handleUpdateSettings(code, profileID string, connID uint64, msg ClientMessage) error {
	r, _, err := m.lockRoomForSeat(code, profileID, connID)
	if err != nil {
		return err
	}

	if r.state != StateLobby {
		r.mu.Unlock()
		return ErrInvalidState
	}
	if r.hostProfileID != profileID {
		r.mu.Unlock()
		return ErrNotHost
	}

	changed := false
	switch r.gameID {
	case GameWordtiles:
		newMode := r.wordtilesMode
		if strings.TrimSpace(msg.WordtilesMode) != "" {
			parsedMode, _, parseErr := parseWordtilesModeOrDefault(msg.WordtilesMode)
			if parseErr != nil {
				r.mu.Unlock()
				return parseErr
			}
			newMode = parsedMode
		}
		newHard := r.hardMode
		if msg.HardMode != nil {
			newHard = *msg.HardMode
		}
		changed = newMode != r.wordtilesMode || newHard != r.hardMode
		if newMode != r.wordtilesMode {
			r.wtPendingPuzzle = nil
		} else if r.wtPendingPuzzle != nil {
			r.wtPendingPuzzle.snapshot.HardMode = newHard
		}
		r.wordtilesMode = newMode
		r.hardMode = newHard
	case GameWordsearch:
		newDiff := r.difficulty
		if strings.TrimSpace(msg.Difficulty) != "" {
			parsed, parseErr := parseDifficultyOrDefault(msg.Difficulty)
			if parseErr != nil {
				r.mu.Unlock()
				return parseErr
			}
			newDiff = parsed
		}
		newTheme := r.wsTheme
		if msg.WordsearchTheme != nil {
			parsedTheme, themeErr := parseWordsearchThemeOrDefault(*msg.WordsearchTheme)
			if themeErr != nil {
				r.mu.Unlock()
				return themeErr
			}
			newTheme = parsedTheme
		}
		changed = newDiff != r.difficulty || newTheme != r.wsTheme
		if changed {
			r.wsPendingPuzzle = nil
		}
		r.difficulty = newDiff
		r.wsTheme = newTheme
	case GameLettergrid:
		newDiff := r.difficulty
		if strings.TrimSpace(msg.Difficulty) != "" {
			parsed, parseErr := lettergrid.ParseDifficulty(msg.Difficulty)
			if parseErr != nil {
				r.mu.Unlock()
				return fmt.Errorf("%w: difficulty must be easy or hard", ErrInvalidInput)
			}
			newDiff = sudoku.Difficulty(parsed)
		}
		changed = newDiff != r.difficulty
		if changed {
			r.lgPendingPuzzle = nil
		}
		r.difficulty = newDiff
	case GameNonograms:
		newDiff := r.difficulty
		if strings.TrimSpace(msg.Difficulty) != "" {
			parsed, parseErr := parseDifficultyOrDefault(msg.Difficulty)
			if parseErr != nil {
				r.mu.Unlock()
				return parseErr
			}
			newDiff = parsed
		}
		changed = newDiff != r.difficulty
		if changed {
			r.ngPendingPuzzle = nil
		}
		r.difficulty = newDiff
	case GameClearings:
		newDiff := r.difficulty
		if strings.TrimSpace(msg.Difficulty) != "" {
			parsed, parseErr := parseDifficultyOrDefault(msg.Difficulty)
			if parseErr != nil {
				r.mu.Unlock()
				return parseErr
			}
			newDiff = parsed
		}
		changed = newDiff != r.difficulty
		if changed {
			r.clPendingPuzzle = nil
		}
		r.difficulty = newDiff
	case GameCrowns:
		newDiff := r.difficulty
		if strings.TrimSpace(msg.Difficulty) != "" {
			parsed, parseErr := parseDifficultyOrDefault(msg.Difficulty)
			if parseErr != nil {
				r.mu.Unlock()
				return parseErr
			}
			newDiff = parsed
		}
		changed = newDiff != r.difficulty
		if changed {
			r.crPendingPuzzle = nil
		}
		r.difficulty = newDiff
	default:
		newDiff := r.difficulty
		if strings.TrimSpace(msg.Difficulty) != "" {
			parsed, parseErr := parseDifficultyOrDefault(msg.Difficulty)
			if parseErr != nil {
				r.mu.Unlock()
				return parseErr
			}
			newDiff = parsed
		}
		newHints := r.hintsAllowed
		if msg.HintsAllowed != nil {
			newHints = *msg.HintsAllowed
		}

		changed = newDiff != r.difficulty || newHints != r.hintsAllowed
		if newDiff != r.difficulty {
			r.pendingPuzzle = nil
		} else if r.pendingPuzzle != nil {
			r.pendingPuzzle.snapshot.HintsAllowed = newHints
		}
		r.difficulty = newDiff
		r.hintsAllowed = newHints
	}

	if changed {
		for _, p := range r.players {
			if p.identity.ProfileID != r.hostProfileID {
				p.ready = false
			}
		}
	}

	now := m.now().UTC()
	r.lastActiveAt = now
	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()

	fanOutPersonal(msgs)
	return nil
}

func (m *Manager) handleStartMatch(code, profileID string, connID uint64, force bool) error {
	r, _, err := m.lockRoomForSeat(code, profileID, connID)
	if err != nil {
		return err
	}

	if r.state != StateLobby {
		r.mu.Unlock()
		return ErrInvalidState
	}
	if r.hostProfileID != profileID {
		r.mu.Unlock()
		return ErrNotHost
	}

	connectedCount := 0
	for _, p := range r.players {
		if p.connected {
			connectedCount++
			if !force && p.identity.ProfileID != r.hostProfileID && !p.ready {
				r.mu.Unlock()
				return ErrNotAllReady
			}
		}
	}
	if connectedCount < MinPlayersToStart {
		r.mu.Unlock()
		return ErrNotEnoughPlayers
	}

	gameID := r.gameID
	difficulty := r.difficulty
	hintsAllowed := r.hintsAllowed
	wtMode := r.wordtilesMode
	wtHard := r.hardMode
	wsTheme := r.wsTheme

	var prepared *matchPuzzle
	var wtPrepared *wordtilesMatchPuzzle
	var wsPrepared *wordsearchMatchPuzzle
	var lgPrepared *lettergridMatchPuzzle
	var ngPrepared *nonogramsMatchPuzzle
	var clPrepared *clearingsMatchPuzzle
	var crPrepared *crownsMatchPuzzle
	switch gameID {
	case GameWordtiles:
		if r.wtPendingPuzzle != nil && r.wtPendingPuzzle.snapshot.Mode == wtMode {
			wtPrepared = r.wtPendingPuzzle
			wtPrepared.snapshot.HardMode = wtHard
			r.wtPendingPuzzle = nil
		}
	case GameWordsearch:
		if r.wsPendingPuzzle != nil &&
			r.wsPendingPuzzle.snapshot.Difficulty == wordsearch.Difficulty(difficulty) &&
			(wsTheme == "" || r.wsPendingPuzzle.snapshot.Theme == wsTheme) {
			wsPrepared = r.wsPendingPuzzle
			r.wsPendingPuzzle = nil
		}
	case GameLettergrid:
		if r.lgPendingPuzzle != nil && r.lgPendingPuzzle.snapshot.pub.Difficulty == lettergrid.Difficulty(difficulty) {
			lgPrepared = r.lgPendingPuzzle
			r.lgPendingPuzzle = nil
		}
	case GameNonograms:
		if r.ngPendingPuzzle != nil && r.ngPendingPuzzle.pub.Difficulty == nonograms.Difficulty(difficulty) {
			ngPrepared = r.ngPendingPuzzle
			r.ngPendingPuzzle = nil
		}
	case GameClearings:
		if r.clPendingPuzzle != nil && r.clPendingPuzzle.pub.Difficulty == clearings.Difficulty(difficulty) {
			clPrepared = r.clPendingPuzzle
			r.clPendingPuzzle = nil
		}
	case GameCrowns:
		if r.crPendingPuzzle != nil && r.crPendingPuzzle.pub.Difficulty == crowns.Difficulty(difficulty) {
			crPrepared = r.crPendingPuzzle
			r.crPendingPuzzle = nil
		}
	default:
		if r.pendingPuzzle != nil && r.pendingPuzzle.snapshot.Difficulty == difficulty {
			prepared = r.pendingPuzzle
			prepared.snapshot.HintsAllowed = hintsAllowed
			r.pendingPuzzle = nil
		}
	}

	if (gameID == GameWordtiles && wtPrepared == nil) ||
		(gameID == GameWordsearch && wsPrepared == nil) ||
		(gameID == GameLettergrid && lgPrepared == nil) ||
		(gameID == GameNonograms && ngPrepared == nil) ||
		(gameID == GameClearings && clPrepared == nil) ||
		(gameID == GameCrowns && crPrepared == nil) ||
		(gameID == GameSudoku && prepared == nil) {
		r.mu.Unlock()
		var generated *matchPuzzle
		var wtGenerated *wordtilesMatchPuzzle
		var wsGenerated *wordsearchMatchPuzzle
		var lgGenerated *lettergridMatchPuzzle
		var ngGenerated *nonogramsMatchPuzzle
		var clGenerated *clearingsMatchPuzzle
		var crGenerated *crownsMatchPuzzle
		var genErr error
		switch gameID {
		case GameWordtiles:
			wtGenerated, genErr = m.buildWordtilesMatchPuzzle(wtMode, wtHard)
		case GameWordsearch:
			wsGenerated, genErr = m.buildWordsearchMatchPuzzle(wordsearch.Difficulty(difficulty), wsTheme)
		case GameLettergrid:
			lgGenerated, genErr = m.buildLettergridMatchPuzzle(lettergrid.Difficulty(difficulty))
		case GameNonograms:
			ngGenerated, genErr = m.buildNonogramsMatchPuzzle(nonograms.Difficulty(difficulty))
		case GameClearings:
			clGenerated, genErr = m.buildClearingsMatchPuzzle(clearings.Difficulty(difficulty))
		case GameCrowns:
			crGenerated, genErr = m.buildCrownsMatchPuzzle(crowns.Difficulty(difficulty))
		default:
			generated, genErr = m.buildMatchPuzzle(difficulty, hintsAllowed)
		}
		if genErr != nil {
			return genErr
		}

		// Re-acquire and re-validate lobby invariants after generation outside lock.
		var reErr error
		r, _, reErr = m.lockRoomForSeat(code, profileID, connID)
		if reErr != nil {
			return reErr
		}
		if r.state != StateLobby {
			r.mu.Unlock()
			return ErrInvalidState
		}
		if r.hostProfileID != profileID {
			r.mu.Unlock()
			return ErrNotHost
		}
		connectedCount = 0
		for _, p := range r.players {
			if p.connected {
				connectedCount++
				if !force && p.identity.ProfileID != r.hostProfileID && !p.ready {
					r.mu.Unlock()
					return ErrNotAllReady
				}
			}
		}
		if connectedCount < MinPlayersToStart {
			r.mu.Unlock()
			return ErrNotEnoughPlayers
		}
		switch gameID {
		case GameWordtiles:
			if r.wordtilesMode != wtMode {
				r.mu.Unlock()
				return ErrInvalidState
			}
			wtPrepared = wtGenerated
			wtPrepared.snapshot.HardMode = r.hardMode
		case GameWordsearch:
			if r.difficulty != difficulty || r.wsTheme != wsTheme {
				r.mu.Unlock()
				return ErrInvalidState
			}
			wsPrepared = wsGenerated
		case GameLettergrid:
			if r.difficulty != difficulty {
				r.mu.Unlock()
				return ErrInvalidState
			}
			lgPrepared = lgGenerated
		case GameNonograms:
			if r.difficulty != difficulty {
				r.mu.Unlock()
				return ErrInvalidState
			}
			ngPrepared = ngGenerated
		case GameClearings:
			if r.difficulty != difficulty {
				r.mu.Unlock()
				return ErrInvalidState
			}
			clPrepared = clGenerated
		case GameCrowns:
			if r.difficulty != difficulty {
				r.mu.Unlock()
				return ErrInvalidState
			}
			crPrepared = crGenerated
		default:
			if r.difficulty != difficulty {
				r.mu.Unlock()
				return ErrInvalidState
			}
			prepared = generated
			prepared.snapshot.HintsAllowed = r.hintsAllowed
		}
	}

	// Prune disconnected lobby ghosts now that the match is starting.
	activeSeats := make([]*playerSeat, 0, len(r.players))
	for _, p := range r.players {
		if !p.connected {
			if p.graceTimer != nil {
				p.graceTimer.Stop()
				p.graceTimer = nil
			}
			continue
		}
		p.ready = true
		p.progress = 0
		p.status = PlayerActive
		p.rank = nil
		p.elapsedMs = nil
		p.finishedAt = nil
		p.reconnectDeadline = nil
		p.wtGuesses = nil
		p.wtRows = nil
		p.wtBoards = nil
		p.wtPips = nil
		p.wsFoundCount = 0
		p.lgFoundWords = nil
		p.lgFoundSet = nil
		p.lgScore = 0
		p.clRevealed = nil
		p.clHitMineIndex = nil
		if gameID == GameClearings && clPrepared != nil {
			p.clRevealed = make([]bool, clPrepared.pub.Rows*clPrepared.pub.Cols)
		}
		if gameID == GameWordtiles && wtPrepared.snapshot.Mode == wordtiles.ModeQuordle {
			p.wtBoards = newEmptyQuordleBoards(wtPrepared.targets)
		}
		activeSeats = append(activeSeats, p)
	}
	r.players = activeSeats
	r.promoteHostLocked()

	now := m.now().UTC()
	startAt := now.Add(m.countdownDuration)
	r.matchNumber++
	matchNo := r.matchNumber
	r.state = StateCountdown
	r.startAt = &startAt
	r.endsAt = nil
	r.finishedAt = nil
	r.nextRank = 1
	r.puzzle = prepared
	r.wtPuzzle = wtPrepared
	r.wsPuzzle = wsPrepared
	r.lgPuzzle = lgPrepared
	r.lgBreakdown = nil
	r.ngPuzzle = ngPrepared
	r.clPuzzle = clPrepared
	r.crPuzzle = crPrepared
	r.lastActiveAt = now

	if r.endTimer != nil {
		r.endTimer.Stop()
		r.endTimer = nil
	}
	if gameID == GameLettergrid && lgPrepared != nil {
		dur := time.Duration(lgPrepared.snapshot.pub.DurationSec) * time.Second
		if m.lettergridDurationOverride > 0 {
			dur = m.lettergridDurationOverride
		}
		endsAt := startAt.Add(dur)
		r.endsAt = &endsAt
		totalWait := m.countdownDuration + dur
		r.endTimer = time.AfterFunc(totalWait, func() {
			m.expireLettergridMatch(code, matchNo)
		})
	}

	if r.countdownTimer != nil {
		r.countdownTimer.Stop()
	}
	r.countdownTimer = time.AfterFunc(m.countdownDuration, func() {
		m.transitionToPlaying(code, matchNo)
	})

	playerCount := len(r.players)
	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()

	fanOutPersonal(msgs)
	m.logger.Info(
		"room countdown started",
		slog.String("room_code", code),
		slog.Int("match_number", matchNo),
		slog.String("difficulty", string(difficulty)),
		slog.Int("player_count", playerCount),
	)
	return nil
}

func (m *Manager) transitionToPlaying(code string, expectedMatch int) {
	m.mu.RLock()
	r, ok := m.rooms[code]
	if !ok {
		m.mu.RUnlock()
		return
	}
	r.mu.Lock()
	m.mu.RUnlock()

	if r.closed || r.state != StateCountdown || r.matchNumber != expectedMatch {
		r.mu.Unlock()
		return
	}

	now := m.now().UTC()
	r.state = StatePlaying
	r.lastActiveAt = now
	playerCount := len(r.players)
	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()

	fanOutPersonal(msgs)
	m.logger.Info(
		"room match started",
		slog.String("room_code", code),
		slog.Int("match_number", expectedMatch),
		slog.Int("player_count", playerCount),
	)
}

func (m *Manager) handleProgress(code, profileID string, connID uint64, filledCount int) error {
	r, seat, err := m.lockRoomForSeat(code, profileID, connID)
	if err != nil {
		return err
	}

	now := m.now().UTC()
	if r.state == StateCountdown && r.startAt != nil && !now.Before(*r.startAt) {
		r.state = StatePlaying
	}
	if r.state != StatePlaying {
		r.mu.Unlock()
		return ErrInvalidState
	}
	if seat.status != PlayerActive {
		r.mu.Unlock()
		return nil
	}

	if r.gameID == GameCrowns {
		if r.crPuzzle == nil || r.crPuzzle.pub.Size <= 0 {
			r.mu.Unlock()
			return ErrInvalidState
		}
		total := r.crPuzzle.pub.Size
		clamped := max(0, min(filledCount, total))
		pct := int(math.Round(float64(clamped) * 100.0 / float64(total)))
		if clamped == seat.wsFoundCount && pct == seat.progress {
			r.mu.Unlock()
			return nil
		}
		seat.wsFoundCount = clamped
		seat.progress = pct
		r.lastActiveAt = now
		msgs := r.preparePersonalBroadcastLocked(now)
		r.mu.Unlock()

		fanOutPersonal(msgs)
		return nil
	}

	if r.gameID == GameWordsearch {
		if r.wsPuzzle == nil || len(r.wsPuzzle.snapshot.Words) == 0 {
			r.mu.Unlock()
			return ErrInvalidState
		}
		totalWords := len(r.wsPuzzle.snapshot.Words)
		clamped := max(0, min(filledCount, totalWords))
		pct := int(math.Round(float64(clamped) * 100.0 / float64(totalWords)))
		if clamped == seat.wsFoundCount && pct == seat.progress {
			r.mu.Unlock()
			return nil
		}
		seat.wsFoundCount = clamped
		seat.progress = pct
		r.lastActiveAt = now
		msgs := r.preparePersonalBroadcastLocked(now)
		r.mu.Unlock()

		fanOutPersonal(msgs)
		return nil
	}

	if r.gameID == GameNonograms {
		if r.ngPuzzle == nil || r.ngPuzzle.pub.TotalFilled <= 0 {
			r.mu.Unlock()
			return ErrInvalidState
		}
		totalFilled := r.ngPuzzle.pub.TotalFilled
		clamped := max(0, min(filledCount, totalFilled))
		pct := int(math.Round(float64(clamped) * 100.0 / float64(totalFilled)))
		if pct == seat.progress {
			r.mu.Unlock()
			return nil
		}
		seat.progress = pct
		r.lastActiveAt = now
		msgs := r.preparePersonalBroadcastLocked(now)
		r.mu.Unlock()

		fanOutPersonal(msgs)
		return nil
	}

	clamped := max(0, min(filledCount, sudoku.BoardSize))
	pct := int(math.Round(float64(clamped) * 100.0 / float64(sudoku.BoardSize)))
	if pct == seat.progress {
		r.mu.Unlock()
		return nil
	}

	seat.progress = pct
	r.lastActiveAt = now
	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()

	fanOutPersonal(msgs)
	return nil
}

func (m *Manager) handleSubmitGuess(code, profileID string, connID uint64, rawWord string) error {
	r, seat, err := m.lockRoomForSeat(code, profileID, connID)
	if err != nil {
		return err
	}

	if r.gameID != GameWordtiles {
		r.mu.Unlock()
		return ErrInvalidState
	}

	now := m.now().UTC()
	if r.state == StateCountdown && r.startAt != nil && !now.Before(*r.startAt) {
		r.state = StatePlaying
	}
	if r.state != StatePlaying && r.state != StateFinished {
		r.mu.Unlock()
		return ErrInvalidState
	}
	if seat.status == PlayerForfeited {
		r.mu.Unlock()
		return ErrPlayerForfeited
	}
	if seat.status != PlayerActive {
		r.mu.Unlock()
		return nil
	}
	if r.wtPuzzle == nil {
		r.mu.Unlock()
		return ErrInvalidState
	}

	snap := r.wtPuzzle.snapshot
	normWord, ok := wordtiles.NormalizeWord(rawWord)
	if !ok || len(normWord) != snap.WordLength {
		r.mu.Unlock()
		return fmt.Errorf("%w: guess must be %d letters (A-Z)", ErrInvalidWord, snap.WordLength)
	}
	if !wordtiles.IsValidGuess(snap.WordLength, normWord) {
		r.mu.Unlock()
		return fmt.Errorf("%w: %q is not in the word list", ErrInvalidWord, normWord)
	}

	if r.hardMode {
		var hmErr error
		if snap.Mode == wordtiles.ModeQuordle {
			hmErr = wordtiles.ValidateQuordleHardMode(seat.wtBoards, normWord)
		} else {
			hmErr = wordtiles.ValidateHardMode(seat.wtRows, normWord)
		}
		if hmErr != nil {
			r.mu.Unlock()
			var viol *wordtiles.HardModeViolation
			if errors.As(hmErr, &viol) {
				return &HardModeError{Message: viol.Message}
			}
			return hmErr
		}
	}

	var pipRow []wordtiles.TileState
	solved := false
	if snap.Mode == wordtiles.ModeQuordle {
		guessIdx := len(seat.wtGuesses) + 1
		pipRow = make([]wordtiles.TileState, 4)
		allBoardsSolved := true
		var firstUnsolvedStates []wordtiles.TileState
		for b := range 4 {
			if seat.wtBoards[b].Solved {
				pipRow[b] = wordtiles.TileCorrect
				continue
			}
			states, evalErr := wordtiles.EvaluateGuess(r.wtPuzzle.targets[b], normWord)
			if evalErr != nil {
				r.mu.Unlock()
				return evalErr
			}
			if firstUnsolvedStates == nil {
				firstUnsolvedStates = states
			}
			seat.wtBoards[b].Rows = append(seat.wtBoards[b].Rows, wordtiles.EvaluatedGuess{
				Word:   normWord,
				States: states,
			})
			boardSolved := true
			hasPresent := false
			for _, st := range states {
				if st != wordtiles.TileCorrect {
					boardSolved = false
				}
				if st == wordtiles.TileCorrect || st == wordtiles.TilePresent {
					hasPresent = true
				}
			}
			if boardSolved {
				seat.wtBoards[b].Solved = true
				seat.wtBoards[b].SolvedAtGuess = guessIdx
				pipRow[b] = wordtiles.TileCorrect
			} else {
				allBoardsSolved = false
				if hasPresent {
					pipRow[b] = wordtiles.TilePresent
				} else {
					pipRow[b] = wordtiles.TileAbsent
				}
			}
		}
		if firstUnsolvedStates == nil {
			firstUnsolvedStates = []wordtiles.TileState{
				wordtiles.TileCorrect,
				wordtiles.TileCorrect,
				wordtiles.TileCorrect,
				wordtiles.TileCorrect,
				wordtiles.TileCorrect,
			}
		}
		seat.wtRows = append(seat.wtRows, wordtiles.EvaluatedGuess{Word: normWord, States: firstUnsolvedStates})
		solved = allBoardsSolved
	} else {
		states, evalErr := wordtiles.EvaluateGuess(r.wtPuzzle.targets[0], normWord)
		if evalErr != nil {
			r.mu.Unlock()
			return evalErr
		}
		seat.wtRows = append(seat.wtRows, wordtiles.EvaluatedGuess{Word: normWord, States: states})
		pipRow = states
		solved = true
		for _, st := range states {
			if st != wordtiles.TileCorrect {
				solved = false
				break
			}
		}
	}

	seat.wtGuesses = append(seat.wtGuesses, normWord)
	seat.wtPips = append(seat.wtPips, pipRow)
	seat.progress = int(math.Round(float64(len(seat.wtGuesses)) * 100.0 / float64(snap.MaxGuesses)))

	if solved {
		var elapsedMs int64 = 1
		if r.startAt != nil {
			elapsedMs = max(now.Sub(*r.startAt).Milliseconds(), 1)
		}
		finishedAt := now
		seat.status = PlayerFinished
		seat.progress = 100
		seat.elapsedMs = &elapsedMs
		seat.finishedAt = &finishedAt
		if seat.graceTimer != nil {
			seat.graceTimer.Stop()
			seat.graceTimer = nil
		}
		seat.reconnectDeadline = nil
		r.recomputeWordtilesRanksLocked()
	} else if len(seat.wtGuesses) >= snap.MaxGuesses {
		var elapsedMs int64 = 1
		if r.startAt != nil {
			elapsedMs = max(now.Sub(*r.startAt).Milliseconds(), 1)
		}
		finishedAt := now
		seat.status = PlayerDNF
		seat.elapsedMs = &elapsedMs
		seat.finishedAt = &finishedAt
		if seat.graceTimer != nil {
			seat.graceTimer.Stop()
			seat.graceTimer = nil
		}
		seat.reconnectDeadline = nil
	}

	r.lastActiveAt = now
	finishedNow := r.maybeFinishMatchLocked(now)
	matchNo := r.matchNumber
	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()

	fanOutPersonal(msgs)
	if finishedNow {
		m.logger.Info(
			"room match finished",
			slog.String("room_code", code),
			slog.Int("match_number", matchNo),
		)
	}
	return nil
}

func (m *Manager) handleSubmitSolution(code, profileID string, connID uint64, grid string, foundSelections []FoundSelection, nonogramsGrid []bool, crownsGrid []bool) error {
	r, seat, err := m.lockRoomForSeat(code, profileID, connID)
	if err != nil {
		return err
	}

	now := m.now().UTC()
	if r.state == StateCountdown && r.startAt != nil && !now.Before(*r.startAt) {
		r.state = StatePlaying
	}
	if r.state != StatePlaying && r.state != StateFinished {
		r.mu.Unlock()
		return ErrInvalidState
	}
	if seat.status == PlayerForfeited {
		r.mu.Unlock()
		return ErrPlayerForfeited
	}
	if seat.status == PlayerFinished {
		r.mu.Unlock()
		return nil
	}

	switch r.gameID {
	case GameWordsearch:
		if r.wsPuzzle == nil {
			r.mu.Unlock()
			return ErrInvalidState
		}
		selections := make([]wordsearch.Selection, len(foundSelections))
		for i, sel := range foundSelections {
			selections[i] = wordsearch.Selection{
				Start: wordsearch.Coord{Row: sel.StartRow, Col: sel.StartCol},
				End:   wordsearch.Coord{Row: sel.EndRow, Col: sel.EndCol},
			}
		}
		verifyRes, verifyErr := wordsearch.VerifySession(r.wsPuzzle.puzzle, selections)
		if verifyErr != nil || !verifyRes.Valid {
			r.mu.Unlock()
			return ErrInvalidSolution
		}
		seat.wsFoundCount = len(r.wsPuzzle.snapshot.Words)
	case GameNonograms:
		if r.ngPuzzle == nil {
			r.mu.Unlock()
			return ErrInvalidState
		}
		if !nonograms.VerifySolution(r.ngPuzzle.puzzle.RowClues, r.ngPuzzle.puzzle.ColClues, nonogramsGrid) {
			r.mu.Unlock()
			return ErrInvalidSolution
		}
	case GameCrowns:
		if r.crPuzzle == nil {
			r.mu.Unlock()
			return ErrInvalidState
		}
		if !crowns.VerifySolution(r.crPuzzle.pub.Size, r.crPuzzle.pub.Regions, crownsGrid) {
			r.mu.Unlock()
			return ErrInvalidSolution
		}
		seat.wsFoundCount = r.crPuzzle.pub.Size
	default:
		if r.puzzle == nil {
			r.mu.Unlock()
			return ErrInvalidState
		}
		if !isValidSolutionGrid(grid) || grid != r.puzzle.solution {
			r.mu.Unlock()
			return ErrInvalidSolution
		}
	}

	rank := r.nextRank
	r.nextRank++
	var elapsedMs int64
	if r.startAt != nil {
		elapsedMs = max(now.Sub(*r.startAt).Milliseconds(), 0)
	}
	finishedAt := now
	seat.status = PlayerFinished
	seat.progress = 100
	seat.rank = &rank
	seat.elapsedMs = &elapsedMs
	seat.finishedAt = &finishedAt
	if seat.graceTimer != nil {
		seat.graceTimer.Stop()
		seat.graceTimer = nil
	}
	seat.reconnectDeadline = nil

	r.lastActiveAt = now
	finishedNow := r.maybeFinishMatchLocked(now)
	matchNo := r.matchNumber
	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()

	fanOutPersonal(msgs)
	if finishedNow {
		m.logger.Info(
			"room match finished",
			slog.String("room_code", code),
			slog.Int("match_number", matchNo),
		)
	}
	return nil
}

func (m *Manager) handleRematch(code, profileID string, connID uint64) error {
	r, _, err := m.lockRoomForSeat(code, profileID, connID)
	if err != nil {
		return err
	}
	if r.state != StateFinished {
		r.mu.Unlock()
		return ErrInvalidState
	}
	if r.hostProfileID != profileID {
		r.mu.Unlock()
		return ErrNotHost
	}

	gameID := r.gameID
	difficulty := r.difficulty
	hintsAllowed := r.hintsAllowed
	wtMode := r.wordtilesMode
	wtHard := r.hardMode
	wsTheme := r.wsTheme
	matchNo := r.matchNumber
	r.mu.Unlock()

	var nextPuzzle *matchPuzzle
	var nextWTPuzzle *wordtilesMatchPuzzle
	var nextWSPuzzle *wordsearchMatchPuzzle
	var nextLGPuzzle *lettergridMatchPuzzle
	var nextNGPuzzle *nonogramsMatchPuzzle
	var nextCLPuzzle *clearingsMatchPuzzle
	var nextCRPuzzle *crownsMatchPuzzle
	var genErr error
	switch gameID {
	case GameWordtiles:
		nextWTPuzzle, genErr = m.buildWordtilesMatchPuzzle(wtMode, wtHard)
	case GameWordsearch:
		nextWSPuzzle, genErr = m.buildWordsearchMatchPuzzle(wordsearch.Difficulty(difficulty), wsTheme)
	case GameLettergrid:
		nextLGPuzzle, genErr = m.buildLettergridMatchPuzzle(lettergrid.Difficulty(difficulty))
	case GameNonograms:
		nextNGPuzzle, genErr = m.buildNonogramsMatchPuzzle(nonograms.Difficulty(difficulty))
	case GameClearings:
		nextCLPuzzle, genErr = m.buildClearingsMatchPuzzle(clearings.Difficulty(difficulty))
	case GameCrowns:
		nextCRPuzzle, genErr = m.buildCrownsMatchPuzzle(crowns.Difficulty(difficulty))
	default:
		nextPuzzle, genErr = m.buildMatchPuzzle(difficulty, hintsAllowed)
	}
	if genErr != nil {
		return genErr
	}

	var reErr error
	r, _, reErr = m.lockRoomForSeat(code, profileID, connID)
	if reErr != nil {
		return reErr
	}
	if r.state != StateFinished || r.matchNumber != matchNo {
		r.mu.Unlock()
		return ErrInvalidState
	}
	if r.hostProfileID != profileID {
		r.mu.Unlock()
		return ErrNotHost
	}

	// Keep only connected non-forfeited players, resetting per-match state for a new lobby.
	kept := make([]*playerSeat, 0, len(r.players))
	for _, p := range r.players {
		if !p.connected || p.status == PlayerForfeited {
			if p.graceTimer != nil {
				p.graceTimer.Stop()
				p.graceTimer = nil
			}
			if p.sub != nil {
				p.sub.close()
				p.sub = nil
			}
			continue
		}
		p.ready = false
		p.progress = 0
		p.status = PlayerActive
		p.rank = nil
		p.elapsedMs = nil
		p.finishedAt = nil
		p.reconnectDeadline = nil
		p.wtGuesses = nil
		p.wtRows = nil
		p.wtBoards = nil
		p.wtPips = nil
		p.wsFoundCount = 0
		p.lgFoundWords = nil
		p.lgFoundSet = nil
		p.lgScore = 0
		p.clRevealed = nil
		p.clHitMineIndex = nil
		kept = append(kept, p)
	}
	r.players = kept
	r.promoteHostLocked()

	now := m.now().UTC()
	switch gameID {
	case GameWordtiles:
		nextWTPuzzle.snapshot.HardMode = r.hardMode
		if r.wordtilesMode == nextWTPuzzle.snapshot.Mode {
			r.wtPendingPuzzle = nextWTPuzzle
		} else {
			r.wtPendingPuzzle = nil
		}
		r.wtPuzzle = nil
	case GameWordsearch:
		if r.difficulty == sudoku.Difficulty(nextWSPuzzle.snapshot.Difficulty) && r.wsTheme == wsTheme {
			r.wsPendingPuzzle = nextWSPuzzle
		} else {
			r.wsPendingPuzzle = nil
		}
		r.wsPuzzle = nil
	case GameLettergrid:
		if r.difficulty == sudoku.Difficulty(nextLGPuzzle.snapshot.pub.Difficulty) {
			r.lgPendingPuzzle = nextLGPuzzle
		} else {
			r.lgPendingPuzzle = nil
		}
		r.lgPuzzle = nil
		r.lgBreakdown = nil
	case GameNonograms:
		if r.difficulty == sudoku.Difficulty(nextNGPuzzle.pub.Difficulty) {
			r.ngPendingPuzzle = nextNGPuzzle
		} else {
			r.ngPendingPuzzle = nil
		}
		r.ngPuzzle = nil
	case GameClearings:
		if r.difficulty == sudoku.Difficulty(nextCLPuzzle.pub.Difficulty) {
			r.clPendingPuzzle = nextCLPuzzle
		} else {
			r.clPendingPuzzle = nil
		}
		r.clPuzzle = nil
	case GameCrowns:
		if r.difficulty == sudoku.Difficulty(nextCRPuzzle.pub.Difficulty) {
			r.crPendingPuzzle = nextCRPuzzle
		} else {
			r.crPendingPuzzle = nil
		}
		r.crPuzzle = nil
	default:
		nextPuzzle.snapshot.HintsAllowed = r.hintsAllowed
		if r.difficulty == nextPuzzle.snapshot.Difficulty {
			r.pendingPuzzle = nextPuzzle
		} else {
			r.pendingPuzzle = nil
		}
		r.puzzle = nil
	}
	r.state = StateLobby
	r.startAt = nil
	r.endsAt = nil
	r.finishedAt = nil
	r.nextRank = 1
	r.lastActiveAt = now
	if r.countdownTimer != nil {
		r.countdownTimer.Stop()
		r.countdownTimer = nil
	}
	if r.endTimer != nil {
		r.endTimer.Stop()
		r.endTimer = nil
	}

	playerCount := len(r.players)
	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()

	fanOutPersonal(msgs)
	m.logger.Info(
		"room rematch lobby ready",
		slog.String("room_code", code),
		slog.Int("player_count", playerCount),
	)
	return nil
}

func (m *Manager) handleLeave(code, profileID string, connID uint64) error {
	r, seat, err := m.lockRoomForSeat(code, profileID, connID)
	if err != nil {
		return err
	}

	if seat.graceTimer != nil {
		seat.graceTimer.Stop()
		seat.graceTimer = nil
	}
	oldSub := seat.sub
	seat.sub = nil
	seat.connected = false
	seat.reconnectDeadline = nil

	now := m.now().UTC()
	r.lastActiveAt = now

	if r.state == StateLobby || r.state == StateFinished {
		r.removePlayerLocked(profileID)
		r.promoteHostLocked()
	} else {
		if seat.status == PlayerActive {
			seat.status = PlayerForfeited
		}
		r.promoteHostLocked()
		r.maybeFinishMatchLocked(now)
	}

	if !r.hasConnectedPlayerLocked() {
		emptySince := now
		r.emptySince = &emptySince
	}

	isEmpty := len(r.players) == 0
	var msgs []personalMessage
	if !isEmpty {
		msgs = r.preparePersonalBroadcastLocked(now)
	}
	r.mu.Unlock()

	if oldSub != nil {
		oldSub.close()
	}
	if isEmpty {
		m.deleteIfEmpty(code, r)
	} else {
		fanOutPersonal(msgs)
	}
	return nil
}

func (m *Manager) expireGrace(code, profileID string, expectedConnID uint64) {
	m.mu.RLock()
	r, ok := m.rooms[code]
	if !ok {
		m.mu.RUnlock()
		return
	}
	r.mu.Lock()
	m.mu.RUnlock()

	if r.closed {
		r.mu.Unlock()
		return
	}

	seat := r.findPlayerLocked(profileID)
	if seat == nil || seat.connected || seat.connID != expectedConnID {
		r.mu.Unlock()
		return
	}

	seat.graceTimer = nil
	seat.reconnectDeadline = nil
	now := m.now().UTC()
	r.lastActiveAt = now

	switch r.state {
	case StateLobby, StateFinished:
		r.removePlayerLocked(profileID)
		r.promoteHostLocked()
	case StateCountdown, StatePlaying:
		if seat.status == PlayerActive {
			seat.status = PlayerForfeited
		}
		r.promoteHostLocked()
		r.maybeFinishMatchLocked(now)
	}

	isEmpty := len(r.players) == 0
	roomState := r.state
	var msgs []personalMessage
	if !isEmpty {
		msgs = r.preparePersonalBroadcastLocked(now)
	}
	r.mu.Unlock()

	if isEmpty {
		m.deleteIfEmpty(code, r)
	} else {
		fanOutPersonal(msgs)
	}

	m.logger.Info(
		"room grace expired",
		slog.String("room_code", code),
		slog.String("state", string(roomState)),
	)
}

func (m *Manager) lockRoomForSeat(code, profileID string, connID uint64) (*room, *playerSeat, error) {
	m.mu.RLock()
	r, ok := m.rooms[code]
	if !ok {
		m.mu.RUnlock()
		return nil, nil, ErrRoomNotFound
	}
	r.mu.Lock()
	m.mu.RUnlock()

	if r.closed {
		r.mu.Unlock()
		return nil, nil, ErrRoomNotFound
	}

	seat := r.findPlayerLocked(profileID)
	if seat == nil {
		r.mu.Unlock()
		return nil, nil, ErrPlayerNotInRoom
	}
	if !seat.connected || seat.connID != connID {
		r.mu.Unlock()
		return nil, nil, ErrInvalidState
	}
	return r, seat, nil
}

func (m *Manager) deleteIfEmpty(code string, expected *room) {
	m.mu.Lock()
	defer m.mu.Unlock()

	current, ok := m.rooms[code]
	if !ok || current != expected {
		return
	}
	current.mu.Lock()
	defer current.mu.Unlock()
	if len(current.players) == 0 {
		current.closeLocked()
		delete(m.rooms, code)
	}
}

func (m *Manager) ensureReaperLocked() {
	if m.reaperRunning || m.closed {
		return
	}
	m.reaperRunning = true
	m.wg.Add(1)
	go m.reaperLoop()
}

func (m *Manager) reaperLoop() {
	defer m.wg.Done()
	ticker := time.NewTicker(m.sweepInterval)
	defer ticker.Stop()

	for {
		select {
		case <-m.stopCh:
			return
		case <-ticker.C:
			if m.sweepExpiredRooms() {
				return
			}
		}
	}
}

func (m *Manager) sweepExpiredRooms() bool {
	now := m.now().UTC()
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.closed {
		m.reaperRunning = false
		return true
	}

	for code, r := range m.rooms {
		r.mu.Lock()
		expired := false
		if now.Sub(r.lastActiveAt) > m.idleRoomTTL {
			expired = true
		} else if len(r.players) == 0 {
			expired = true
		} else if r.emptySince != nil && now.Sub(*r.emptySince) > m.emptyRoomTTL && !r.hasPendingGraceLocked() {
			expired = true
		}
		if expired {
			r.closeLocked()
			delete(m.rooms, code)
		}
		r.mu.Unlock()

		if expired {
			m.logger.Info("room evicted", slog.String("room_code", code))
		}
	}

	if len(m.rooms) == 0 {
		m.reaperRunning = false
		return true
	}
	return false
}

func (m *Manager) buildMatchPuzzle(diff sudoku.Difficulty, hintsAllowed bool) (*matchPuzzle, error) {
	rec, err := m.generatePuzzle(diff)
	if err != nil {
		return nil, fmt.Errorf("generate room puzzle: %w", err)
	}
	return &matchPuzzle{
		snapshot: PuzzleSnapshot{
			PuzzleID:     rec.ID,
			Difficulty:   rec.Difficulty,
			Clues:        rec.Clues,
			HintsAllowed: hintsAllowed,
		},
		solution: rec.Solution,
	}, nil
}

func (m *Manager) buildWordtilesMatchPuzzle(mode wordtiles.Mode, hardMode bool) (*wordtilesMatchPuzzle, error) {
	p, err := m.generateWordtiles(mode)
	if err != nil {
		return nil, fmt.Errorf("generate wordtiles room puzzle: %w", err)
	}
	return &wordtilesMatchPuzzle{
		snapshot: WordtilesPuzzleSnapshot{
			PuzzleID:   p.ID,
			Mode:       p.Mode,
			WordLength: p.WordLength,
			BoardCount: p.BoardCount,
			MaxGuesses: p.MaxGuesses,
			HardMode:   hardMode,
		},
		targets: append([]string(nil), p.Targets...),
	}, nil
}

func newEmptyQuordleBoards(targets []string) []wordtiles.QuordleBoardState {
	boards := make([]wordtiles.QuordleBoardState, len(targets))
	for i := range targets {
		boards[i] = wordtiles.QuordleBoardState{
			Index: i,
			Rows:  []wordtiles.EvaluatedGuess{},
		}
	}
	return boards
}

func (r *room) recomputeWordtilesRanksLocked() {
	winners := make([]*playerSeat, 0, len(r.players))
	for _, p := range r.players {
		if p.status == PlayerFinished {
			winners = append(winners, p)
		}
	}
	sort.Slice(winners, func(i, j int) bool {
		gi, gj := len(winners[i].wtGuesses), len(winners[j].wtGuesses)
		if gi != gj {
			return gi < gj
		}
		var ei, ej int64
		if winners[i].elapsedMs != nil {
			ei = *winners[i].elapsedMs
		}
		if winners[j].elapsedMs != nil {
			ej = *winners[j].elapsedMs
		}
		if ei != ej {
			return ei < ej
		}
		if winners[i].finishedAt != nil && winners[j].finishedAt != nil && !winners[i].finishedAt.Equal(*winners[j].finishedAt) {
			return winners[i].finishedAt.Before(*winners[j].finishedAt)
		}
		return winners[i].identity.ProfileID < winners[j].identity.ProfileID
	})
	for idx, w := range winners {
		rank := idx + 1
		w.rank = &rank
	}
}

func (r *room) findPlayerLocked(profileID string) *playerSeat {
	for _, seat := range r.players {
		if seat.identity.ProfileID == profileID {
			return seat
		}
	}
	return nil
}

func (r *room) removePlayerLocked(profileID string) {
	filtered := r.players[:0]
	for _, seat := range r.players {
		if seat.identity.ProfileID == profileID {
			continue
		}
		filtered = append(filtered, seat)
	}
	r.players = filtered
}

func (r *room) promoteHostLocked() {
	if len(r.players) == 0 {
		return
	}
	if current := r.findPlayerLocked(r.hostProfileID); current != nil && current.connected && current.status != PlayerForfeited {
		return
	}
	for _, p := range r.players {
		if p.connected && p.status != PlayerForfeited {
			r.hostProfileID = p.identity.ProfileID
			r.hostHouseholdID = p.identity.HouseholdID
			return
		}
	}
	for _, p := range r.players {
		if p.status != PlayerForfeited {
			r.hostProfileID = p.identity.ProfileID
			r.hostHouseholdID = p.identity.HouseholdID
			return
		}
	}
	r.hostProfileID = r.players[0].identity.ProfileID
	r.hostHouseholdID = r.players[0].identity.HouseholdID
}

func (r *room) hasConnectedPlayerLocked() bool {
	for _, p := range r.players {
		if p.connected {
			return true
		}
	}
	return false
}

func (r *room) hasPendingGraceLocked() bool {
	for _, p := range r.players {
		if p.graceTimer != nil {
			return true
		}
	}
	return false
}

func (r *room) maybeFinishMatchLocked(now time.Time) bool {
	if r.state != StateCountdown && r.state != StatePlaying {
		return false
	}
	for _, p := range r.players {
		if p.status == PlayerActive {
			return false
		}
	}
	if r.countdownTimer != nil {
		r.countdownTimer.Stop()
		r.countdownTimer = nil
	}
	if r.endTimer != nil {
		r.endTimer.Stop()
		r.endTimer = nil
	}
	if r.gameID == GameLettergrid {
		r.finalizeLettergridMatchLocked(now)
	}
	finishedAt := now
	r.state = StateFinished
	r.finishedAt = &finishedAt
	return true
}

func (r *room) closeLocked() {
	if r.closed {
		return
	}
	r.closed = true
	if r.countdownTimer != nil {
		r.countdownTimer.Stop()
		r.countdownTimer = nil
	}
	if r.endTimer != nil {
		r.endTimer.Stop()
		r.endTimer = nil
	}
	for _, p := range r.players {
		if p.graceTimer != nil {
			p.graceTimer.Stop()
			p.graceTimer = nil
		}
		if p.sub != nil {
			p.sub.close()
			p.sub = nil
		}
	}
}

func (r *room) snapshotForPlayerLocked(now time.Time, recipientProfileID string) RoomSnapshot {
	players := make([]PlayerSnapshot, 0, len(r.players))
	var myWordtiles *WordtilesPlayerView
	var myLettergrid *LettergridPlayerView
	var maxGuesses int
	if r.wtPuzzle != nil {
		maxGuesses = r.wtPuzzle.snapshot.MaxGuesses
	}
	var totalWords int
	if r.wsPuzzle != nil {
		totalWords = len(r.wsPuzzle.snapshot.Words)
	}

	for _, p := range r.players {
		var finishedStr *string
		if p.finishedAt != nil {
			s := p.finishedAt.UTC().Format(canonicalTimestampLayout)
			finishedStr = &s
		}
		var deadlineStr *string
		if p.reconnectDeadline != nil {
			s := p.reconnectDeadline.UTC().Format(canonicalTimestampLayout)
			deadlineStr = &s
		}
		var pipsCopy [][]wordtiles.TileState
		if r.gameID == GameWordtiles && len(p.wtPips) > 0 {
			pipsCopy = make([][]wordtiles.TileState, len(p.wtPips))
			for i, row := range p.wtPips {
				pipsCopy[i] = append([]wordtiles.TileState(nil), row...)
			}
		}

		players = append(players, PlayerSnapshot{
			ProfileID:         p.identity.ProfileID,
			Nickname:          p.identity.Nickname,
			AvatarID:          p.identity.AvatarID,
			AccentColor:       p.identity.AccentColor,
			IsChild:           p.identity.IsChild,
			IsHost:            p.identity.ProfileID == r.hostProfileID,
			Connected:         p.connected,
			Ready:             p.ready,
			Progress:          p.progress,
			GuessesUsed:       len(p.wtGuesses),
			MaxGuesses:        maxGuesses,
			Pips:              pipsCopy,
			FoundCount:        p.wsFoundCount,
			TotalWords:        totalWords,
			Score:             p.lgScore,
			WordsFound:        len(p.lgFoundWords),
			Status:            p.status,
			Rank:              copyIntPtr(p.rank),
			ElapsedMs:         copyInt64Ptr(p.elapsedMs),
			FinishedAt:        finishedStr,
			ReconnectDeadline: deadlineStr,
		})

		if r.gameID == GameWordtiles && p.identity.ProfileID == recipientProfileID && r.state != StateLobby {
			rowsCopy := make([]wordtiles.EvaluatedGuess, len(p.wtRows))
			for i, row := range p.wtRows {
				rowsCopy[i] = wordtiles.EvaluatedGuess{
					Word:   row.Word,
					States: append([]wordtiles.TileState(nil), row.States...),
				}
			}
			boardsCopy := make([]wordtiles.QuordleBoardState, len(p.wtBoards))
			for i, b := range p.wtBoards {
				bRows := make([]wordtiles.EvaluatedGuess, len(b.Rows))
				for j, br := range b.Rows {
					bRows[j] = wordtiles.EvaluatedGuess{
						Word:   br.Word,
						States: append([]wordtiles.TileState(nil), br.States...),
					}
				}
				boardsCopy[i] = wordtiles.QuordleBoardState{
					Index:         b.Index,
					Rows:          bRows,
					Solved:        b.Solved,
					SolvedAtGuess: b.SolvedAtGuess,
				}
			}
			var targetsCopy []string
			if r.wtPuzzle != nil && (p.status == PlayerFinished || p.status == PlayerDNF || r.state == StateFinished) {
				targetsCopy = append([]string(nil), r.wtPuzzle.targets...)
			}
			myWordtiles = &WordtilesPlayerView{
				Guesses: append([]string(nil), p.wtGuesses...),
				Rows:    rowsCopy,
				Boards:  boardsCopy,
				Targets: targetsCopy,
			}
		}
		if r.gameID == GameLettergrid && p.identity.ProfileID == recipientProfileID && r.state != StateLobby {
			foundCopy := make([]LettergridFoundWord, len(p.lgFoundWords))
			for i, fw := range p.lgFoundWords {
				foundCopy[i] = LettergridFoundWord{
					Word:  fw.Word,
					Score: fw.Score,
					Path:  append([]LettergridCellCoord(nil), fw.Path...),
				}
			}
			myLettergrid = &LettergridPlayerView{
				FoundWords: foundCopy,
				Score:      p.lgScore,
			}
		}
	}

	var startAtStr *string
	if r.startAt != nil {
		s := r.startAt.UTC().Format(canonicalTimestampLayout)
		startAtStr = &s
	}
	var endsAtStr *string
	if r.endsAt != nil {
		s := r.endsAt.UTC().Format(canonicalTimestampLayout)
		endsAtStr = &s
	}
	var finishedAtStr *string
	if r.finishedAt != nil {
		s := r.finishedAt.UTC().Format(canonicalTimestampLayout)
		finishedAtStr = &s
	}

	var puzzleCopy *PuzzleSnapshot
	if r.puzzle != nil && r.state != StateLobby {
		snap := r.puzzle.snapshot
		puzzleCopy = &snap
	}
	var wtPuzzleCopy *WordtilesPuzzleSnapshot
	if r.wtPuzzle != nil && r.state != StateLobby {
		snap := r.wtPuzzle.snapshot
		wtPuzzleCopy = &snap
	}
	var wsPuzzleCopy *WordsearchPuzzleSnapshot
	if r.wsPuzzle != nil && r.state != StateLobby {
		snap := r.wsPuzzle.snapshot
		wsPuzzleCopy = &snap
	}
	var lgPuzzleCopy *LettergridPuzzleSnapshot
	if r.lgPuzzle != nil && r.state != StateLobby {
		snap := r.lgPuzzle.snapshot.pub
		lgPuzzleCopy = &snap
	}
	var lgBreakdownCopy *LettergridMatchBreakdown
	if r.lgBreakdown != nil && r.state == StateFinished {
		bd := *r.lgBreakdown
		lgBreakdownCopy = &bd
	}

	var ngPuzzleCopy *NonogramsPuzzleSnapshot
	if r.ngPuzzle != nil && r.state != StateLobby {
		pub := r.ngPuzzle.pub
		recipientFinished := r.state == StateFinished
		if !recipientFinished && recipientProfileID != "" {
			if recSeat := r.findPlayerLocked(recipientProfileID); recSeat != nil && recSeat.status == PlayerFinished {
				recipientFinished = true
			}
		}
		if recipientFinished {
			pub.Title = r.ngPuzzle.puzzle.Title
			pub.Category = r.ngPuzzle.puzzle.Category
			pub.Solution = append([]bool(nil), r.ngPuzzle.puzzle.Solution...)
		}
		ngPuzzleCopy = &pub
	}

	var myClearings *ClearingsPlayerView
	var clPuzzleCopy *ClearingsPuzzleSnapshot
	if r.gameID == GameClearings && r.clPuzzle != nil && r.state != StateLobby {
		pub := r.clPuzzle.pub
		clPuzzleCopy = &pub
		if recipientProfileID != "" {
			if recSeat := r.findPlayerLocked(recipientProfileID); recSeat != nil {
				total := r.clPuzzle.pub.Rows * r.clPuzzle.pub.Cols
				rev := make([]bool, total)
				counts := make([]int, total)
				for i := range counts {
					counts[i] = -1
				}
				for i := 0; i < len(recSeat.clRevealed) && i < total; i++ {
					if recSeat.clRevealed[i] {
						rev[i] = true
						if i < len(r.clPuzzle.counts) && !r.clPuzzle.puzzle.Mines[i] {
							counts[i] = r.clPuzzle.counts[i]
						}
					}
				}
				var minesCopy []bool
				if recSeat.status == PlayerDNF || recSeat.status == PlayerFinished || r.state == StateFinished {
					minesCopy = append([]bool(nil), r.clPuzzle.puzzle.Mines...)
				}
				var hitCopy *int
				if recSeat.clHitMineIndex != nil {
					v := *recSeat.clHitMineIndex
					hitCopy = &v
				}
				myClearings = &ClearingsPlayerView{
					Revealed:       rev,
					AdjacentCounts: counts,
					HitMineIndex:   hitCopy,
					Mines:          minesCopy,
				}
			}
		}
	}

	var crPuzzleCopy *CrownsPuzzleSnapshot
	if r.gameID == GameCrowns && r.crPuzzle != nil && r.state != StateLobby {
		pub := r.crPuzzle.pub
		pub.Regions = append([]int(nil), pub.Regions...)
		crPuzzleCopy = &pub
	}

	return RoomSnapshot{
		Code:                r.code,
		GameID:              r.gameID,
		State:               r.state,
		HostProfileID:       r.hostProfileID,
		Difficulty:          r.difficulty,
		HintsAllowed:        r.hintsAllowed,
		WordtilesMode:       r.wordtilesMode,
		HardMode:            r.hardMode,
		WordsearchTheme:     r.wsTheme,
		MaxPlayers:          MaxPlayers,
		MinPlayers:          MinPlayersToStart,
		MatchNumber:         r.matchNumber,
		CreatedAt:           r.createdAt.UTC().Format(canonicalTimestampLayout),
		StartAt:             startAtStr,
		EndsAt:              endsAtStr,
		FinishedAt:          finishedAtStr,
		ServerTime:          now.UTC().Format(canonicalTimestampLayout),
		Puzzle:              puzzleCopy,
		WordtilesPuzzle:     wtPuzzleCopy,
		WordsearchPuzzle:    wsPuzzleCopy,
		LettergridPuzzle:    lgPuzzleCopy,
		NonogramsPuzzle:     ngPuzzleCopy,
		ClearingsPuzzle:     clPuzzleCopy,
		CrownsPuzzle:        crPuzzleCopy,
		MyWordtiles:         myWordtiles,
		MyLettergrid:        myLettergrid,
		MyClearings:         myClearings,
		LettergridBreakdown: lgBreakdownCopy,
		Players:             players,
	}
}

type personalMessage struct {
	sub     *Subscription
	payload []byte
}

func (r *room) preparePersonalBroadcastLocked(now time.Time) []personalMessage {
	msgs := make([]personalMessage, 0, len(r.players))
	if r.gameID != GameWordtiles && r.gameID != GameLettergrid && r.gameID != GameNonograms && r.gameID != GameClearings {
		snap := r.snapshotForPlayerLocked(now, "")
		payload, err := json.Marshal(ServerMessage{
			Type: MsgTypeRoomState,
			Room: &snap,
		})
		if err != nil {
			return nil
		}
		for _, p := range r.players {
			if p.sub != nil {
				msgs = append(msgs, personalMessage{sub: p.sub, payload: payload})
			}
		}
		return msgs
	}

	for _, p := range r.players {
		if p.sub == nil {
			continue
		}
		snap := r.snapshotForPlayerLocked(now, p.identity.ProfileID)
		payload, err := json.Marshal(ServerMessage{
			Type: MsgTypeRoomState,
			Room: &snap,
		})
		if err != nil {
			continue
		}
		msgs = append(msgs, personalMessage{sub: p.sub, payload: payload})
	}
	return msgs
}

func fanOutPersonal(msgs []personalMessage) {
	for _, m := range msgs {
		m.sub.enqueue(m.payload)
	}
}

func defaultGenerateWordtilesPuzzle(mode wordtiles.Mode) (wordtiles.Puzzle, error) {
	var buf [8]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return wordtiles.Puzzle{}, fmt.Errorf("random wordtiles seed: %w", err)
	}
	seed := binary.BigEndian.Uint64(buf[:])
	return wordtiles.PracticePuzzle(seed, mode)
}

func parseGameIDOrDefault(raw string) (string, error) {
	trimmed := strings.ToLower(strings.TrimSpace(raw))
	switch trimmed {
	case "", GameSudoku:
		return GameSudoku, nil
	case GameWordtiles:
		return GameWordtiles, nil
	case GameWordsearch:
		return GameWordsearch, nil
	case GameLettergrid:
		return GameLettergrid, nil
	case GameNonograms:
		return GameNonograms, nil
	case GameClearings:
		return GameClearings, nil
	case GameCrowns:
		return GameCrowns, nil
	default:
		return "", fmt.Errorf("%w: gameId must be sudoku, wordtiles, wordsearch, lettergrid, nonograms, clearings, or crowns", ErrInvalidInput)
	}
}

func (m *Manager) buildLettergridMatchPuzzle(diff lettergrid.Difficulty) (*lettergridMatchPuzzle, error) {
	p, err := m.generateLettergrid(diff)
	if err != nil {
		return nil, fmt.Errorf("generate lettergrid room puzzle: %w", err)
	}
	return &lettergridMatchPuzzle{
		snapshot: lettergridMatchSnapshot{
			pub: LettergridPuzzleSnapshot{
				PuzzleID:    p.ID,
				Difficulty:  p.Difficulty,
				Size:        p.Size,
				MinWordLen:  p.MinWordLen,
				DurationSec: p.DurationSec,
				Cells:       append([]string(nil), p.Cells...),
				TotalWords:  p.TotalWords,
				MaxScore:    p.MaxScore,
			},
		},
		puzzle: p,
	}, nil
}

func defaultGenerateLettergridPuzzle(diff lettergrid.Difficulty) (lettergrid.Puzzle, error) {
	var buf [8]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return lettergrid.Puzzle{}, fmt.Errorf("random lettergrid seed: %w", err)
	}
	seed := binary.BigEndian.Uint64(buf[:])
	return lettergrid.PracticePuzzle(seed, diff)
}

func (m *Manager) buildNonogramsMatchPuzzle(diff nonograms.Difficulty) (*nonogramsMatchPuzzle, error) {
	p, err := m.generateNonograms(diff)
	if err != nil {
		return nil, fmt.Errorf("generate nonograms room puzzle: %w", err)
	}
	pub := p.PublicCopy()
	return &nonogramsMatchPuzzle{
		pub: NonogramsPuzzleSnapshot{
			PuzzleID:    pub.ID,
			Difficulty:  pub.Difficulty,
			Size:        pub.Size,
			RowClues:    pub.RowClues,
			ColClues:    pub.ColClues,
			TotalFilled: pub.TotalFilled,
		},
		puzzle: p,
	}, nil
}

func defaultGenerateNonogramsPuzzle(diff nonograms.Difficulty) (nonograms.Puzzle, error) {
	var buf [8]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return nonograms.Puzzle{}, fmt.Errorf("random nonograms seed: %w", err)
	}
	seed := binary.BigEndian.Uint64(buf[:])
	return nonograms.PracticePuzzle(seed, diff)
}

func (m *Manager) buildClearingsMatchPuzzle(diff clearings.Difficulty) (*clearingsMatchPuzzle, error) {
	p, err := m.generateClearings(diff)
	if err != nil {
		return nil, fmt.Errorf("generate clearings room puzzle: %w", err)
	}
	counts := clearings.AdjacentCounts(p.Rows, p.Cols, p.Mines)
	pub := p.PublicCopy()
	return &clearingsMatchPuzzle{
		pub: ClearingsPuzzleSnapshot{
			PuzzleID:   pub.ID,
			Difficulty: pub.Difficulty,
			Rows:       pub.Rows,
			Cols:       pub.Cols,
			MineCount:  pub.MineCount,
			StartRow:   pub.StartRow,
			StartCol:   pub.StartCol,
			TotalSafe:  pub.TotalSafe,
		},
		puzzle: p,
		counts: counts,
	}, nil
}

func defaultGenerateClearingsPuzzle(diff clearings.Difficulty) (clearings.Puzzle, error) {
	var buf [8]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return clearings.Puzzle{}, fmt.Errorf("random clearings seed: %w", err)
	}
	seed := binary.BigEndian.Uint64(buf[:])
	return clearings.PracticePuzzle(seed, diff)
}

func (m *Manager) buildCrownsMatchPuzzle(diff crowns.Difficulty) (*crownsMatchPuzzle, error) {
	p, err := m.generateCrowns(diff)
	if err != nil {
		return nil, fmt.Errorf("generate crowns room puzzle: %w", err)
	}
	pub := p.PublicCopy()
	return &crownsMatchPuzzle{
		pub: CrownsPuzzleSnapshot{
			PuzzleID:   pub.ID,
			Difficulty: pub.Difficulty,
			Size:       pub.Size,
			Regions:    append([]int(nil), pub.Regions...),
		},
		puzzle: p,
	}, nil
}

func defaultGenerateCrownsPuzzle(diff crowns.Difficulty) (crowns.Puzzle, error) {
	var buf [8]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return crowns.Puzzle{}, fmt.Errorf("random crowns seed: %w", err)
	}
	seed := binary.BigEndian.Uint64(buf[:])
	return crowns.PracticePuzzle(seed, diff)
}

func (m *Manager) handleClearingsAction(code, profileID string, connID uint64, isChord bool, row, col int, flaggedIndices []int) error {
	r, seat, err := m.lockRoomForSeat(code, profileID, connID)
	if err != nil {
		return err
	}
	if r.gameID != GameClearings || r.clPuzzle == nil {
		r.mu.Unlock()
		return ErrInvalidInput
	}
	if r.state != StatePlaying || seat.status != PlayerActive {
		r.mu.Unlock()
		return ErrInvalidState
	}

	total := r.clPuzzle.pub.Rows * r.clPuzzle.pub.Cols
	if len(seat.clRevealed) != total {
		seat.clRevealed = make([]bool, total)
	}
	flagged := make([]bool, total)
	for _, idx := range flaggedIndices {
		if idx >= 0 && idx < total {
			flagged[idx] = true
		}
	}

	var res clearings.RevealResult
	if isChord {
		res, err = clearings.ChordReveal(r.clPuzzle.puzzle, seat.clRevealed, flagged, row, col)
	} else {
		res, err = clearings.FloodReveal(r.clPuzzle.puzzle, seat.clRevealed, flagged, row, col)
	}
	if err != nil {
		r.mu.Unlock()
		return fmt.Errorf("%w: %w", ErrInvalidInput, err)
	}

	for _, idx := range res.NewlyRevealed {
		if idx >= 0 && idx < total {
			seat.clRevealed[idx] = true
		}
	}

	now := m.now().UTC()
	r.lastActiveAt = now

	if res.HitMine {
		mineIdx := res.MineIndex
		if mineIdx >= 0 && mineIdx < total {
			seat.clRevealed[mineIdx] = true
			seat.clHitMineIndex = &mineIdx
		}
		seat.status = PlayerDNF
		elapsed := elapsedFromStart(now, r.startAt)
		seat.elapsedMs = &elapsed
		seat.finishedAt = &now
	} else {
		revealedSafe := 0
		for i := 0; i < total; i++ {
			if seat.clRevealed[i] && !r.clPuzzle.puzzle.Mines[i] {
				revealedSafe++
			}
		}
		if r.clPuzzle.pub.TotalSafe > 0 {
			pct := (revealedSafe * 100) / r.clPuzzle.pub.TotalSafe
			if pct > 100 {
				pct = 100
			}
			seat.progress = pct
		}
		if res.Won || revealedSafe >= r.clPuzzle.pub.TotalSafe {
			seat.progress = 100
			seat.status = PlayerFinished
			rank := r.nextRank
			r.nextRank++
			seat.rank = &rank
			elapsed := elapsedFromStart(now, r.startAt)
			seat.elapsedMs = &elapsed
			seat.finishedAt = &now
		}
	}

	allDone := true
	for _, p := range r.players {
		if p.connected && p.status == PlayerActive {
			allDone = false
			break
		}
	}
	if allDone {
		r.state = StateFinished
		r.finishedAt = &now
	}

	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()
	fanOutPersonal(msgs)
	return nil
}

func elapsedFromStart(now time.Time, startAt *time.Time) int64 {
	if startAt == nil {
		return 0
	}
	ms := now.Sub(*startAt).Milliseconds()
	if ms < 0 {
		return 0
	}
	return ms
}

func (m *Manager) handleSubmitWord(code, profileID string, connID uint64, rawPath []LettergridCellCoord) error {
	r, seat, err := m.lockRoomForSeat(code, profileID, connID)
	if err != nil {
		return err
	}

	now := m.now().UTC()
	if r.state == StateCountdown && r.startAt != nil && !now.Before(*r.startAt) {
		r.state = StatePlaying
	}
	if r.gameID != GameLettergrid || r.state != StatePlaying || r.lgPuzzle == nil {
		r.mu.Unlock()
		return ErrInvalidState
	}
	if seat.status != PlayerActive {
		r.mu.Unlock()
		return ErrInvalidState
	}
	if r.endsAt != nil && !now.Before(*r.endsAt) {
		r.finalizeLettergridMatchLocked(now)
		r.state = StateFinished
		finishedAt := now
		r.finishedAt = &finishedAt
		if r.endTimer != nil {
			r.endTimer.Stop()
			r.endTimer = nil
		}
		msgs := r.preparePersonalBroadcastLocked(now)
		r.mu.Unlock()
		fanOutPersonal(msgs)
		return ErrInvalidState
	}

	path := make([]lettergrid.CellCoord, len(rawPath))
	for i, pt := range rawPath {
		path[i] = lettergrid.CellCoord{Row: pt.Row, Col: pt.Col}
	}
	word, score, valErr := lettergrid.ValidatePath(r.lgPuzzle.puzzle, path)
	if valErr != nil {
		r.mu.Unlock()
		return fmt.Errorf("%w: %v", ErrInvalidWord, valErr)
	}
	if seat.lgFoundSet == nil {
		seat.lgFoundSet = make(map[string]struct{})
	}
	if _, dup := seat.lgFoundSet[word]; dup {
		r.mu.Unlock()
		return fmt.Errorf("%w: already found %s", ErrInvalidInput, word)
	}
	seat.lgFoundSet[word] = struct{}{}
	seat.lgFoundWords = append(seat.lgFoundWords, LettergridFoundWord{
		Word:  word,
		Score: score,
		Path:  append([]LettergridCellCoord(nil), rawPath...),
	})
	seat.lgScore += score
	if r.lgPuzzle.puzzle.TotalWords > 0 {
		seat.progress = min(100, int(math.Round(float64(len(seat.lgFoundWords))*100.0/float64(r.lgPuzzle.puzzle.TotalWords))))
	}
	r.lastActiveAt = now

	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()
	fanOutPersonal(msgs)
	return nil
}

func (m *Manager) handleFinishEarly(code, profileID string, connID uint64) error {
	r, seat, err := m.lockRoomForSeat(code, profileID, connID)
	if err != nil {
		return err
	}

	now := m.now().UTC()
	if r.state == StateCountdown && r.startAt != nil && !now.Before(*r.startAt) {
		r.state = StatePlaying
	}
	if r.gameID != GameLettergrid || r.state != StatePlaying || r.lgPuzzle == nil {
		r.mu.Unlock()
		return ErrInvalidState
	}
	if seat.status != PlayerActive {
		r.mu.Unlock()
		return nil
	}

	var elapsedMs int64
	if r.startAt != nil && now.After(*r.startAt) {
		elapsedMs = now.Sub(*r.startAt).Milliseconds()
	}
	finishedAt := now
	seat.status = PlayerFinished
	seat.elapsedMs = &elapsedMs
	seat.finishedAt = &finishedAt
	r.recomputeLettergridRanksLocked()
	r.maybeFinishMatchLocked(now)
	r.lastActiveAt = now

	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()
	fanOutPersonal(msgs)
	return nil
}

func (m *Manager) expireLettergridMatch(code string, expectedMatch int) {
	m.mu.RLock()
	r, ok := m.rooms[code]
	if !ok {
		m.mu.RUnlock()
		return
	}
	r.mu.Lock()
	m.mu.RUnlock()

	if r.closed || r.gameID != GameLettergrid || r.matchNumber != expectedMatch {
		r.mu.Unlock()
		return
	}
	if r.state != StateCountdown && r.state != StatePlaying {
		r.mu.Unlock()
		return
	}

	now := m.now().UTC()
	r.finalizeLettergridMatchLocked(now)
	r.state = StateFinished
	finishedAt := now
	r.finishedAt = &finishedAt
	r.endTimer = nil
	if r.countdownTimer != nil {
		r.countdownTimer.Stop()
		r.countdownTimer = nil
	}
	r.lastActiveAt = now

	msgs := r.preparePersonalBroadcastLocked(now)
	r.mu.Unlock()
	fanOutPersonal(msgs)
}

func (r *room) recomputeLettergridRanksLocked() {
	ranked := make([]*playerSeat, 0, len(r.players))
	for _, p := range r.players {
		if p.status != PlayerForfeited {
			ranked = append(ranked, p)
		}
	}
	sort.Slice(ranked, func(i, j int) bool {
		if ranked[i].lgScore != ranked[j].lgScore {
			return ranked[i].lgScore > ranked[j].lgScore
		}
		if len(ranked[i].lgFoundWords) != len(ranked[j].lgFoundWords) {
			return len(ranked[i].lgFoundWords) > len(ranked[j].lgFoundWords)
		}
		var ei, ej int64
		if ranked[i].elapsedMs != nil {
			ei = *ranked[i].elapsedMs
		}
		if ranked[j].elapsedMs != nil {
			ej = *ranked[j].elapsedMs
		}
		if ei != ej {
			return ei < ej
		}
		return ranked[i].identity.ProfileID < ranked[j].identity.ProfileID
	})
	for idx, p := range ranked {
		rank := idx + 1
		p.rank = &rank
	}
}

func (r *room) finalizeLettergridMatchLocked(now time.Time) {
	if r.lgPuzzle == nil {
		return
	}
	for _, p := range r.players {
		if p.status == PlayerActive {
			var elapsedMs int64
			if r.startAt != nil && now.After(*r.startAt) {
				elapsedMs = now.Sub(*r.startAt).Milliseconds()
			}
			finishedAt := now
			p.status = PlayerFinished
			p.elapsedMs = &elapsedMs
			p.finishedAt = &finishedAt
		}
	}
	r.recomputeLettergridRanksLocked()

	wordOwners := make(map[string]int)
	for _, p := range r.players {
		if p.status == PlayerForfeited {
			continue
		}
		for _, fw := range p.lgFoundWords {
			wordOwners[fw.Word]++
		}
	}

	playerBreakdowns := make([]LettergridPlayerBreakdown, 0, len(r.players))
	for _, p := range r.players {
		if p.status == PlayerForfeited {
			continue
		}
		unique := make([]lettergrid.ScoredWord, 0)
		shared := make([]lettergrid.ScoredWord, 0)
		for _, fw := range p.lgFoundWords {
			sw := lettergrid.ScoredWord{Word: fw.Word, Score: fw.Score}
			if wordOwners[fw.Word] == 1 {
				unique = append(unique, sw)
			} else {
				shared = append(shared, sw)
			}
		}
		sort.Slice(unique, func(i, j int) bool {
			if unique[i].Score != unique[j].Score {
				return unique[i].Score > unique[j].Score
			}
			return unique[i].Word < unique[j].Word
		})
		sort.Slice(shared, func(i, j int) bool {
			if shared[i].Score != shared[j].Score {
				return shared[i].Score > shared[j].Score
			}
			return shared[i].Word < shared[j].Word
		})
		playerBreakdowns = append(playerBreakdowns, LettergridPlayerBreakdown{
			ProfileID:   p.identity.ProfileID,
			Nickname:    p.identity.Nickname,
			UniqueWords: unique,
			SharedWords: shared,
		})
	}

	allSolved := lettergrid.SolveBoard(r.lgPuzzle.puzzle)
	topMissed := make([]lettergrid.ScoredWord, 0, 10)
	for _, sw := range allSolved {
		if wordOwners[sw.Word] > 0 {
			continue
		}
		topMissed = append(topMissed, lettergrid.ScoredWord{Word: sw.Word, Score: sw.Score})
		if len(topMissed) >= 10 {
			break
		}
	}

	r.lgBreakdown = &LettergridMatchBreakdown{
		TotalPossibleWords: len(allSolved),
		Players:            playerBreakdowns,
		TopMissedWords:     topMissed,
	}
}

func parseWordsearchThemeOrDefault(raw string) (string, error) {
	trimmed := strings.ToLower(strings.TrimSpace(raw))
	if trimmed == "" {
		return "", nil
	}
	if _, ok := packs.ThemeByID(trimmed); !ok {
		return "", fmt.Errorf("%w: unknown wordsearch theme %q", ErrInvalidInput, raw)
	}
	return trimmed, nil
}

func (m *Manager) buildWordsearchMatchPuzzle(diff wordsearch.Difficulty, theme string) (*wordsearchMatchPuzzle, error) {
	p, err := m.generateWordsearch(diff, theme)
	if err != nil {
		return nil, fmt.Errorf("generate wordsearch room puzzle: %w", err)
	}
	pub := p.PublicCopy()
	return &wordsearchMatchPuzzle{
		snapshot: WordsearchPuzzleSnapshot{
			PuzzleID:   pub.ID,
			Difficulty: pub.Difficulty,
			Theme:      pub.Theme,
			ThemeName:  pub.ThemeName,
			Rows:       pub.Rows,
			Cols:       pub.Cols,
			Grid:       pub.Grid,
			Words:      pub.Words,
		},
		puzzle: p,
	}, nil
}

func defaultGenerateWordsearchPuzzle(diff wordsearch.Difficulty, theme string) (wordsearch.Puzzle, error) {
	var buf [8]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return wordsearch.Puzzle{}, fmt.Errorf("random seed: %w", err)
	}
	seed := binary.BigEndian.Uint64(buf[:])
	return wordsearch.PracticePuzzle(seed, diff, theme)
}

func parseWordtilesModeOrDefault(raw string) (wordtiles.Mode, wordtiles.ModeConfig, error) {
	trimmed := strings.ToLower(strings.TrimSpace(raw))
	if trimmed == "" {
		trimmed = string(wordtiles.Mode5Letter)
	}
	mode := wordtiles.Mode(trimmed)
	cfg, err := wordtiles.ConfigForMode(mode)
	if err != nil {
		return "", wordtiles.ModeConfig{}, fmt.Errorf("%w: wordtilesMode must be 4-letter, 5-letter, 6-letter, or quordle", ErrInvalidInput)
	}
	return mode, cfg, nil
}

func defaultGeneratePuzzle(diff sudoku.Difficulty) (sudoku.PuzzleRecord, error) {
	var buf [8]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return sudoku.PuzzleRecord{}, fmt.Errorf("random seed: %w", err)
	}
	seed := binary.BigEndian.Uint64(buf[:])
	return sudoku.GenerateWithOptions(seed, diff, sudoku.GenerateOptions{
		Symmetry:     sudoku.SymmetryMixed,
		EasyMinClues: sudoku.DefaultEasyMinClues,
	})
}

func parseDifficultyOrDefault(raw string) (sudoku.Difficulty, error) {
	trimmed := strings.ToLower(strings.TrimSpace(raw))
	switch trimmed {
	case "", string(sudoku.DifficultyMedium):
		return sudoku.DifficultyMedium, nil
	case string(sudoku.DifficultyEasy):
		return sudoku.DifficultyEasy, nil
	case string(sudoku.DifficultyHard):
		return sudoku.DifficultyHard, nil
	default:
		return "", fmt.Errorf("%w: difficulty must be easy, medium, or hard", ErrInvalidInput)
	}
}

func isValidSolutionGrid(grid string) bool {
	if len(grid) != sudoku.BoardSize {
		return false
	}
	for i := range len(grid) {
		if grid[i] < '1' || grid[i] > '9' {
			return false
		}
	}
	return true
}

func copyIntPtr(v *int) *int {
	if v == nil {
		return nil
	}
	c := *v
	return &c
}

func copyInt64Ptr(v *int64) *int64 {
	if v == nil {
		return nil
	}
	c := *v
	return &c
}
