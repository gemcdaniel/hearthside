package cardrooms

import (
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/gemcdaniel/hearthside/engine/board/trail"
	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	// DefaultMaxRooms caps concurrent in-memory card rooms.
	DefaultMaxRooms = 256
	// DefaultReconnectGrace preserves a dropped human seat for 60 seconds (D52).
	DefaultReconnectGrace = 60 * time.Second
	// DefaultTakeoverGrace allows host manual CPU takeover after 15 seconds disconnected.
	DefaultTakeoverGrace = 15 * time.Second
	// DefaultBotTurnDelay gives CPU turns a natural, readable cadence.
	DefaultBotTurnDelay = 750 * time.Millisecond
	// DefaultEmptyRoomTTL evicts card rooms with zero connected sockets.
	DefaultEmptyRoomTTL = 5 * time.Minute
	// DefaultIdleRoomTTL evicts inactive card rooms regardless of open sockets.
	DefaultIdleRoomTTL = 30 * time.Minute
	// DefaultMaxRoomsPerHost limits concurrent open/active rooms hosted by one user.
	DefaultMaxRoomsPerHost = 4
	// DefaultSweepInterval controls background stale card room eviction cadence.
	DefaultSweepInterval = 1 * time.Minute

	maxRoomOptionsBytes = 4096
	codeAlphabet        = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
	codeLength          = 6
	sendBufSize         = 32
)

// ManagerOptions configures a cardrooms Manager.
type ManagerOptions struct {
	MaxRooms        int
	MaxRoomsPerHost int
	EmptyRoomTTL    time.Duration
	IdleRoomTTL     time.Duration
	SweepInterval   time.Duration
	ReconnectGrace  time.Duration
	TakeoverGrace   time.Duration
	BotTurnDelay    time.Duration
	Logger          *slog.Logger
	Now             func() time.Time
	SeedFunc        func() uint64
	OnMatchFinished func(MatchFinishedEvent)
}

// Subscription represents one active WebSocket connection seated in a card room.
type Subscription struct {
	RoomCode  string
	UserID    string
	SeatIndex int
	ConnID    uint64
	SendCh    chan []byte
	Done      chan struct{}
	closeOnce sync.Once
}

func (s *Subscription) closeDone() {
	s.closeOnce.Do(func() {
		close(s.Done)
	})
}

type seatRecord struct {
	slot           SeatSlot
	sub            *Subscription
	graceTimer     *time.Timer
	disconnectedAt *time.Time
	left           bool
}

type room struct {
	code             string
	gameID           string
	driver           CardGameDriver
	options          json.RawMessage
	status           RoomStatus
	hostUserID       string
	seats            []*seatRecord
	gameState        GameState
	summary          json.RawMessage
	banter           *cards.BanterEngine
	cpuSpeed         CPUSpeed
	adultBanterReq   bool
	tieSpeedToBanter bool
	lastBanterDurMs  int
	turnBeat         int
	banterSeq        uint64
	matchSeq         uint64
	botTimer         *time.Timer
	botGen           uint64
	nextConnID       uint64
	createdAt        time.Time
	lastUpdated      time.Time
}

// Manager orchestrates in-memory multiplayer card rooms with hidden-hand redaction.
type Manager struct {
	mu              sync.Mutex
	drivers         map[string]CardGameDriver
	rooms           map[string]*room
	maxRooms        int
	maxRoomsPerHost int
	emptyRoomTTL    time.Duration
	idleRoomTTL     time.Duration
	sweepInterval   time.Duration
	reconnectGrace  time.Duration
	takeoverGrace   time.Duration
	botTurnDelay    time.Duration
	logger          *slog.Logger
	now             func() time.Time
	seedFunc        func() uint64
	onMatchFinished func(MatchFinishedEvent)
	closed          bool
	reaperRunning   bool
	stopCh          chan struct{}
	stopOnce        sync.Once
	wg              sync.WaitGroup
}

// NewManager creates a new card room Manager.
func NewManager(opts ManagerOptions) *Manager {
	maxRooms := opts.MaxRooms
	if maxRooms <= 0 {
		maxRooms = DefaultMaxRooms
	}
	maxRoomsPerHost := opts.MaxRoomsPerHost
	if maxRoomsPerHost <= 0 {
		maxRoomsPerHost = DefaultMaxRoomsPerHost
	}
	emptyTTL := opts.EmptyRoomTTL
	if emptyTTL <= 0 {
		emptyTTL = DefaultEmptyRoomTTL
	}
	idleTTL := opts.IdleRoomTTL
	if idleTTL <= 0 {
		idleTTL = DefaultIdleRoomTTL
	}
	sweepInterval := opts.SweepInterval
	if sweepInterval <= 0 {
		sweepInterval = DefaultSweepInterval
	}
	grace := opts.ReconnectGrace
	if grace <= 0 {
		grace = DefaultReconnectGrace
	}
	takeoverGrace := opts.TakeoverGrace
	if takeoverGrace == 0 {
		if DefaultTakeoverGrace < grace {
			takeoverGrace = DefaultTakeoverGrace
		} else {
			takeoverGrace = grace
		}
	} else if takeoverGrace < 0 {
		takeoverGrace = 0
	}
	botDelay := opts.BotTurnDelay
	if botDelay < 0 {
		botDelay = 0
	}
	if opts.BotTurnDelay == 0 {
		botDelay = DefaultBotTurnDelay
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.New(slog.NewJSONHandler(io.Discard, nil))
	}
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	seedFunc := opts.SeedFunc
	if seedFunc == nil {
		seedFunc = cryptoSeed
	}
	m := &Manager{
		drivers:         make(map[string]CardGameDriver),
		rooms:           make(map[string]*room),
		maxRooms:        maxRooms,
		maxRoomsPerHost: maxRoomsPerHost,
		emptyRoomTTL:    emptyTTL,
		idleRoomTTL:     idleTTL,
		sweepInterval:   sweepInterval,
		reconnectGrace:  grace,
		takeoverGrace:   takeoverGrace,
		botTurnDelay:    botDelay,
		logger:          logger,
		now:             now,
		seedFunc:        seedFunc,
		onMatchFinished: opts.OnMatchFinished,
		stopCh:          make(chan struct{}),
	}
	m.drivers["crazyeights"] = NewCrazyEightsDriver()
	m.drivers["gofish"] = NewGoFishDriver()
	m.drivers["hearts"] = NewHeartsDriver()
	m.drivers["euchre"] = NewEuchreDriver()
	m.drivers["spades"] = NewSpadesDriver()
	m.drivers["ginrummy"] = NewGinRummyDriver()
	m.drivers["cribbage"] = NewCribbageDriver()
	m.drivers["rummy500"] = NewRummy500Driver()
	m.drivers["connectfour"] = NewConnectFourDriver()
	m.drivers["checkers"] = NewCheckersDriver()
	m.drivers["reversi"] = NewReversiDriver()
	m.drivers["mancala"] = NewMancalaDriver()
	m.drivers["backgammon"] = NewBackgammonDriver()
	m.drivers["chess"] = NewChessDriver()
	m.drivers["wondertrail"] = NewWonderTrailDriver()
	m.drivers["yacht"] = NewYachtDriver()
	m.drivers["farkle"] = NewFarkleDriver()
	m.drivers["dominoes"] = NewDominoesDriver()
	return m
}

