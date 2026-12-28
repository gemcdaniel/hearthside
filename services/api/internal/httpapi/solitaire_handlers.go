package httpapi

import (
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/cardstats"
)

type recordSolitaireRequest struct {
	MatchID      string `json:"matchId"`
	DailyDate    string `json:"dailyDate,omitempty"`
	DrawCount    int    `json:"drawCount"`
	ScoringMode  string `json:"scoringMode"`
	Won          bool   `json:"won"`
	Score        int    `json:"score"`
	Moves        int    `json:"moves"`
	ElapsedMs    int64  `json:"elapsedMs"`
	AutoComplete bool   `json:"autoComplete,omitempty"`
}

func recordSolitaireHandler(store *cardstats.Store, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "solitaire stats service unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		var req recordSolitaireRequest
		if !decodeJSON(w, r, &req) {
			return
		}
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(req.MatchID)), "room:") {
			WriteError(w, r, http.StatusBadRequest, "invalid_input", "room: matchId prefix is reserved")
			return
		}
		res, err := store.RecordSolitaireResult(r.Context(), cardstats.SolitaireRecordInput{
			MatchID:      req.MatchID,
			UserID:       sc.User.ID,
			DailyDate:    req.DailyDate,
			DrawCount:    req.DrawCount,
			ScoringMode:  req.ScoringMode,
			Won:          req.Won,
			Score:        req.Score,
			Moves:        req.Moves,
			ElapsedMs:    req.ElapsedMs,
			AutoComplete: req.AutoComplete,
		})
		if err != nil {
			if errors.Is(err, cardstats.ErrInvalidInput) {
				WriteError(w, r, http.StatusBadRequest, "invalid_input", err.Error())
				return
			}
			logger.Error("record solitaire stats failed", slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to record solitaire stats")
			return
		}
		WriteJSON(w, http.StatusOK, res)
	}
}

func solitaireStatsHandler(store *cardstats.Store, now func() time.Time, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "solitaire stats service unavailable")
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
		stats, err := store.GetSolitaireStats(r.Context(), sc.User.ID, today)
		if err != nil {
			if errors.Is(err, cardstats.ErrInvalidInput) {
				WriteError(w, r, http.StatusBadRequest, "invalid_input", err.Error())
				return
			}
			logger.Error("get solitaire stats failed", slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to load solitaire stats")
			return
		}
		WriteJSON(w, http.StatusOK, stats)
	}
}

func solitaireDailyLeaderboardHandler(store *cardstats.Store, now func() time.Time, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "solitaire stats service unavailable")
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
		entries, err := store.GetSolitaireDailyLeaderboard(r.Context(), dailyDate)
		if err != nil {
			if errors.Is(err, cardstats.ErrInvalidInput) {
				WriteError(w, r, http.StatusBadRequest, "invalid_input", err.Error())
				return
			}
			logger.Error("solitaire daily leaderboard failed", slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to load solitaire daily leaderboard")
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{
			"dailyDate": dailyDate,
			"entries":   entries,
		})
	}
}
