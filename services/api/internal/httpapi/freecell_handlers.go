package httpapi

import (
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/cardstats"
)

type recordFreeCellRequest struct {
	MatchID       string `json:"matchId"`
	DailyDate     string `json:"dailyDate,omitempty"`
	DealSeed      string `json:"dealSeed,omitempty"`
	Won           bool   `json:"won"`
	Moves         int    `json:"moves"`
	ElapsedMs     int64  `json:"elapsedMs"`
	AutoCompleted bool   `json:"autoCompleted,omitempty"`
}

func recordFreeCellHandler(store *cardstats.Store, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "freecell stats service unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		var req recordFreeCellRequest
		if !decodeJSON(w, r, &req) {
			return
		}
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(req.MatchID)), "room:") {
			WriteError(w, r, http.StatusBadRequest, "invalid_input", "room: matchId prefix is reserved")
			return
		}
		res, err := store.RecordFreeCellResult(r.Context(), cardstats.FreeCellRecordInput{
			MatchID:       req.MatchID,
			UserID:        sc.User.ID,
			DailyDate:     req.DailyDate,
			DealSeed:      req.DealSeed,
			Won:           req.Won,
			Moves:         req.Moves,
			ElapsedMs:     req.ElapsedMs,
			AutoCompleted: req.AutoCompleted,
		})
		if err != nil {
			if errors.Is(err, cardstats.ErrInvalidInput) {
				WriteError(w, r, http.StatusBadRequest, "invalid_input", err.Error())
				return
			}
			logger.Error("record freecell stats failed", slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to record freecell stats")
			return
		}
		WriteJSON(w, http.StatusOK, res)
	}
}

func freeCellStatsHandler(store *cardstats.Store, now func() time.Time, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "freecell stats service unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		today := strings.TrimSpace(r.URL.Query().Get("date"))
		if today == "" && now != nil {
			today = now().UTC().Format("2006-01-02")
		}
		stats, err := store.GetFreeCellStats(r.Context(), sc.User.ID, today)
		if err != nil {
			if errors.Is(err, cardstats.ErrInvalidInput) {
				WriteError(w, r, http.StatusBadRequest, "invalid_input", err.Error())
				return
			}
			logger.Error("get freecell stats failed", slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to load freecell stats")
			return
		}
		WriteJSON(w, http.StatusOK, stats)
	}
}

func freeCellDailyLeaderboardHandler(store *cardstats.Store, now func() time.Time, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "freecell stats service unavailable")
			return
		}
		dailyDate := strings.TrimSpace(r.URL.Query().Get("date"))
		if dailyDate == "" {
			if now != nil {
				dailyDate = now().UTC().Format("2006-01-02")
			} else {
				dailyDate = time.Now().UTC().Format("2006-01-02")
			}
		}
		entries, err := store.GetFreeCellDailyLeaderboard(r.Context(), dailyDate)
		if err != nil {
			if errors.Is(err, cardstats.ErrInvalidInput) {
				WriteError(w, r, http.StatusBadRequest, "invalid_input", err.Error())
				return
			}
			logger.Error("freecell daily leaderboard failed", slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to load freecell daily leaderboard")
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{
			"dailyDate": dailyDate,
			"entries":   entries,
		})
	}
}
