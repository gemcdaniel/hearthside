package rooms

import (
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/gemcdaniel/hearthside/engine/sudoku"
)

// ManagerOptions configures timing, puzzle generation, and logging for a Manager.
type ManagerOptions struct {
	Logger            *slog.Logger
	Now               func() time.Time
	CountdownDuration time.Duration
	ReconnectGrace    time.Duration
	IdleRoomTTL       time.Duration
	EmptyRoomTTL      time.Duration
	SweepInterval     time.Duration
	PuzzleGenerator   func(sudoku.Difficulty) (sudoku.PuzzleRecord, error)
}

type matchPuzzle struct {
	snapshot PuzzleSnapshot
	solution string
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
	connID            uint64
	sub               *Subscription
	graceTimer        *time.Timer
}

type room struct {
	mu             sync.Mutex
	code           string
	state          RoomState
	hostProfileID  string
	difficulty     sudoku.Difficulty
	hintsAllowed   bool
	matchNumber    int
	createdAt      time.Time
	lastActiveAt   time.Time
	emptySince     *time.Time
	startAt        *time.Time
	finishedAt     *time.Time
	nextRank       int
	puzzle         *matchPuzzle
	pendingPuzzle  *matchPuzzle
	countdownTimer *time.Timer
	players        []*playerSeat
	closed         bool
}

