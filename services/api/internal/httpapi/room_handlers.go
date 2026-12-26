package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/coder/websocket"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/rooms"
)

const (
	wsReadLimitBytes = 16 * 1024
	wsPingInterval   = 25 * time.Second
	wsWriteTimeout   = 10 * time.Second
)

type createRoomRequest struct {
	GameID          string `json:"gameId,omitempty"`
	Difficulty      string `json:"difficulty,omitempty"`
	HintsAllowed    bool   `json:"hintsAllowed,omitempty"`
	WordtilesMode   string `json:"wordtilesMode,omitempty"`
	HardMode        bool   `json:"hardMode,omitempty"`
	WordsearchTheme string `json:"wordsearchTheme,omitempty"`
}

type roomEnvelopeResponse struct {
	Room rooms.RoomSnapshot `json:"room"`
}

type roomSummaryResponse struct {
	Room rooms.RoomSummary `json:"room"`
}

type roomListResponse struct {
	Rooms []rooms.RoomSummary `json:"rooms"`
}

func listRoomsHandler(roomMgr *rooms.Manager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if roomMgr == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "room service unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}

		visible := roomMgr.ListVisibleRooms(sc.User.ID)
		WriteJSON(w, http.StatusOK, roomListResponse{Rooms: visible})
	}
}

func createRoomHandler(roomMgr *rooms.Manager, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if roomMgr == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "room service unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}

		var req createRoomRequest
		if !decodeJSON(w, r, &req) {
			return
		}

		snap, err := roomMgr.CreateRoomWithOptions(playerIdentityFromUser(&sc.User), rooms.CreateRoomOptions{
			GameID:          req.GameID,
			Difficulty:      req.Difficulty,
			HintsAllowed:    req.HintsAllowed,
			WordtilesMode:   req.WordtilesMode,
			HardMode:        req.HardMode,
			WordsearchTheme: req.WordsearchTheme,
		})
		if err != nil {
			writeRoomHTTPError(w, r, logger, "create room failed", err)
			return
		}

		WriteJSON(w, http.StatusCreated, roomEnvelopeResponse{Room: snap})
	}
}

func getRoomSummaryHandler(roomMgr *rooms.Manager, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if roomMgr == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "room service unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}

		summary, err := roomMgr.GetSummary(r.PathValue("code"), sc.User.ID)
		if err != nil {
			writeRoomHTTPError(w, r, logger, "get room summary failed", err)
			return
		}

		WriteJSON(w, http.StatusOK, roomSummaryResponse{Room: summary})
	}
}

func wsRoomHandler(roomMgr *rooms.Manager, publicBaseURL string, logger *slog.Logger) http.HandlerFunc {
	expectedScheme, expectedHost := parseOriginParts(publicBaseURL)

	return func(w http.ResponseWriter, r *http.Request) {
		if roomMgr == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "room service unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}

		origin := strings.TrimSpace(r.Header.Get("Origin"))
		if expectedScheme == "" || expectedHost == "" || origin == "" || !matchesExpectedOrigin(origin, expectedScheme, expectedHost) {
			WriteError(w, r, http.StatusForbidden, "csrf_origin_mismatch", "cross-origin websocket connection blocked")
			return
		}

		rawCode := r.PathValue("code")
		if err := roomMgr.CanJoin(rawCode, sc.User.ID); err != nil {
			writeRoomHTTPError(w, r, logger, "room join rejected", err)
			return
		}

		rc := http.NewResponseController(w)
		_ = rc.SetReadDeadline(time.Time{})
		_ = rc.SetWriteDeadline(time.Time{})

		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
			// Origin was strictly verified against PublicBaseURL above before upgrade.
			InsecureSkipVerify: true,
		})
		if err != nil {
			logger.Warn("websocket upgrade failed", slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
			return
		}
		conn.SetReadLimit(wsReadLimitBytes)

		sub, err := roomMgr.JoinOrReconnect(rawCode, playerIdentityFromUser(&sc.User))
		if err != nil {
			_ = conn.Close(websocket.StatusPolicyViolation, roomErrorCode(err))
			return
		}

		connCtx, cancelConn := context.WithCancel(r.Context())
		writerDone := make(chan struct{})
		explicitLeave := false
		defer func() {
			if rec := recover(); rec != nil {
				logger.Error("room websocket panic", slog.String("request_id", RequestIDFromContext(r.Context())))
			}
			cancelConn()
			if !explicitLeave {
				roomMgr.Disconnect(sub.RoomCode, sub.ProfileID, sub.ConnID)
			}
			<-writerDone
			_ = conn.CloseNow()
		}()
		go runWSWriter(connCtx, cancelConn, conn, sub, logger, writerDone)

		for {
			msgType, rawPayload, readErr := conn.Read(connCtx)
			if readErr != nil {
				break
			}
			if msgType != websocket.MessageText {
				continue
			}

			var cmd rooms.ClientMessage
			if err := json.Unmarshal(rawPayload, &cmd); err != nil {
				sendWSError(connCtx, conn, "invalid_json", "malformed room message")
				continue
			}

			if err := roomMgr.HandleMessage(sub.RoomCode, sub.ProfileID, sub.ConnID, cmd); err != nil {
				sendWSError(connCtx, conn, roomErrorCode(err), safeRoomWSErrorMessage(logger, err))
				continue
			}

			if cmd.Type == rooms.MsgTypeLeave {
				explicitLeave = true
				break
			}
		}
	}
}

