package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/coder/websocket"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/cardrooms"
)

type createCardRoomRequest struct {
	GameID    string          `json:"gameId"`
	SeatCount int             `json:"seatCount"`
	Options   json.RawMessage `json:"options,omitempty"`
}

type cardRoomEnvelopeResponse struct {
	Room cardrooms.RoomSnapshot `json:"room"`
}

type cardRoomSummaryResponse struct {
	Room cardrooms.RoomSummary `json:"room"`
}

func createCardRoomHandler(mgr *cardrooms.Manager, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if mgr == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "card room service unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		var req createCardRoomRequest
		if !decodeJSON(w, r, &req) {
			return
		}
		snap, err := mgr.CreateRoom(cardPlayerIdentity(&sc.User), cardrooms.CreateRoomOptions{
			GameID:    req.GameID,
			SeatCount: req.SeatCount,
			Options:   req.Options,
		})
		if err != nil {
			writeCardRoomHTTPError(w, r, logger, "create card room failed", err)
			return
		}
		WriteJSON(w, http.StatusCreated, cardRoomEnvelopeResponse{Room: snap})
	}
}

func listOpenCardRoomsHandler(mgr *cardrooms.Manager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if mgr == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "card room service unavailable")
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{
			"rooms": mgr.ListOpenRooms(),
		})
	}
}

func takeoverCardRoomSeatHandler(mgr *cardrooms.Manager, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if mgr == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "card room service unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		seatIdx, err := strconv.Atoi(r.PathValue("seatIndex"))
		if err != nil {
			WriteError(w, r, http.StatusBadRequest, "invalid_seat", "invalid seat index")
			return
		}
		snap, err := mgr.TakeoverSeatWithCPU(r.PathValue("code"), sc.User.ID, seatIdx)
		if err != nil {
			writeCardRoomHTTPError(w, r, logger, "cpu takeover failed", err)
			return
		}
		WriteJSON(w, http.StatusOK, cardRoomEnvelopeResponse{Room: snap})
	}
}

func getCardRoomSummaryHandler(mgr *cardrooms.Manager, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if mgr == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "card room service unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		summary, err := mgr.GetSummary(r.PathValue("code"), sc.User.ID)
		if err != nil {
			writeCardRoomHTTPError(w, r, logger, "get card room summary failed", err)
			return
		}
		WriteJSON(w, http.StatusOK, cardRoomSummaryResponse{Room: summary})
	}
}

func wsCardRoomHandler(mgr *cardrooms.Manager, publicBaseURL string, logger *slog.Logger) http.HandlerFunc {
	expectedScheme, expectedHost := parseOriginParts(publicBaseURL)

	return func(w http.ResponseWriter, r *http.Request) {
		if mgr == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "card room service unavailable")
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
		if err := mgr.CanJoin(rawCode, sc.User.ID); err != nil {
			writeCardRoomHTTPError(w, r, logger, "card room join rejected", err)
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
			logger.Warn("card room websocket upgrade failed", slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
			return
		}
		conn.SetReadLimit(wsReadLimitBytes)

		sub, err := mgr.JoinOrReconnect(rawCode, cardPlayerIdentity(&sc.User))
		if err != nil {
			_ = conn.Close(websocket.StatusPolicyViolation, cardRoomErrorCode(err))
			return
		}

		connCtx, cancelConn := context.WithCancel(r.Context())
		writerDone := make(chan struct{})
		explicitLeave := false
		defer func() {
			if rec := recover(); rec != nil {
				logger.Error("card room websocket panic", slog.String("request_id", RequestIDFromContext(r.Context())))
			}
			cancelConn()
			if !explicitLeave {
				mgr.Disconnect(sub.RoomCode, sub.UserID, sub.ConnID)
			}
			<-writerDone
			_ = conn.CloseNow()
		}()
		go runCardWSWriter(connCtx, cancelConn, conn, sub, logger, writerDone)

		for {
			msgType, rawPayload, readErr := conn.Read(connCtx)
			if readErr != nil {
				break
			}
			if msgType != websocket.MessageText {
				continue
			}

			var cmd cardrooms.ClientMessage
			if err := json.Unmarshal(rawPayload, &cmd); err != nil {
				sendCardWSError(connCtx, conn, "invalid_json", "malformed card room message")
				continue
			}

			if err := mgr.HandleMessage(sub.RoomCode, sub.UserID, sub.ConnID, cmd); err != nil {
				sendCardWSError(connCtx, conn, cardRoomErrorCode(err), safeCardRoomWSErrorMessage(logger, err))
				continue
			}

			if cmd.Type == cardrooms.ClientMsgLeave {
				explicitLeave = true
				break
			}
		}
	}
}