// SetOnMatchFinishedIfUnset registers a match-finished callback if none was configured at construction.
func (m *Manager) SetOnMatchFinishedIfUnset(fn func(MatchFinishedEvent)) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.onMatchFinished == nil {
		m.onMatchFinished = fn
	}
}

// RegisterDriver registers a CardGameDriver for gameID (normalized to lowercase).
func (m *Manager) RegisterDriver(gameID string, driver CardGameDriver) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.drivers[strings.ToLower(strings.TrimSpace(gameID))] = driver
}

// NormalizeCode strips dashes/spaces and uppercases a 6-character room code.
func NormalizeCode(raw string) (string, error) {
	var b strings.Builder
	for _, r := range strings.ToUpper(strings.TrimSpace(raw)) {
		if r == '-' || r == ' ' {
			continue
		}
		if !strings.ContainsRune(codeAlphabet, r) {
			return "", ErrInvalidRoomCode
		}
		b.WriteRune(r)
	}
	code := b.String()
	if len(code) != codeLength {
		return "", ErrInvalidRoomCode
	}
	return code, nil
}

// CreateRoom creates a new card room with the caller seated as host at seat 0.
func (m *Manager) CreateRoom(host PlayerIdentity, opts CreateRoomOptions) (RoomSnapshot, error) {
	if strings.TrimSpace(host.UserID) == "" {
		return RoomSnapshot{}, fmt.Errorf("%w: missing userId", ErrInvalidInput)
	}
	gameID := strings.ToLower(strings.TrimSpace(opts.GameID))
	seatCount := opts.SeatCount
	if seatCount < 2 || seatCount > 4 {
		return RoomSnapshot{}, fmt.Errorf("%w: seatCount must be between 2 and 4", ErrInvalidInput)
	}
	switch gameID {
	case "hearts", "euchre", "spades":
		if seatCount != 4 {
			return RoomSnapshot{}, fmt.Errorf("%w: %s requires exactly 4 seats", ErrInvalidInput, gameID)
		}
	case "ginrummy", "connectfour", "checkers", "reversi", "mancala", "backgammon", "chess":
		if seatCount != 2 {
			return RoomSnapshot{}, fmt.Errorf("%w: %s requires exactly 2 seats", ErrInvalidInput, gameID)
		}
	}
	if len(opts.Options) > maxRoomOptionsBytes {
		return RoomSnapshot{}, fmt.Errorf("%w: options payload too large", ErrInvalidInput)
	}
	if len(opts.Options) > 0 && !json.Valid(opts.Options) {
		return RoomSnapshot{}, fmt.Errorf("%w: options must be valid JSON", ErrInvalidInput)
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	if m.closed {
		return RoomSnapshot{}, ErrInvalidState
	}
	nowUTC := m.now().UTC()
	m.evictStaleRoomsLocked(nowUTC)
	driver, ok := m.drivers[gameID]
	if !ok {
		return RoomSnapshot{}, fmt.Errorf("%w: %s", ErrUnknownGame, gameID)
	}
	if len(m.rooms) >= m.maxRooms {
		return RoomSnapshot{}, ErrTooManyRooms
	}
	hosted := 0
	for _, existing := range m.rooms {
		if existing.hostUserID == host.UserID {
			hosted++
		}
	}
	if hosted >= m.maxRoomsPerHost {
		return RoomSnapshot{}, ErrTooManyRooms
	}

	code := m.generateUniqueCodeLocked()
	seats := make([]*seatRecord, seatCount)
	for i := range seatCount {
		if i == 0 {
			seats[i] = &seatRecord{
				slot: SeatSlot{
					Index:       0,
					Kind:        cards.SeatHuman,
					UserID:      host.UserID,
					DisplayName: host.Nickname,
					AvatarID:    host.AvatarID,
					AvatarURL:   host.AvatarURL,
					AccentColor: host.AccentColor,
					IsChild:     host.IsChild,
					Difficulty:  cards.DifficultyMedium,
					Connected:   false,
					Expression:  cards.ExprIdle,
					IsHost:      true,
				},
			}
		} else {
			seats[i] = newDefaultCPUSeat(i)
		}
	}

	var optsCopy json.RawMessage
	var parsedOpts struct {
		CPUSpeed         string           `json:"cpuSpeed"`
		AdultBanter      bool             `json:"adultBanter"`
		TieSpeedToBanter *bool            `json:"tieSpeedToBanter"`
		Theme            trail.BoardTheme `json:"theme"`
		SeatPawns        []string         `json:"seatPawns"`
	}
	if len(opts.Options) > 0 {
		optsCopy = append(json.RawMessage(nil), opts.Options...)
		_ = json.Unmarshal(opts.Options, &parsedOpts)
		if host.IsChild {
			var optsMap map[string]any
			if err := json.Unmarshal(optsCopy, &optsMap); err == nil && optsMap != nil {
				delete(optsMap, "adultBanter")
				if scrubbed, marshalErr := json.Marshal(optsMap); marshalErr == nil {
					optsCopy = scrubbed
				}
			}
		}
	}
	if gameID == "wondertrail" {
		resolvedPawns := trail.ResolveSeatPawns(parsedOpts.Theme, seatCount, parsedOpts.SeatPawns)
		for i := range seats {
			if i < len(resolvedPawns) {
				seats[i].slot.PawnID = resolvedPawns[i]
			}
		}
	}
	adultBanterReq := parsedOpts.AdultBanter
	if host.IsChild {
		adultBanterReq = false
	}
	cpuSpeed := normalizeCPUSpeed(parsedOpts.CPUSpeed)
	tieToBanter := true
	if parsedOpts.TieSpeedToBanter != nil {
		tieToBanter = *parsedOpts.TieSpeedToBanter
	}

	r := &room{
		code:             code,
		gameID:           gameID,
		driver:           driver,
		options:          optsCopy,
		status:           StatusLobby,
		cpuSpeed:         cpuSpeed,
		adultBanterReq:   adultBanterReq,
		tieSpeedToBanter: tieToBanter,
		hostUserID:       host.UserID,
		seats:            seats,
		createdAt:        nowUTC,
		lastUpdated:      nowUTC,
	}
	m.rooms[code] = r
	m.ensureReaperLocked()
	return r.snapshotForSeatLocked(0), nil
}

// CanJoin validates whether userID may connect or reconnect to the room.
func (m *Manager) CanJoin(rawCode, userID string) error {
	code, err := NormalizeCode(rawCode)
	if err != nil {
		return err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	r, ok := m.rooms[code]
	if !ok {
		return ErrRoomNotFound
	}
	if r.findSeatByUserLocked(userID) >= 0 {
		return nil
	}
	if r.status != StatusLobby {
		return ErrMatchInProgress
	}
	if r.findFirstOpenCPUSeatLocked() < 0 {
		return ErrRoomFull
	}
	return nil
}

// GetSummary returns public summary metadata for a card room.
func (m *Manager) GetSummary(rawCode, userID string) (RoomSummary, error) {
	code, err := NormalizeCode(rawCode)
	if err != nil {
		return RoomSummary{}, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	r, ok := m.rooms[code]
	if !ok {
		return RoomSummary{}, ErrRoomNotFound
	}
	humanCount := 0
	for _, s := range r.seats {
		if s.slot.Kind == cards.SeatHuman {
			humanCount++
		}
	}
	seated := r.findSeatByUserLocked(userID) >= 0
	joinable := r.status == StatusLobby && r.findFirstOpenCPUSeatLocked() >= 0
	hostUserID := ""
	if seated {
		hostUserID = r.hostUserID
	}
	return RoomSummary{
		Code:       r.code,
		GameID:     r.gameID,
		Status:     r.status,
		SeatCount:  len(r.seats),
		HumanCount: humanCount,
		HostUserID: hostUserID,
		Joinable:   joinable,
		Seated:     seated,
	}, nil
}

// JoinOrReconnect seats player in the room (or reattaches an existing seat within the grace window)
// and immediately enqueues their redacted state_snapshot.
func (m *Manager) JoinOrReconnect(rawCode string, player PlayerIdentity) (*Subscription, error) {
	code, err := NormalizeCode(rawCode)
	if err != nil {
		return nil, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.closed {
		return nil, ErrInvalidState
	}
	r, ok := m.rooms[code]
	if !ok {
		return nil, ErrRoomNotFound
	}

	seatIdx := r.findSeatByUserLocked(player.UserID)
	if seatIdx < 0 {
		if r.status != StatusLobby {
			return nil, ErrMatchInProgress
		}
		seatIdx = r.findFirstOpenCPUSeatLocked()
		if seatIdx < 0 {
			return nil, ErrRoomFull
		}
		existingPawnID := r.seats[seatIdx].slot.PawnID
		r.seats[seatIdx].slot = SeatSlot{
			Index:       seatIdx,
			Kind:        cards.SeatHuman,
			UserID:      player.UserID,
			DisplayName: player.Nickname,
			AvatarID:    player.AvatarID,
			AvatarURL:   player.AvatarURL,
			AccentColor: player.AccentColor,
			IsChild:     player.IsChild,
			Difficulty:  cards.DifficultyMedium,
			Connected:   true,
			Expression:  cards.ExprIdle,
			IsHost:      player.UserID == r.hostUserID,
			PawnID:      existingPawnID,
		}
	} else {
		sr := r.seats[seatIdx]
		if sr.graceTimer != nil {
			sr.graceTimer.Stop()
			sr.graceTimer = nil
		}
		if sr.sub != nil {
			sr.sub.closeDone()
		}
		sr.slot.Connected = true
		sr.slot.DisconnectedAt = ""
		sr.disconnectedAt = nil
		sr.left = false
		sr.slot.DisplayName = player.Nickname
		sr.slot.AvatarID = player.AvatarID
		sr.slot.AvatarURL = player.AvatarURL
		sr.slot.AccentColor = player.AccentColor
		sr.slot.IsChild = player.IsChild
	}

	if r.banter != nil {
		r.banter.SetAllowAdult(m.effectiveAdultBanterLocked(r))
	}

	r.nextConnID++
	sub := &Subscription{
		RoomCode:  r.code,
		UserID:    player.UserID,
		SeatIndex: seatIdx,
		ConnID:    r.nextConnID,
		SendCh:    make(chan []byte, sendBufSize),
		Done:      make(chan struct{}),
	}
	r.seats[seatIdx].sub = sub
	r.lastUpdated = m.now().UTC()
	r.broadcastSnapshotsLocked()
	return sub, nil
}

// HandleMessage processes a single client WebSocket command.
func (m *Manager) HandleMessage(rawCode, userID string, connID uint64, cmd ClientMessage) error {
	code, err := NormalizeCode(rawCode)
	if err != nil {
		return err
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	r, ok := m.rooms[code]
	if !ok {
		return ErrRoomNotFound
	}
	seatIdx := r.findSeatByUserLocked(userID)
	if seatIdx < 0 {
		return ErrPlayerNotInRoom
	}
	sr := r.seats[seatIdx]
	if sr.sub == nil || sr.sub.ConnID != connID {
		return ErrPlayerNotInRoom
	}

	switch cmd.Type {
	case ClientMsgSwapSeat:
		return m.handleSwapSeatLocked(r, seatIdx, userID, cmd)
	case ClientMsgConfigureCPU:
		return m.handleConfigureCPULocked(r, userID, cmd)
	case ClientMsgSelectPawn:
		return m.handleSelectPawnLocked(r, seatIdx, userID, cmd)
	case ClientMsgStartGame:
		return m.handleStartGameLocked(r, userID)
	case ClientMsgAction:
		return m.handleActionLocked(r, seatIdx, cmd.Action)
	case ClientMsgRematch:
		return m.handleRematchLocked(r, userID)
	case ClientMsgLeave:
		return m.handleLeaveLocked(r, seatIdx)
	case ClientMsgTakeoverCPU:
		if cmd.SeatIndex == nil {
			return fmt.Errorf("%w: missing seatIndex", ErrInvalidInput)
		}
		_, err := m.takeoverSeatWithCPULocked(r, userID, *cmd.SeatIndex)
		return err
	default:
		return fmt.Errorf("%w: unknown message type %q", ErrInvalidInput, cmd.Type)
	}
}

func (m *Manager) handleSwapSeatLocked(r *room, callerSeat int, userID string, cmd ClientMessage) error {
	if r.status != StatusLobby {
		return ErrInvalidState
	}
	if cmd.TargetSeat == nil {
		return fmt.Errorf("%w: missing targetSeat", ErrInvalidInput)
	}
	src := callerSeat
	if cmd.SeatIndex != nil && *cmd.SeatIndex != callerSeat {
		if userID != r.hostUserID {
			return ErrNotHost
		}
		src = *cmd.SeatIndex
	}
	dst := *cmd.TargetSeat
	if src < 0 || src >= len(r.seats) || dst < 0 || dst >= len(r.seats) {
		return ErrInvalidSeat
	}
	if src == dst {
		return nil
	}
	if userID != r.hostUserID && r.seats[dst].slot.Kind != cards.SeatCPU {
		return ErrNotHost
	}

	r.seats[src], r.seats[dst] = r.seats[dst], r.seats[src]
	r.seats[src].slot.Index = src
	r.seats[dst].slot.Index = dst
	if r.seats[src].sub != nil {
		r.seats[src].sub.SeatIndex = src
	}
	if r.seats[dst].sub != nil {
		r.seats[dst].sub.SeatIndex = dst
	}
	r.lastUpdated = m.now().UTC()
	r.broadcastSnapshotsLocked()
	return nil
}

func (m *Manager) handleConfigureCPULocked(r *room, userID string, cmd ClientMessage) error {
	if r.status != StatusLobby {
		return ErrInvalidState
	}
	if userID != r.hostUserID {
		return ErrNotHost
	}
	if cmd.SeatIndex == nil {
		return fmt.Errorf("%w: missing seatIndex", ErrInvalidInput)
	}
	idx := *cmd.SeatIndex
	if idx < 0 || idx >= len(r.seats) {
		return ErrInvalidSeat
	}
	sr := r.seats[idx]
	if sr.slot.Kind != cards.SeatCPU {
		return fmt.Errorf("%w: cannot configure occupied human seat", ErrInvalidState)
	}

	diff := sr.slot.Difficulty
	if cmd.Difficulty != "" {
		parsed, err := cards.ParseDifficulty(cmd.Difficulty)
		if err != nil {
			return fmt.Errorf("%w: %w", ErrInvalidInput, err)
		}
		diff = parsed
	}
	sr.slot.Difficulty = diff

	charRaw := strings.TrimSpace(strings.ToLower(cmd.CharacterID))
	if charRaw == "" || charRaw == "random" {
		sr.slot.RandomCharacter = true
		sr.slot.CharacterID = ""
		sr.slot.DisplayName = "Random CPU"
	} else {
		ch, ok := cards.CharacterByID(cards.CharacterID(charRaw))
		if !ok {
			return fmt.Errorf("%w: unknown characterId %q", ErrInvalidInput, cmd.CharacterID)
		}
		sr.slot.RandomCharacter = false
		sr.slot.CharacterID = string(ch.ID)
		sr.slot.DisplayName = ch.Name
	}

	r.lastUpdated = m.now().UTC()
	r.broadcastSnapshotsLocked()
	return nil
}

func wonderTrailThemeFromOptions(raw json.RawMessage) trail.BoardTheme {
	var parsed struct {
		Theme trail.BoardTheme `json:"theme"`
	}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &parsed)
	}
	return trail.NormalizeTheme(parsed.Theme)
}

func mergeWonderTrailSeatPawns(raw json.RawMessage, seats []*seatRecord) json.RawMessage {
	seatPawns := make([]string, len(seats))
	for i, sr := range seats {
		seatPawns[i] = sr.slot.PawnID
	}
	resolved := trail.ResolveSeatPawns(wonderTrailThemeFromOptions(raw), len(seats), seatPawns)
	for i, sr := range seats {
		if i < len(resolved) {
			sr.slot.PawnID = resolved[i]
		}
	}
	optsMap := make(map[string]any)
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &optsMap)
	}
	optsMap["seatPawns"] = resolved
	merged, err := json.Marshal(optsMap)
	if err != nil {
		return raw
	}
	return merged
}

func (m *Manager) handleSelectPawnLocked(r *room, callerSeat int, userID string, cmd ClientMessage) error {
	if r.status != StatusLobby || r.gameID != "wondertrail" {
		return ErrInvalidState
	}
	targetSeat := callerSeat
	if cmd.SeatIndex != nil && *cmd.SeatIndex != callerSeat {
		if userID != r.hostUserID {
			return ErrNotHost
		}
		targetSeat = *cmd.SeatIndex
	}
	if targetSeat < 0 || targetSeat >= len(r.seats) {
		return ErrInvalidSeat
	}
	theme := wonderTrailThemeFromOptions(r.options)
	pawnID := strings.TrimSpace(cmd.PawnID)
	if !trail.IsValidPawn(theme, pawnID) {
		return fmt.Errorf("%w: invalid pawn for theme", ErrInvalidInput)
	}
	prevPawn := r.seats[targetSeat].slot.PawnID
	if prevPawn == pawnID {
		return nil
	}
	for i, sr := range r.seats {
		if i == targetSeat || sr.slot.PawnID != pawnID {
			continue
		}
		if sr.slot.Kind == cards.SeatCPU || userID == r.hostUserID {
			sr.slot.PawnID = prevPawn
			break
		}
		return fmt.Errorf("%w: pawn already selected by another player", ErrInvalidInput)
	}
	r.seats[targetSeat].slot.PawnID = pawnID
	r.lastUpdated = m.now().UTC()
	r.broadcastSnapshotsLocked()
	return nil
}

func (m *Manager) handleStartGameLocked(r *room, userID string) error {
	if r.status != StatusLobby {
		return ErrInvalidState
	}
	if userID != r.hostUserID {
		return ErrNotHost
	}
	return m.startRoundLocked(r)
}

func (m *Manager) handleRematchLocked(r *room, userID string) error {
	if r.status != StatusFinished {
		return ErrInvalidState
	}
	if userID != r.hostUserID {
		return ErrNotHost
	}
	return m.startRoundLocked(r)
}

func (m *Manager) startRoundLocked(r *room) error {
	seed := m.seedFunc()
	rng := cards.NewRNG(seed)

	usedChars := make(map[cards.CharacterID]bool)
	for _, sr := range r.seats {
		if sr.slot.Kind == cards.SeatCPU && !sr.slot.RandomCharacter && sr.slot.CharacterID != "" {
			usedChars[cards.CharacterID(sr.slot.CharacterID)] = true
		}
	}
	roster := cards.Characters()
	// Shuffle candidate order deterministically for random filler selection.
	for i := len(roster) - 1; i > 0; i-- {
		j := rng.Intn(i + 1)
		roster[i], roster[j] = roster[j], roster[i]
	}
	rosterIdx := 0

	engineSeats := make([]cards.Seat, len(r.seats))
	for i, sr := range r.seats {
		sr.slot.Expression = cards.ExprIdle
		if sr.slot.Kind == cards.SeatCPU && (sr.slot.RandomCharacter || sr.slot.CharacterID == "") {
			var chosen cards.Character
			picked := false
			for rosterIdx < len(roster) {
				cand := roster[rosterIdx]
				rosterIdx++
				if !usedChars[cand.ID] {
					chosen = cand
					picked = true
					break
				}
			}
			if !picked {
				chosen = roster[0]
			}
			usedChars[chosen.ID] = true
			sr.slot.CharacterID = string(chosen.ID)
			sr.slot.DisplayName = chosen.Name
		}
		engineSeats[i] = cards.Seat{
			Index:       i,
			Kind:        sr.slot.Kind,
			UserID:      sr.slot.UserID,
			CharacterID: cards.CharacterID(sr.slot.CharacterID),
			DisplayName: sr.slot.DisplayName,
			Difficulty:  sr.slot.Difficulty,
			Connected:   sr.slot.Kind == cards.SeatCPU || sr.slot.Connected,
			Expression:  cards.ExprIdle,
		}
	}

	initOpts := r.options
	if r.gameID == "wondertrail" {
		initOpts = mergeWonderTrailSeatPawns(r.options, r.seats)
	}
	state, err := r.driver.Init(seed, engineSeats, initOpts)
	if err != nil {
		return err
	}

	r.stopBotTimerLocked()
	r.matchSeq++
	r.gameState = state
	r.summary = nil
	r.status = StatusPlaying
	r.banter = cards.NewBanterEngine(seed^0x9e3779b97f4a7c15, cards.DefaultBanterCooldown)
	r.banter.SetAllowAdult(m.effectiveAdultBanterLocked(r))
	r.lastBanterDurMs = 0
	r.turnBeat = 0
	r.lastUpdated = m.now().UTC()

	r.broadcastSnapshotsLocked()
	m.emitBanterForActiveCPULocked(r, cards.EventGameStart)
	m.maybeScheduleBotTurnLocked(r)
	return nil
}

func normalizeCPUSpeed(raw string) CPUSpeed {
	switch CPUSpeed(strings.ToLower(strings.TrimSpace(raw))) {
	case CPUSpeedSlow:
		return CPUSpeedSlow
	case CPUSpeedFast:
		return CPUSpeedFast
	default:
		return CPUSpeedNormal
	}
}

func (m *Manager) roomHasChildLocked(r *room) bool {
	for _, sr := range r.seats {
		if sr.slot.Kind == cards.SeatHuman && sr.slot.IsChild {
			return true
		}
	}
	return false
}

func (m *Manager) effectiveAdultBanterLocked(r *room) bool {
	// Hard child-safety invariant (D74): if ANY human seat is a child, force false.
	if m.roomHasChildLocked(r) {
		return false
	}
	return r.adultBanterReq
}

func (m *Manager) computeBotTurnDelayLocked(r *room) time.Duration {
	if m.botTurnDelay < 50*time.Millisecond {
		return m.botTurnDelay
	}
	var base time.Duration
	switch r.cpuSpeed {
	case CPUSpeedSlow:
		base = 1400 * time.Millisecond
	case CPUSpeedFast:
		base = 400 * time.Millisecond
	default:
		base = 850 * time.Millisecond
	}
	if r.tieSpeedToBanter && r.lastBanterDurMs > 0 {
		return base + time.Duration(r.lastBanterDurMs)*time.Millisecond
	}
	return base
}

func (m *Manager) handleActionLocked(r *room, seatIdx int, action json.RawMessage) error {
	if r.status != StatusPlaying || r.gameState == nil {
		return ErrInvalidState
	}
	if multi, ok := r.gameState.(MultiSeatGameState); ok {
		if !multi.CanSeatAct(seatIdx) {
			return fmt.Errorf("%w: not your turn", ErrInvalidAction)
		}
	} else if r.gameState.ActiveSeat() != seatIdx {
		return fmt.Errorf("%w: not your turn", ErrInvalidAction)
	}
	return m.applyDriverActionLocked(r, seatIdx, action)
}

func (m *Manager) applyDriverActionLocked(r *room, seatIdx int, action json.RawMessage) error {
	next, events, err := r.driver.ApplyAction(r.gameState, seatIdx, action)
	if err != nil {
		return err
	}
	r.gameState = next
	r.lastBanterDurMs = 0
	r.turnBeat++
	r.lastUpdated = m.now().UTC()

	finished := r.driver.IsFinished(next)
	if finished {
		r.stopBotTimerLocked()
		r.status = StatusFinished
		summary, sumErr := r.driver.Summary(next)
		if sumErr == nil {
			r.summary = summary
		}
		if m.onMatchFinished != nil {
			seatsCopy := make([]SeatSlot, len(r.seats))
			for i, sr := range r.seats {
				seatsCopy[i] = sr.slot
			}
			ev := MatchFinishedEvent{
				MatchID: fmt.Sprintf("room:%s:%d", r.code, r.matchSeq),
				GameID:  r.gameID,
				Seats:   seatsCopy,
				Summary: append(json.RawMessage(nil), r.summary...),
			}
			cb := m.onMatchFinished
			go func() {
				defer func() {
					if rec := recover(); rec != nil {
						m.logger.Error("cardroom onMatchFinished panic", slog.String("room_code", r.code))
					}
				}()
				cb(ev)
			}()
		}
	}

	m.emitBanterEventsLocked(r, seatIdx, events)
	r.broadcastSnapshotsLocked()

	if !finished {
		m.maybeScheduleBotTurnLocked(r)
	}
	return nil
}

func (m *Manager) emitBanterForActiveCPULocked(r *room, event cards.BanterEvent) {
	if r.banter == nil {
		return
	}
	r.banter.SetAllowAdult(m.effectiveAdultBanterLocked(r))
	for i, sr := range r.seats {
		if sr.slot.Kind != cards.SeatCPU || sr.slot.CharacterID == "" {
			continue
		}
		if beat, ok := r.banter.Trigger(r.turnBeat, i, cards.CharacterID(sr.slot.CharacterID), event); ok {
			sr.slot.Expression = beat.Expression
			r.banterSeq++
			r.lastBanterDurMs = beat.DurationMs
			r.broadcastBanterLocked(&BanterPayload{
				ID:          fmt.Sprintf("%s-b%d", r.code, r.banterSeq),
				SeatIndex:   beat.SeatIndex,
				CharacterID: beat.CharacterID,
				Expression:  beat.Expression,
				LineID:      beat.LineID,
				Tier:        beat.Tier,
				Line:        beat.Line,
				DurationMs:  beat.DurationMs,
			})
			return
		}
	}
}

func (m *Manager) emitBanterEventsLocked(r *room, actorSeat int, events []cards.BanterEvent) {
	if r.banter == nil || len(events) == 0 {
		return
	}
	r.banter.SetAllowAdult(m.effectiveAdultBanterLocked(r))
	ev := events[len(events)-1]
	sr := r.seats[actorSeat]
	if sr.slot.Kind == cards.SeatCPU && sr.slot.CharacterID != "" {
		if beat, ok := r.banter.Trigger(r.turnBeat, actorSeat, cards.CharacterID(sr.slot.CharacterID), ev); ok {
			sr.slot.Expression = beat.Expression
			r.banterSeq++
			r.lastBanterDurMs = beat.DurationMs
			r.broadcastBanterLocked(&BanterPayload{
				ID:          fmt.Sprintf("%s-b%d", r.code, r.banterSeq),
				SeatIndex:   beat.SeatIndex,
				CharacterID: beat.CharacterID,
				Expression:  beat.Expression,
				LineID:      beat.LineID,
				Tier:        beat.Tier,
				Line:        beat.Line,
				DurationMs:  beat.DurationMs,
			})
			return
		}
	}
	// If a human acted, let one CPU react if allowed by cooldown.
	m.emitBanterForActiveCPULocked(r, ev)
}

func (m *Manager) nextBotSeatLocked(r *room) int {
	if r.gameState == nil {
		return -1
	}
	if botState, ok := r.gameState.(BotSeatGameState); ok {
		for i, sr := range r.seats {
			if sr.slot.Kind == cards.SeatCPU && botState.CanBotAct(i) {
				return i
			}
		}
		return -1
	}
	if multi, ok := r.gameState.(MultiSeatGameState); ok {
		for i, sr := range r.seats {
			if sr.slot.Kind == cards.SeatCPU && multi.CanSeatAct(i) {
				return i
			}
		}
		return -1
	}
	active := r.gameState.ActiveSeat()
	if active >= 0 && active < len(r.seats) && r.seats[active].slot.Kind == cards.SeatCPU {
		return active
	}
	return -1
}

func (m *Manager) maybeScheduleBotTurnLocked(r *room) {
	if m.closed || r.status != StatusPlaying || r.gameState == nil {
		return
	}
	if m.nextBotSeatLocked(r) < 0 {
		return
	}
	if r.botTimer != nil {
		return
	}
	r.stopBotTimerLocked()
	gen := r.botGen
	code := r.code
	delay := m.computeBotTurnDelayLocked(r)
	r.botTimer = time.AfterFunc(delay, func() {
		m.runBotTurn(code, gen)
	})
}

func (m *Manager) runBotTurn(code string, gen uint64) {
	defer func() {
		if rec := recover(); rec != nil {
			m.logger.Error("cardroom bot turn panic", slog.String("room_code", code))
		}
	}()
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return
	}
	r, ok := m.rooms[code]
	if !ok || r.botGen != gen || r.status != StatusPlaying || r.gameState == nil {
		return
	}
	r.botTimer = nil
	botSeat := m.nextBotSeatLocked(r)
	if botSeat < 0 {
		return
	}
	sr := r.seats[botSeat]
	if sr.slot.CharacterID == "" {
		chosen := pickUnusedCPUCharacterLocked(r)
		sr.slot.CharacterID = string(chosen.ID)
		if sr.slot.DisplayName == "" || sr.slot.DisplayName == "Random CPU" {
			sr.slot.DisplayName = chosen.Name
		}
		sr.slot.RandomCharacter = false
		r.syncSeatToEngineLocked(botSeat)
	}
	cfg, err := cards.NewBotConfig(cards.CharacterID(sr.slot.CharacterID), sr.slot.Difficulty)
	if err != nil {
		m.logger.Warn("cardroom bot config failed", slog.String("error", err.Error()))
		return
	}
	action, err := r.driver.ComputeBotAction(r.gameState, botSeat, cfg)
	if err != nil {
		m.logger.Warn("cardroom bot action failed", slog.String("error", err.Error()))
		return
	}
	if err := m.applyDriverActionLocked(r, botSeat, action); err != nil {
		m.logger.Warn("cardroom apply bot action failed", slog.String("error", err.Error()))
	}
}