func runWSWriter(
	connCtx context.Context,
	cancelConn context.CancelFunc,
	conn *websocket.Conn,
	sub *rooms.Subscription,
	logger *slog.Logger,
	done chan<- struct{},
) {
	defer close(done)
	defer func() {
		if rec := recover(); rec != nil {
			if logger != nil {
				logger.Error("room websocket writer panic")
			}
			cancelConn()
			_ = conn.CloseNow()
		}
	}()

	ticker := time.NewTicker(wsPingInterval)
	defer ticker.Stop()

	for {
		select {
		case <-sub.Done:
			cancelConn()
			_ = conn.CloseNow()
			return
		case <-connCtx.Done():
			return
		case payload := <-sub.SendCh:
			writeCtx, cancelWrite := context.WithTimeout(connCtx, wsWriteTimeout)
			err := conn.Write(writeCtx, websocket.MessageText, payload)
			cancelWrite()
			if err != nil {
				cancelConn()
				return
			}
		case <-ticker.C:
			pingCtx, cancelPing := context.WithTimeout(connCtx, wsWriteTimeout)
			err := conn.Ping(pingCtx)
			cancelPing()
			if err != nil {
				cancelConn()
				return
			}
		}
	}
}

func sendWSError(ctx context.Context, conn *websocket.Conn, code, message string) {
	payload, err := json.Marshal(rooms.ServerMessage{
		Type: rooms.MsgTypeError,
		Error: &rooms.ErrorPayload{
			Code:    code,
			Message: message,
		},
	})
	if err != nil {
		return
	}
	writeCtx, cancel := context.WithTimeout(ctx, wsWriteTimeout)
	defer cancel()
	_ = conn.Write(writeCtx, websocket.MessageText, payload)
}

func playerIdentityFromUser(u *auth.User) rooms.PlayerIdentity {
	return rooms.PlayerIdentity{
		ProfileID:   u.ID,
		Nickname:    u.Nickname,
		AvatarID:    u.PresetAvatarID,
		AvatarURL:   u.AvatarURL,
		AccentColor: u.Accent,
		IsChild:     u.IsChild,
	}
}

