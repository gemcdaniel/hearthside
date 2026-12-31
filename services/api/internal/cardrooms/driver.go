// Package cardrooms manages authoritative mixed Human + CPU multiplayer card-table
// rooms with per-seat hidden-hand WebSocket snapshots, server-paced CPU turns,
// reactive banter broadcasts, and a 60-second reconnect grace window (D50–D52, D64–D65).
package cardrooms

import (
	"encoding/json"
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// Sentinel errors returned by Manager and mapped cleanly to HTTP/WS error codes.
var (
	ErrInvalidRoomCode = errors.New("invalid room code")
	ErrRoomNotFound    = errors.New("card room not found")
	ErrUnknownGame     = errors.New("unknown card game")
	ErrRoomFull        = errors.New("card room is full")
	ErrMatchInProgress = errors.New("card game already in progress")
	ErrNotHost         = errors.New("only the host can perform this action")
	ErrInvalidSeat     = errors.New("invalid seat index")
	ErrInvalidState    = errors.New("action not allowed in current room state")
	ErrInvalidAction   = errors.New("invalid card action")
	ErrPlayerNotInRoom = errors.New("player is not seated in this room")
	ErrTooManyRooms    = errors.New("too many active card rooms")
	ErrInvalidInput    = errors.New("invalid card room input")
	ErrSeatConnected   = errors.New("seat is still connected")
	ErrGraceNotElapsed = errors.New("reconnect grace window has not elapsed")
)

// RoomStatus represents the lifecycle phase of a card room.
type RoomStatus string

// Card room lifecycle statuses.
const (
	StatusLobby    RoomStatus = "lobby"
	StatusPlaying  RoomStatus = "playing"
	StatusFinished RoomStatus = "finished"
)

// GameState is the opaque authoritative state managed by a CardGameDriver.
type GameState interface {
	ActiveSeat() int
}

// MultiSeatGameState is an optional extension for phases where multiple seats may act
// simultaneously (for example, Hearts pass-3 selection).
type MultiSeatGameState interface {
	GameState
	CanSeatAct(seatIndex int) bool
}

// BotSeatGameState is an optional extension distinguishing which seat a CPU bot
// should actively take a turn for when MultiSeatGameState permits off-turn human
// interrupts (e.g., Chess resign/draw responses or Backgammon next_game).
type BotSeatGameState interface {
	GameState
	CanBotAct(seatIndex int) bool
}

// SeatSyncGameState is an optional extension allowing Manager to sync seat
// metadata (such as CPU takeover or human leave) into authoritative engine state.
type SeatSyncGameState interface {
	SyncSeat(seatIndex int, seat cards.Seat)
}

// CardGameDriver defines the game-agnostic plugin contract implemented by each
// Hearthside card game (Crazy Eights, Go Fish, Hearts, Euchre, Spades, Gin Rummy).
type CardGameDriver interface {
	Init(seed uint64, seats []cards.Seat, options json.RawMessage) (GameState, error)
	ApplyAction(state GameState, seatIndex int, action json.RawMessage) (GameState, []cards.BanterEvent, error)
	ComputeBotAction(state GameState, seatIndex int, cfg cards.BotConfig) (json.RawMessage, error)
	// SnapshotForSeat returns ONLY seatIndex's private hand plus public table state
	// and opponent card counts—never another seat's hidden cards.
	SnapshotForSeat(state GameState, seatIndex int) (json.RawMessage, error)
	IsFinished(state GameState) bool
	Summary(state GameState) (json.RawMessage, error)
}

// PlayerIdentity holds the public identity of an authenticated user seated at a table.
type PlayerIdentity struct {
	UserID      string `json:"userId"`
	Nickname    string `json:"nickname"`
	AvatarID    string `json:"avatarId,omitempty"`
	AvatarURL   string `json:"avatarUrl,omitempty"`
	AccentColor string `json:"accentColor,omitempty"`
	IsChild     bool   `json:"isChild,omitempty"`
}

// SeatSlot represents the public metadata of one seat in a card room lobby or game.
type SeatSlot struct {
	Index           int              `json:"index"`
	Kind            cards.SeatKind   `json:"kind"`
	UserID          string           `json:"userId,omitempty"`
	DisplayName     string           `json:"displayName"`
	AvatarID        string           `json:"avatarId,omitempty"`
	AvatarURL       string           `json:"avatarUrl,omitempty"`
	AccentColor     string           `json:"accentColor,omitempty"`
	IsChild         bool             `json:"isChild,omitempty"`
	CharacterID     string           `json:"characterId,omitempty"`
	Difficulty      cards.Difficulty `json:"difficulty"`
	Connected       bool             `json:"connected"`
	DisconnectedAt  string           `json:"disconnectedAt,omitempty"`
	Expression      cards.Expression `json:"expression"`
	IsHost          bool             `json:"isHost,omitempty"`
	RandomCharacter bool             `json:"randomCharacter,omitempty"`
	PawnID          string           `json:"pawnId,omitempty"`
}

// CreateRoomOptions configures a new multiplayer card room.
type CreateRoomOptions struct {
	GameID    string          `json:"gameId"`
	SeatCount int             `json:"seatCount"`
	Options   json.RawMessage `json:"options,omitempty"`
}

// OpenRoomSummary is returned by GET /api/v1/card-rooms/open for joinable family lobby rooms.
type OpenRoomSummary struct {
	RoomCode     string          `json:"roomCode"`
	GameID       string          `json:"gameId"`
	HostName     string          `json:"hostName"`
	SeatedHumans int             `json:"seatedHumans"`
	MaxSeats     int             `json:"maxSeats"`
	CreatedAt    string          `json:"createdAt"`
	Options      json.RawMessage `json:"options,omitempty"`
}

// MatchFinishedEvent is delivered to ManagerOptions.OnMatchFinished once a match finishes.
type MatchFinishedEvent struct {
	MatchID string
	GameID  string
	Seats   []SeatSlot
	Summary json.RawMessage
}

// RoomSummary is returned by GET /api/v1/card-rooms/{code}.
type RoomSummary struct {
	Code       string     `json:"code"`
	GameID     string     `json:"gameId"`
	Status     RoomStatus `json:"status"`
	SeatCount  int        `json:"seatCount"`
	HumanCount int        `json:"humanCount"`
	HostUserID string     `json:"hostUserId,omitempty"`
	Joinable   bool       `json:"joinable"`
	Seated     bool       `json:"seated"`
}

// RoomSnapshot is the per-viewer card room state delivered over WebSocket.
// DriverState is generated specifically for ViewerSeat by CardGameDriver.SnapshotForSeat.
type RoomSnapshot struct {
	Code        string          `json:"code"`
	GameID      string          `json:"gameId"`
	Status      RoomStatus      `json:"status"`
	SeatCount   int             `json:"seatCount"`
	HostUserID  string          `json:"hostUserId"`
	ViewerSeat  int             `json:"viewerSeat"`
	ActiveSeat  int             `json:"activeSeat"`
	Seats       []SeatSlot      `json:"seats"`
	DriverState json.RawMessage `json:"driverState,omitempty"`
	Summary     json.RawMessage `json:"summary,omitempty"`
}

// CPUSpeed controls base server-side pacing between CPU turns (D74).
type CPUSpeed string

// Supported CPU speed settings.
const (
	CPUSpeedSlow   CPUSpeed = "slow"
	CPUSpeedNormal CPUSpeed = "normal"
	CPUSpeedFast   CPUSpeed = "fast"
)

// BanterPayload describes a reactive CPU expression and spoken quip.
type BanterPayload struct {
	ID          string            `json:"id"`
	SeatIndex   int               `json:"seatIndex"`
	CharacterID cards.CharacterID `json:"characterId"`
	Expression  cards.Expression  `json:"expression"`
	LineID      string            `json:"lineId,omitempty"`
	Tier        cards.BanterTier  `json:"tier,omitempty"`
	Line        string            `json:"line"`
	DurationMs  int               `json:"durationMs,omitempty"`
}

// Client message types over WS /api/v1/card-rooms/{code}/ws.
const (
	ClientMsgSwapSeat     = "swap_seat"
	ClientMsgConfigureCPU = "configure_cpu"
	ClientMsgSelectPawn   = "select_pawn"
	ClientMsgStartGame    = "start_game"
	ClientMsgAction       = "action"
	ClientMsgRematch      = "rematch"
	ClientMsgLeave        = "leave"
	ClientMsgTakeoverCPU  = "takeover_cpu"
)

// ClientMessage is a JSON command sent from a WebSocket client.
type ClientMessage struct {
	Type        string          `json:"type"`
	SeatIndex   *int            `json:"seatIndex,omitempty"`
	TargetSeat  *int            `json:"targetSeat,omitempty"`
	CharacterID string          `json:"characterId,omitempty"`
	Difficulty  string          `json:"difficulty,omitempty"`
	PawnID      string          `json:"pawnId,omitempty"`
	Action      json.RawMessage `json:"action,omitempty"`
}

// Server message types over WS /api/v1/card-rooms/{code}/ws.
const (
	ServerMsgStateSnapshot = "state_snapshot"
	ServerMsgBanter        = "banter"
	ServerMsgSystemNotice  = "system_notice"
	ServerMsgError         = "error"
)

// ErrorPayload carries a structured error code and message over WebSocket.
type ErrorPayload struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

// ServerMessage is a JSON event pushed to one WebSocket subscriber.
type ServerMessage struct {
	Type   string         `json:"type"`
	Room   *RoomSnapshot  `json:"room,omitempty"`
	Banter *BanterPayload `json:"banter,omitempty"`
	Notice string         `json:"notice,omitempty"`
	Error  *ErrorPayload  `json:"error,omitempty"`
}