func (m *Manager) handleLeaveLocked(r *room, seatIdx int) error {
	sr := r.seats[seatIdx]
	if sr.graceTimer != nil {
		sr.graceTimer.Stop()
		sr.graceTimer = nil
	}
	if sr.sub != nil {
		sr.sub.closeDone()
		sr.sub = nil
	}
	wasHost := sr.slot.UserID == r.hostUserID
	prevName := sr.slot.DisplayName
	prevPawnID := sr.slot.PawnID
	var takeoverNotice string
	if r.status == StatusPlaying {
		chosen := pickUnusedCPUCharacterLocked(r)
		r.seats[seatIdx] = &seatRecord{
			slot: SeatSlot{
				Index:       seatIdx,
				Kind:        cards.SeatCPU,
				CharacterID: string(chosen.ID),
				DisplayName: chosen.Name,
				Difficulty:  cards.DifficultyMedium,
				Connected:   true,
				Expression:  cards.ExprIdle,
				PawnID:      prevPawnID,
			},
		}
		r.syncSeatToEngineLocked(seatIdx)
		takeoverNotice = fmt.Sprintf("%s took over for %s.", chosen.Name, prevName)
	} else {
		replacement := newDefaultCPUSeat(seatIdx)
		replacement.slot.PawnID = prevPawnID
		r.seats[seatIdx] = replacement
	}

	anyHuman := false
	for _, s := range r.seats {
		if s.slot.Kind == cards.SeatHuman {
			anyHuman = true
			if wasHost {
				r.hostUserID = s.slot.UserID
				s.slot.IsHost = true
				wasHost = false
			}
		}
	}
	if !anyHuman {
		r.stopAllTimersLocked()
		delete(m.rooms, r.code)
		return nil
	}
	r.lastUpdated = m.now().UTC()
	if takeoverNotice != "" {
		r.broadcastNoticeLocked(takeoverNotice)
	}
	r.broadcastSnapshotsLocked()
	if r.status == StatusPlaying {
		m.maybeScheduleBotTurnLocked(r)
	}
	return nil
}