func safeRoomWSErrorMessage(logger *slog.Logger, err error) string {
	switch {
	case errors.Is(err, rooms.ErrInvalidRoomCode):
		return rooms.ErrInvalidRoomCode.Error()
	case errors.Is(err, rooms.ErrRoomNotFound):
		return rooms.ErrRoomNotFound.Error()
	case errors.Is(err, rooms.ErrRoomFull):
		return rooms.ErrRoomFull.Error()
	case errors.Is(err, rooms.ErrMatchInProgress):
		return rooms.ErrMatchInProgress.Error()
	case errors.Is(err, rooms.ErrNotHost):
		return rooms.ErrNotHost.Error()
	case errors.Is(err, rooms.ErrNotEnoughPlayers):
		return rooms.ErrNotEnoughPlayers.Error()
	case errors.Is(err, rooms.ErrNotAllReady):
		return rooms.ErrNotAllReady.Error()
	case errors.Is(err, rooms.ErrInvalidState):
		return rooms.ErrInvalidState.Error()
	case errors.Is(err, rooms.ErrInvalidSolution):
		return rooms.ErrInvalidSolution.Error()
	case errors.Is(err, rooms.ErrInvalidWord),
		errors.Is(err, rooms.ErrHardModeViolation),
		errors.Is(err, rooms.ErrInvalidInput):
		return err.Error()
	case errors.Is(err, rooms.ErrPlayerNotInRoom):
		return rooms.ErrPlayerNotInRoom.Error()
	case errors.Is(err, rooms.ErrPlayerForfeited):
		return rooms.ErrPlayerForfeited.Error()
	case errors.Is(err, rooms.ErrTooManyRooms):
		return rooms.ErrTooManyRooms.Error()
	default:
		if logger != nil {
			logger.Error("room websocket error", slog.String("error", err.Error()))
		}
		return "room operation failed"
	}
}

func roomErrorCode(err error) string {
	switch {
	case errors.Is(err, rooms.ErrInvalidRoomCode):
		return "invalid_room_code"
	case errors.Is(err, rooms.ErrRoomNotFound):
		return "room_not_found"
	case errors.Is(err, rooms.ErrRoomFull):
		return "room_full"
	case errors.Is(err, rooms.ErrMatchInProgress):
		return "match_in_progress"
	case errors.Is(err, rooms.ErrNotHost):
		return "not_host"
	case errors.Is(err, rooms.ErrNotEnoughPlayers):
		return "not_enough_players"
	case errors.Is(err, rooms.ErrNotAllReady):
		return "not_all_ready"
	case errors.Is(err, rooms.ErrInvalidState):
		return "invalid_state"
	case errors.Is(err, rooms.ErrInvalidSolution):
		return "invalid_solution"
	case errors.Is(err, rooms.ErrInvalidWord):
		return "invalid_word"
	case errors.Is(err, rooms.ErrHardModeViolation):
		return "hard_mode_violation"
	case errors.Is(err, rooms.ErrPlayerNotInRoom):
		return "player_not_in_room"
	case errors.Is(err, rooms.ErrPlayerForfeited):
		return "player_forfeited"
	case errors.Is(err, rooms.ErrTooManyRooms):
		return "too_many_rooms"
	case errors.Is(err, rooms.ErrInvalidInput):
		return "invalid_input"
	default:
		return "room_error"
	}
}

func writeRoomHTTPError(w http.ResponseWriter, r *http.Request, logger *slog.Logger, msg string, err error) {
	code := roomErrorCode(err)
	switch {
	case errors.Is(err, rooms.ErrInvalidRoomCode), errors.Is(err, rooms.ErrInvalidInput):
		WriteError(w, r, http.StatusBadRequest, code, err.Error())
	case errors.Is(err, rooms.ErrRoomNotFound):
		WriteError(w, r, http.StatusNotFound, code, err.Error())
	case errors.Is(err, rooms.ErrRoomFull),
		errors.Is(err, rooms.ErrMatchInProgress),
		errors.Is(err, rooms.ErrPlayerForfeited),
		errors.Is(err, rooms.ErrInvalidState):
		WriteError(w, r, http.StatusConflict, code, err.Error())
	case errors.Is(err, rooms.ErrTooManyRooms):
		WriteError(w, r, http.StatusServiceUnavailable, code, err.Error())
	default:
		logger.Error(msg, slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
		WriteError(w, r, http.StatusInternalServerError, "internal_error", "room operation failed")
	}
}