// Manager coordinates in-memory real-time head-to-head rooms and their lifecycles.
// Lock ordering invariant: never acquire Manager.mu while holding room.mu.
type Manager struct {
	mu                sync.RWMutex
	rooms             map[string]*room
	closed            bool
	reaperRunning     bool
	logger            *slog.Logger
	now               func() time.Time
	countdownDuration time.Duration
	reconnectGrace    time.Duration
	idleRoomTTL       time.Duration
	emptyRoomTTL      time.Duration
	sweepInterval     time.Duration
	generatePuzzle    func(sudoku.Difficulty) (sudoku.PuzzleRecord, error)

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

	m := &Manager{
		rooms:             make(map[string]*room),
		logger:            logger,
		now:               nowFn,
		countdownDuration: countdown,
		reconnectGrace:    grace,
		idleRoomTTL:       idleTTL,
		emptyRoomTTL:      emptyTTL,
		sweepInterval:     sweepInterval,
		generatePuzzle:    genFn,
		stopCh:            make(chan struct{}),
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

// CreateRoom allocates a new private room hosted by host with the requested difficulty and hint rules.
func (m *Manager) CreateRoom(host PlayerIdentity, rawDifficulty string, hintsAllowed bool) (RoomSnapshot, error) {
	if strings.TrimSpace(host.ProfileID) == "" {
		return RoomSnapshot{}, fmt.Errorf("%w: host profileId is required", ErrInvalidInput)
	}
	diff, err := parseDifficultyOrDefault(rawDifficulty)
	if err != nil {
		return RoomSnapshot{}, err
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
		code:          code,
		state:         StateLobby,
		hostProfileID: host.ProfileID,
		difficulty:    diff,
		hintsAllowed:  hintsAllowed,
		createdAt:     now,
		lastActiveAt:  now,
		emptySince:    &emptySince,
		nextRank:      1,
		players: []*playerSeat{
			{
				identity: host,
				status:   PlayerActive,
			},
		},
	}
	m.rooms[code] = r
	m.ensureReaperLocked()
	snapshot := r.snapshotLocked(now)
	m.mu.Unlock()

	m.logger.Info(
		"room created",
		slog.String("room_code", code),
		slog.String("difficulty", string(diff)),
		slog.Bool("hints_allowed", hintsAllowed),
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

	var hostNickname string
	hasEligibleSeat := false
	for _, seat := range r.players {
		if seat.identity.ProfileID == r.hostProfileID {
			hostNickname = seat.identity.Nickname
		}
		if profileID != "" && seat.identity.ProfileID == profileID && seat.status != PlayerForfeited {
			hasEligibleSeat = true
		}
	}

	joinable := hasEligibleSeat || (r.state == StateLobby && len(r.players) < MaxPlayers)
	return RoomSummary{
		Code:         r.code,
		State:        r.state,
		Difficulty:   r.difficulty,
		HintsAllowed: r.hintsAllowed,
		PlayerCount:  len(r.players),
		MaxPlayers:   MaxPlayers,
		Joinable:     joinable,
		HostNickname: hostNickname,
	}, nil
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
	payload, subs := r.prepareBroadcastLocked(now)
	r.mu.Unlock()

	if replacedSub != nil {
		replacedSub.close()
	}
	fanOut(payload, subs)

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
	payload, subs := r.prepareBroadcastLocked(now)
	r.mu.Unlock()

	fanOut(payload, subs)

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
		return m.handleUpdateSettings(code, profileID, connID, msg.Difficulty, msg.HintsAllowed)
	case MsgTypeStartMatch:
		return m.handleStartMatch(code, profileID, connID, msg.Force)
	case MsgTypeProgress:
		if msg.FilledCount == nil {
			return fmt.Errorf("%w: filledCount is required", ErrInvalidInput)
		}
		return m.handleProgress(code, profileID, connID, *msg.FilledCount)
	case MsgTypeSubmitSolution:
		return m.handleSubmitSolution(code, profileID, connID, msg.SolutionGrid)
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
	payload, subs := r.prepareBroadcastLocked(now)
	r.mu.Unlock()

	fanOut(payload, subs)
	return nil
}

func (m *Manager) handleUpdateSettings(code, profileID string, connID uint64, rawDifficulty string, hintsAllowed *bool) error {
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

	newDiff := r.difficulty
	if strings.TrimSpace(rawDifficulty) != "" {
		parsed, parseErr := parseDifficultyOrDefault(rawDifficulty)
		if parseErr != nil {
			r.mu.Unlock()
			return parseErr
		}
		newDiff = parsed
	}
	newHints := r.hintsAllowed
	if hintsAllowed != nil {
		newHints = *hintsAllowed
	}

	changed := newDiff != r.difficulty || newHints != r.hintsAllowed
	if newDiff != r.difficulty {
		r.pendingPuzzle = nil
	} else if r.pendingPuzzle != nil {
		r.pendingPuzzle.snapshot.HintsAllowed = newHints
	}
	r.difficulty = newDiff
	r.hintsAllowed = newHints
	if changed {
		for _, p := range r.players {
			if p.identity.ProfileID != r.hostProfileID {
				p.ready = false
			}
		}
	}

	now := m.now().UTC()
	r.lastActiveAt = now
	payload, subs := r.prepareBroadcastLocked(now)
	r.mu.Unlock()

	fanOut(payload, subs)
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

	// Capture puzzle selection under lock, releasing lock if puzzle generation is needed.
	difficulty := r.difficulty
	hintsAllowed := r.hintsAllowed
	var prepared *matchPuzzle
	if r.pendingPuzzle != nil && r.pendingPuzzle.snapshot.Difficulty == difficulty {
		prepared = r.pendingPuzzle
		prepared.snapshot.HintsAllowed = hintsAllowed
		r.pendingPuzzle = nil
	}

	if prepared == nil {
		r.mu.Unlock()
		generated, genErr := m.buildMatchPuzzle(difficulty, hintsAllowed)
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
		if r.difficulty != difficulty {
			// Host changed difficulty concurrently before this start finished generating; abort cleanly.
			r.mu.Unlock()
			return ErrInvalidState
		}
		prepared = generated
		prepared.snapshot.HintsAllowed = r.hintsAllowed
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
	r.finishedAt = nil
	r.nextRank = 1
	r.puzzle = prepared
	r.lastActiveAt = now

	if r.countdownTimer != nil {
		r.countdownTimer.Stop()
	}
	r.countdownTimer = time.AfterFunc(m.countdownDuration, func() {
		m.transitionToPlaying(code, matchNo)
	})

	playerCount := len(r.players)
	payload, subs := r.prepareBroadcastLocked(now)
	r.mu.Unlock()

	fanOut(payload, subs)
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
	payload, subs := r.prepareBroadcastLocked(now)
	r.mu.Unlock()

	fanOut(payload, subs)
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

	clamped := max(0, min(filledCount, sudoku.BoardSize))
	pct := int(math.Round(float64(clamped) * 100.0 / float64(sudoku.BoardSize)))
	if pct == seat.progress {
		r.mu.Unlock()
		return nil
	}

	seat.progress = pct
	r.lastActiveAt = now
	payload, subs := r.prepareBroadcastLocked(now)
	r.mu.Unlock()

	fanOut(payload, subs)
	return nil
}

func (m *Manager) handleSubmitSolution(code, profileID string, connID uint64, grid string) error {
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
	if r.puzzle == nil {
		r.mu.Unlock()
		return ErrInvalidState
	}

	if !isValidSolutionGrid(grid) || grid != r.puzzle.solution {
		r.mu.Unlock()
		return ErrInvalidSolution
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
	payload, subs := r.prepareBroadcastLocked(now)
	r.mu.Unlock()

	fanOut(payload, subs)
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

	difficulty := r.difficulty
	hintsAllowed := r.hintsAllowed
	matchNo := r.matchNumber
	r.mu.Unlock()

	nextPuzzle, genErr := m.buildMatchPuzzle(difficulty, hintsAllowed)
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
		kept = append(kept, p)
	}
	r.players = kept
	r.promoteHostLocked()

	now := m.now().UTC()
	nextPuzzle.snapshot.HintsAllowed = r.hintsAllowed
	if r.difficulty == nextPuzzle.snapshot.Difficulty {
		r.pendingPuzzle = nextPuzzle
	} else {
		r.pendingPuzzle = nil
	}
	r.state = StateLobby
	r.puzzle = nil
	r.startAt = nil
	r.finishedAt = nil
	r.nextRank = 1
	r.lastActiveAt = now
	if r.countdownTimer != nil {
		r.countdownTimer.Stop()
		r.countdownTimer = nil
	}

	playerCount := len(r.players)
	payload, subs := r.prepareBroadcastLocked(now)
	r.mu.Unlock()

	fanOut(payload, subs)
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
	var payload []byte
	var subs []*Subscription
	if !isEmpty {
		payload, subs = r.prepareBroadcastLocked(now)
	}
	r.mu.Unlock()

	if oldSub != nil {
		oldSub.close()
	}
	if isEmpty {
		m.deleteIfEmpty(code, r)
	} else {
		fanOut(payload, subs)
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
	var payload []byte
	var subs []*Subscription
	if !isEmpty {
		payload, subs = r.prepareBroadcastLocked(now)
	}
	r.mu.Unlock()

	if isEmpty {
		m.deleteIfEmpty(code, r)
	} else {
		fanOut(payload, subs)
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
			return
		}
	}
	for _, p := range r.players {
		if p.status != PlayerForfeited {
			r.hostProfileID = p.identity.ProfileID
			return
		}
	}
	r.hostProfileID = r.players[0].identity.ProfileID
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

func (r *room) snapshotLocked(now time.Time) RoomSnapshot {
	players := make([]PlayerSnapshot, 0, len(r.players))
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
			Status:            p.status,
			Rank:              copyIntPtr(p.rank),
			ElapsedMs:         copyInt64Ptr(p.elapsedMs),
			FinishedAt:        finishedStr,
			ReconnectDeadline: deadlineStr,
		})
	}

	var startAtStr *string
	if r.startAt != nil {
		s := r.startAt.UTC().Format(canonicalTimestampLayout)
		startAtStr = &s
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

	return RoomSnapshot{
		Code:          r.code,
		State:         r.state,
		HostProfileID: r.hostProfileID,
		Difficulty:    r.difficulty,
		HintsAllowed:  r.hintsAllowed,
		MaxPlayers:    MaxPlayers,
		MinPlayers:    MinPlayersToStart,
		MatchNumber:   r.matchNumber,
		CreatedAt:     r.createdAt.UTC().Format(canonicalTimestampLayout),
		StartAt:       startAtStr,
		FinishedAt:    finishedAtStr,
		ServerTime:    now.UTC().Format(canonicalTimestampLayout),
		Puzzle:        puzzleCopy,
		Players:       players,
	}
}

func (r *room) prepareBroadcastLocked(now time.Time) ([]byte, []*Subscription) {
	snap := r.snapshotLocked(now)
	msg := ServerMessage{
		Type: MsgTypeRoomState,
		Room: &snap,
	}
	payload, err := json.Marshal(msg)
	if err != nil {
		return nil, nil
	}

	subs := make([]*Subscription, 0, len(r.players))
	for _, p := range r.players {
		if p.sub != nil {
			subs = append(subs, p.sub)
		}
	}
	return payload, subs
}

func fanOut(payload []byte, subs []*Subscription) {
	if len(payload) == 0 || len(subs) == 0 {
		return
	}
	for _, sub := range subs {
		sub.enqueue(payload)
	}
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