// ListOpenRooms returns joinable lobby rooms sorted newest first (D76).
func (m *Manager) ListOpenRooms() []OpenRoomSummary {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.evictStaleRoomsLocked(m.now().UTC())
	out := make([]OpenRoomSummary, 0)
	for _, r := range m.rooms {
		if r.status != StatusLobby {
			continue
		}
		if r.findFirstOpenCPUSeatLocked() < 0 {
			continue
		}
		humans := 0
		hostName := "Family Host"
		for _, sr := range r.seats {
			if sr.slot.Kind == cards.SeatHuman {
				humans++
				if sr.slot.UserID == r.hostUserID && strings.TrimSpace(sr.slot.DisplayName) != "" {
					hostName = sr.slot.DisplayName
				}
			}
		}
		var optsCopy json.RawMessage
		if len(r.options) > 0 {
			optsCopy = append(json.RawMessage(nil), r.options...)
		}
		out = append(out, OpenRoomSummary{
			RoomCode:     r.code,
			GameID:       r.gameID,
			HostName:     hostName,
			SeatedHumans: humans,
			MaxSeats:     len(r.seats),
			CreatedAt:    r.createdAt.UTC().Format(time.RFC3339),
			Options:      optsCopy,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].CreatedAt != out[j].CreatedAt {
			return out[i].CreatedAt > out[j].CreatedAt
		}
		return out[i].RoomCode < out[j].RoomCode
	})
	return out
}