func runCardWSWriter(
	connCtx context.Context,
	cancelConn context.CancelFunc,
	conn *websocket.Conn,
	sub *cardrooms.Subscription,
	logger *slog.Logger,
	done chan<- struct{},
) {
	defer close(done)
	defer func() {
		if rec := recover(); rec != nil {
			if logger != nil {
				logger.Error("card room websocket writer panic")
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

func sendCardWSError(ctx context.Context, conn *websocket.Conn, code, message string) {
	payload, err := json.Marshal(cardrooms.ServerMessage{
		Type: cardrooms.ServerMsgError,
		Error: &cardrooms.ErrorPayload{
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

func cardPlayerIdentity(u *auth.User) cardrooms.PlayerIdentity {
	return cardrooms.PlayerIdentity{
		UserID:      u.ID,
		Nickname:    u.Nickname,
		AvatarID:    u.PresetAvatarID,
		AvatarURL:   u.AvatarURL,
		AccentColor: u.Accent,
		IsChild:     u.IsChild,
	}
}

func safeCardRoomWSErrorMessage(logger *slog.Logger, err error) string {
	switch {
	case errors.Is(err, cardrooms.ErrInvalidRoomCode):
		return cardrooms.ErrInvalidRoomCode.Error()
	case errors.Is(err, cardrooms.ErrRoomNotFound):
		return cardrooms.ErrRoomNotFound.Error()
	case errors.Is(err, cardrooms.ErrUnknownGame):
		return cardrooms.ErrUnknownGame.Error()
	case errors.Is(err, cardrooms.ErrRoomFull):
		return cardrooms.ErrRoomFull.Error()
	case errors.Is(err, cardrooms.ErrMatchInProgress):
		return cardrooms.ErrMatchInProgress.Error()
	case errors.Is(err, cardrooms.ErrNotHost):
		return cardrooms.ErrNotHost.Error()
	case errors.Is(err, cardrooms.ErrInvalidSeat):
		return cardrooms.ErrInvalidSeat.Error()
	case errors.Is(err, cardrooms.ErrInvalidState):
		return cardrooms.ErrInvalidState.Error()
	case errors.Is(err, cardrooms.ErrInvalidAction),
		errors.Is(err, cardrooms.ErrInvalidInput):
		return err.Error()
	case errors.Is(err, cardrooms.ErrPlayerNotInRoom):
		return cardrooms.ErrPlayerNotInRoom.Error()
	case errors.Is(err, cardrooms.ErrTooManyRooms):
		return cardrooms.ErrTooManyRooms.Error()
	case errors.Is(err, cardrooms.ErrSeatConnected):
		return cardrooms.ErrSeatConnected.Error()
	case errors.Is(err, cardrooms.ErrGraceNotElapsed):
		return cardrooms.ErrGraceNotElapsed.Error()
	default:
		if logger != nil {
			logger.Error("card room websocket error", slog.String("error", err.Error()))
		}
		return "card room operation failed"
	}
}

func cardRoomErrorCode(err error) string {
	switch {
	case errors.Is(err, cardrooms.ErrInvalidRoomCode):
		return "invalid_room_code"
	case errors.Is(err, cardrooms.ErrRoomNotFound):
		return "room_not_found"
	case errors.Is(err, cardrooms.ErrUnknownGame):
		return "unknown_game"
	case errors.Is(err, cardrooms.ErrRoomFull):
		return "room_full"
	case errors.Is(err, cardrooms.ErrMatchInProgress):
		return "match_in_progress"
	case errors.Is(err, cardrooms.ErrNotHost):
		return "not_host"
	case errors.Is(err, cardrooms.ErrInvalidSeat):
		return "invalid_seat"
	case errors.Is(err, cardrooms.ErrInvalidState):
		return "invalid_state"
	case errors.Is(err, cardrooms.ErrInvalidAction):
		return "invalid_action"
	case errors.Is(err, cardrooms.ErrPlayerNotInRoom):
		return "player_not_in_room"
	case errors.Is(err, cardrooms.ErrTooManyRooms):
		return "too_many_rooms"
	case errors.Is(err, cardrooms.ErrInvalidInput):
		return "invalid_input"
	case errors.Is(err, cardrooms.ErrSeatConnected):
		return "seat_connected"
	case errors.Is(err, cardrooms.ErrGraceNotElapsed):
		return "grace_not_elapsed"
	default:
		return "card_room_error"
	}
}

func writeCardRoomHTTPError(w http.ResponseWriter, r *http.Request, logger *slog.Logger, msg string, err error) {
	code := cardRoomErrorCode(err)
	switch {
	case errors.Is(err, cardrooms.ErrInvalidRoomCode),
		errors.Is(err, cardrooms.ErrInvalidInput),
		errors.Is(err, cardrooms.ErrUnknownGame),
		errors.Is(err, cardrooms.ErrInvalidSeat),
		errors.Is(err, cardrooms.ErrInvalidAction):
		WriteError(w, r, http.StatusBadRequest, code, err.Error())
	case errors.Is(err, cardrooms.ErrRoomNotFound):
		WriteError(w, r, http.StatusNotFound, code, err.Error())
	case errors.Is(err, cardrooms.ErrNotHost):
		WriteError(w, r, http.StatusForbidden, code, err.Error())
	case errors.Is(err, cardrooms.ErrRoomFull),
		errors.Is(err, cardrooms.ErrMatchInProgress),
		errors.Is(err, cardrooms.ErrInvalidState),
		errors.Is(err, cardrooms.ErrSeatConnected),
		errors.Is(err, cardrooms.ErrGraceNotElapsed):
		WriteError(w, r, http.StatusConflict, code, err.Error())
	case errors.Is(err, cardrooms.ErrTooManyRooms):
		WriteError(w, r, http.StatusServiceUnavailable, code, err.Error())
	default:
		logger.Error(msg, slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
		WriteError(w, r, http.StatusInternalServerError, "internal_error", "card room operation failed")
	}
}
