package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/services/api/internal/cardrooms"
	"github.com/gemcdaniel/hearthside/services/api/internal/cardstats"
)

type recordCardStatsRequest struct {
	MatchID    string         `json:"matchId"`
	GameID     string         `json:"gameId"`
	Won        bool           `json:"won"`
	Highlights map[string]int `json:"highlights,omitempty"`
}

func recordCardStatsHandler(store *cardstats.Store, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "card stats service unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		var req recordCardStatsRequest
		if !decodeJSON(w, r, &req) {
			return
		}
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(req.MatchID)), "room:") {
			WriteError(w, r, http.StatusBadRequest, "invalid_input", "room: matchId prefix is reserved for server-recorded matches")
			return
		}
		res, err := store.RecordMatch(r.Context(), cardstats.RecordInput{
			MatchID:    req.MatchID,
			UserID:     sc.User.ID,
			GameID:     req.GameID,
			Won:        req.Won,
			Highlights: req.Highlights,
		})
		if err != nil {
			if errors.Is(err, cardstats.ErrInvalidInput) {
				WriteError(w, r, http.StatusBadRequest, "invalid_input", err.Error())
				return
			}
			logger.Error("record card stats failed", slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to record card stats")
			return
		}
		WriteJSON(w, http.StatusOK, res)
	}
}

func cardLeaderboardHandler(store *cardstats.Store, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "card stats service unavailable")
			return
		}
		gameID := r.URL.Query().Get("gameId")
		if gameID == "" {
			gameID = "all"
		}
		entries, err := store.Leaderboard(r.Context(), gameID)
		if err != nil {
			if errors.Is(err, cardstats.ErrInvalidInput) {
				WriteError(w, r, http.StatusBadRequest, "invalid_input", err.Error())
				return
			}
			logger.Error("card leaderboard failed", slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to load card leaderboard")
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{
			"gameId":  gameID,
			"entries": entries,
		})
	}
}

func recordOnlineCardMatch(store *cardstats.Store, logger *slog.Logger, ev cardrooms.MatchFinishedEvent) {
	if store == nil || !cardstats.ValidGameID(ev.GameID) || len(ev.Summary) == 0 {
		return
	}
	var sum struct {
		WinnerSeat  int   `json:"winnerSeat"`
		WinnerSeats []int `json:"winnerSeats"`
		WinnerTeam  int   `json:"winnerTeam"`
		TargetScore int   `json:"targetScore"`
	}
	sum.WinnerSeat = -1
	sum.WinnerTeam = -1
	if err := json.Unmarshal(ev.Summary, &sum); err != nil {
		return
	}

	winnerSet := make(map[int]bool)
	if sum.WinnerSeat >= 0 {
		winnerSet[sum.WinnerSeat] = true
	}
	for _, ws := range sum.WinnerSeats {
		winnerSet[ws] = true
	}
	if sum.WinnerTeam == 0 || sum.WinnerTeam == 1 {
		for _, s := range ev.Seats {
			if s.Index%2 == sum.WinnerTeam {
				winnerSet[s.Index] = true
			}
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	for _, s := range ev.Seats {
		if s.Kind != cards.SeatHuman || s.UserID == "" {
			continue
		}
		won := winnerSet[s.Index]
		highlights := make(map[string]int)
		if ev.GameID == "crazyeights" && won && sum.TargetScore > 0 {
			highlights["multiRoundWins"] = 1
		}
		matchID := ev.MatchID + ":" + s.UserID
		if _, err := store.RecordMatch(ctx, cardstats.RecordInput{
			MatchID:    matchID,
			UserID:     s.UserID,
			GameID:     ev.GameID,
			Won:        won,
			Highlights: highlights,
		}); err != nil {
			logger.Warn("auto-record online card match failed", slog.String("match_id", matchID), slog.String("error", err.Error()))
		}
	}
}