// TakeoverSeatWithCPU converts a disconnected (past grace) human seat into a CPU bot (D76).
func (m *Manager) TakeoverSeatWithCPU(rawCode, requesterUserID string, seatIndex int) (RoomSnapshot, error) {
	code, err := NormalizeCode(rawCode)
	if err != nil {
		return RoomSnapshot{}, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	r, ok := m.rooms[code]
	if !ok {
		return RoomSnapshot{}, ErrRoomNotFound
	}
	return m.takeoverSeatWithCPULocked(r, requesterUserID, seatIndex)
}

func (m *Manager) takeoverSeatWithCPULocked(r *room, requesterUserID string, seatIndex int) (RoomSnapshot, error) {
	if r.status != StatusPlaying || r.gameState == nil {
		return RoomSnapshot{}, ErrInvalidState
	}
	if requesterUserID != r.hostUserID {
		return RoomSnapshot{}, ErrNotHost
	}
	if seatIndex < 0 || seatIndex >= len(r.seats) {
		return RoomSnapshot{}, ErrInvalidSeat
	}
	sr := r.seats[seatIndex]
	if sr.slot.Kind != cards.SeatHuman {
		return RoomSnapshot{}, ErrInvalidState
	}
	if sr.slot.UserID == requesterUserID {
		return RoomSnapshot{}, ErrInvalidState
	}
	if sr.slot.Connected || sr.sub != nil {
		return RoomSnapshot{}, ErrSeatConnected
	}
	if !sr.left {
		if sr.disconnectedAt == nil || m.now().Sub(*sr.disconnectedAt) < m.takeoverGrace {
			return RoomSnapshot{}, ErrGraceNotElapsed
		}
	}

	if sr.graceTimer != nil {
		sr.graceTimer.Stop()
		sr.graceTimer = nil
	}

	chosen := pickUnusedCPUCharacterLocked(r)
	prevName := sr.slot.DisplayName
	prevPawnID := sr.slot.PawnID
	sr.slot = SeatSlot{
		Index:       seatIndex,
		Kind:        cards.SeatCPU,
		CharacterID: string(chosen.ID),
		DisplayName: chosen.Name,
		Difficulty:  cards.DifficultyMedium,
		Connected:   true,
		Expression:  cards.ExprIdle,
		PawnID:      prevPawnID,
	}
	sr.disconnectedAt = nil
	sr.left = false
	r.syncSeatToEngineLocked(seatIndex)
	r.lastUpdated = m.now().UTC()
	r.broadcastNoticeLocked(fmt.Sprintf("%s took over for %s.", chosen.Name, prevName))
	r.broadcastSnapshotsLocked()
	m.maybeScheduleBotTurnLocked(r)

	viewer := r.findSeatByUserLocked(requesterUserID)
	return r.snapshotForSeatLocked(viewer), nil
}

// Disconnect marks a human seat disconnected and starts the 60s reconnect grace timer (D52).
func (m *Manager) Disconnect(rawCode, userID string, connID uint64) {
	code, err := NormalizeCode(rawCode)
	if err != nil {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	r, ok := m.rooms[code]
	if !ok {
		return
	}
	seatIdx := r.findSeatByUserLocked(userID)
	if seatIdx < 0 {
		return
	}
	sr := r.seats[seatIdx]
	if sr.sub == nil || sr.sub.ConnID != connID {
		return
	}
	sr.sub.closeDone()
	sr.sub = nil
	nowUTC := m.now().UTC()
	sr.slot.Connected = false
	sr.slot.DisconnectedAt = nowUTC.Format(time.RFC3339)
	sr.disconnectedAt = &nowUTC
	if sr.graceTimer != nil {
		sr.graceTimer.Stop()
	}
	graceCode := r.code
	sr.graceTimer = time.AfterFunc(m.reconnectGrace, func() {
		m.expireGrace(graceCode, userID)
	})
	r.lastUpdated = m.now().UTC()
	r.broadcastSnapshotsLocked()
}

func (m *Manager) expireGrace(code, userID string) {
	defer func() {
		if rec := recover(); rec != nil {
			m.logger.Error("cardroom expire grace panic", slog.String("room_code", code))
		}
	}()
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return
	}
	r, ok := m.rooms[code]
	if !ok {
		return
	}
	seatIdx := r.findSeatByUserLocked(userID)
	if seatIdx < 0 {
		return
	}
	sr := r.seats[seatIdx]
	if sr.slot.Connected || sr.sub != nil {
		return
	}
	sr.graceTimer = nil
	_ = m.handleLeaveLocked(r, seatIdx)
}

// Close stops all timers, the background reaper, and closes every active WebSocket subscription cleanly.
func (m *Manager) Close() {
	m.stopOnce.Do(func() {
		close(m.stopCh)
	})
	m.mu.Lock()
	m.closed = true
	for _, r := range m.rooms {
		r.stopAllTimersLocked()
		for _, sr := range r.seats {
			if sr.sub != nil {
				sr.sub.closeDone()
				sr.sub = nil
			}
		}
	}
	clear(m.rooms)
	m.mu.Unlock()
	m.wg.Wait()
}

func (m *Manager) ensureReaperLocked() {
	if m.closed || m.reaperRunning {
		return
	}
	m.reaperRunning = true
	m.wg.Add(1)
	go m.runReaper()
}

func (m *Manager) runReaper() {
	defer m.wg.Done()
	defer func() {
		if rec := recover(); rec != nil {
			m.logger.Error("cardroom reaper panic")
		}
	}()
	ticker := time.NewTicker(m.sweepInterval)
	defer ticker.Stop()
	for {
		select {
		case <-m.stopCh:
			return
		case <-ticker.C:
			m.mu.Lock()
			if m.closed {
				m.mu.Unlock()
				return
			}
			m.evictStaleRoomsLocked(m.now().UTC())
			m.mu.Unlock()
		}
	}
}

func (m *Manager) evictStaleRoomsLocked(now time.Time) {
	for code, r := range m.rooms {
		hasConnected := false
		for _, sr := range r.seats {
			if sr.sub != nil {
				hasConnected = true
				break
			}
		}
		age := now.Sub(r.lastUpdated)
		if (!hasConnected && age >= m.emptyRoomTTL) || age >= m.idleRoomTTL {
			r.stopAllTimersLocked()
			for _, sr := range r.seats {
				if sr.sub != nil {
					sr.sub.closeDone()
					sr.sub = nil
				}
			}
			delete(m.rooms, code)
		}
	}
}

func (r *room) findSeatByUserLocked(userID string) int {
	for i, s := range r.seats {
		if s.slot.Kind == cards.SeatHuman && s.slot.UserID == userID {
			return i
		}
	}
	return -1
}

func (r *room) findFirstOpenCPUSeatLocked() int {
	for i, s := range r.seats {
		if s.slot.Kind == cards.SeatCPU {
			return i
		}
	}
	return -1
}

func (r *room) stopBotTimerLocked() {
	r.botGen++
	if r.botTimer != nil {
		r.botTimer.Stop()
		r.botTimer = nil
	}
}

func (r *room) stopAllTimersLocked() {
	r.stopBotTimerLocked()
	for _, sr := range r.seats {
		if sr.graceTimer != nil {
			sr.graceTimer.Stop()
			sr.graceTimer = nil
		}
	}
}

func (r *room) snapshotForSeatLocked(viewerSeat int) RoomSnapshot {
	slots := make([]SeatSlot, len(r.seats))
	for i, sr := range r.seats {
		slot := sr.slot
		slot.Index = i
		slot.IsHost = slot.Kind == cards.SeatHuman && slot.UserID == r.hostUserID
		slots[i] = slot
	}
	activeSeat := -1
	var driverState json.RawMessage
	if r.gameState != nil {
		activeSeat = r.gameState.ActiveSeat()
		if raw, err := r.driver.SnapshotForSeat(r.gameState, viewerSeat); err == nil {
			driverState = raw
		}
	}
	var summaryCopy json.RawMessage
	if len(r.summary) > 0 {
		summaryCopy = append(json.RawMessage(nil), r.summary...)
	}
	return RoomSnapshot{
		Code:        r.code,
		GameID:      r.gameID,
		Status:      r.status,
		SeatCount:   len(r.seats),
		HostUserID:  r.hostUserID,
		ViewerSeat:  viewerSeat,
		ActiveSeat:  activeSeat,
		Seats:       slots,
		DriverState: driverState,
		Summary:     summaryCopy,
	}
}

func (r *room) broadcastSnapshotsLocked() {
	for i, sr := range r.seats {
		if sr.sub == nil {
			continue
		}
		snap := r.snapshotForSeatLocked(i)
		payload, err := json.Marshal(ServerMessage{
			Type: ServerMsgStateSnapshot,
			Room: &snap,
		})
		if err != nil {
			continue
		}
		select {
		case sr.sub.SendCh <- payload:
		default:
			// Drop the oldest buffered message so clients always receive the latest snapshot.
			select {
			case <-sr.sub.SendCh:
			default:
			}
			select {
			case sr.sub.SendCh <- payload:
			default:
			}
		}
	}
}

func (r *room) broadcastNoticeLocked(notice string) {
	payload, err := json.Marshal(ServerMessage{
		Type:   ServerMsgSystemNotice,
		Notice: notice,
	})
	if err != nil {
		return
	}
	for _, sr := range r.seats {
		if sr.sub == nil {
			continue
		}
		select {
		case sr.sub.SendCh <- payload:
		default:
			// Drop the oldest buffered message so clients always receive the latest snapshot.
			select {
			case <-sr.sub.SendCh:
			default:
			}
			select {
			case sr.sub.SendCh <- payload:
			default:
			}
		}
	}
}

func (r *room) broadcastBanterLocked(b *BanterPayload) {
	payload, err := json.Marshal(ServerMessage{
		Type:   ServerMsgBanter,
		Banter: b,
	})
	if err != nil {
		return
	}
	for _, sr := range r.seats {
		if sr.sub == nil {
			continue
		}
		select {
		case sr.sub.SendCh <- payload:
		default:
			// Drop the oldest buffered message so clients always receive the latest snapshot.
			select {
			case <-sr.sub.SendCh:
			default:
			}
			select {
			case sr.sub.SendCh <- payload:
			default:
			}
		}
	}
}

func (m *Manager) generateUniqueCodeLocked() string {
	for {
		var buf [codeLength]byte
		_, _ = rand.Read(buf[:])
		var b strings.Builder
		for _, v := range buf {
			b.WriteByte(codeAlphabet[int(v)%len(codeAlphabet)])
		}
		code := b.String()
		if _, exists := m.rooms[code]; !exists {
			return code
		}
	}
}

func pickUnusedCPUCharacterLocked(r *room) cards.Character {
	used := make(map[cards.CharacterID]bool)
	for _, other := range r.seats {
		if other.slot.Kind == cards.SeatCPU && other.slot.CharacterID != "" {
			used[cards.CharacterID(other.slot.CharacterID)] = true
		}
	}
	roster := cards.Characters()
	for _, ch := range roster {
		if !used[ch.ID] {
			return ch
		}
	}
	return roster[0]
}

func (r *room) syncSeatToEngineLocked(seatIdx int) {
	if r.gameState == nil || seatIdx < 0 || seatIdx >= len(r.seats) {
		return
	}
	syncable, ok := r.gameState.(SeatSyncGameState)
	if !ok {
		return
	}
	slot := r.seats[seatIdx].slot
	syncable.SyncSeat(seatIdx, cards.Seat{
		Index:       seatIdx,
		Kind:        slot.Kind,
		UserID:      slot.UserID,
		CharacterID: cards.CharacterID(slot.CharacterID),
		DisplayName: slot.DisplayName,
		Difficulty:  slot.Difficulty,
		Connected:   slot.Kind == cards.SeatCPU || slot.Connected,
		Expression:  slot.Expression,
	})
}

func newDefaultCPUSeat(index int) *seatRecord {
	return &seatRecord{
		slot: SeatSlot{
			Index:           index,
			Kind:            cards.SeatCPU,
			DisplayName:     "Random CPU",
			Difficulty:      cards.DifficultyMedium,
			Connected:       true,
			Expression:      cards.ExprIdle,
			RandomCharacter: true,
		},
	}
}

func cryptoSeed() uint64 {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return uint64(time.Now().UnixNano())
	}
	return binary.LittleEndian.Uint64(b[:])
}
