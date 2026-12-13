package httpapi

import (
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"github.com/gemcdaniel/hearthside/services/api/internal/challenges"
)

func createChallengeHandler(svc *challenges.Service, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if svc == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "db_unavailable", "database unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}

		var req challenges.CreateInput
		if !decodeJSON(w, r, &req) {
			return
		}

		created, err := svc.CreateChallenge(r.Context(), sc.Household.ID, req)
		if err != nil {
			writeChallengeError(w, r, logger, "create challenge failed", err)
			return
		}
		WriteJSON(w, http.StatusCreated, map[string]any{"challenge": created})
	}
}

func listChallengesHandler(svc *challenges.Service, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if svc == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "db_unavailable", "database unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}

		profileID := strings.TrimSpace(r.URL.Query().Get("profileId"))
		if profileID == "" {
			WriteError(w, r, http.StatusBadRequest, "invalid_input", "profileId query parameter is required")
			return
		}

		items, err := svc.ListChallenges(r.Context(), sc.Household.ID, profileID)
		if err != nil {
			writeChallengeError(w, r, logger, "list challenges failed", err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{"challenges": items})
	}
}

func getChallengeHandler(svc *challenges.Service, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if svc == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "db_unavailable", "database unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}

		profileID := strings.TrimSpace(r.URL.Query().Get("profileId"))
		if profileID == "" {
			WriteError(w, r, http.StatusBadRequest, "invalid_input", "profileId query parameter is required")
			return
		}

		challengeID := r.PathValue("id")
		detail, err := svc.GetChallenge(r.Context(), sc.Household.ID, challengeID, profileID)
		if err != nil {
			writeChallengeError(w, r, logger, "get challenge failed", err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{"challenge": detail})
	}
}

func submitChallengeGuessHandler(svc *challenges.Service, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if svc == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "db_unavailable", "database unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}

		var req challenges.SubmitGuessInput
		if !decodeJSON(w, r, &req) {
			return
		}

		challengeID := r.PathValue("id")
		detail, err := svc.SubmitGuess(r.Context(), sc.Household.ID, challengeID, req)
		if err != nil {
			writeChallengeError(w, r, logger, "submit challenge guess failed", err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{"challenge": detail})
	}
}

func archiveChallengeHandler(svc *challenges.Service, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if svc == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "db_unavailable", "database unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}

		profileID := strings.TrimSpace(r.URL.Query().Get("profileId"))
		if profileID == "" {
			WriteError(w, r, http.StatusBadRequest, "invalid_input", "profileId query parameter is required")
			return
		}

		challengeID := r.PathValue("id")
		if err := svc.ArchiveChallenge(r.Context(), sc.Household.ID, challengeID, profileID); err != nil {
			writeChallengeError(w, r, logger, "archive challenge failed", err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{"archived": true})
	}
}

func writeChallengeError(w http.ResponseWriter, r *http.Request, logger *slog.Logger, contextMsg string, err error) {
	switch {
	case errors.Is(err, challenges.ErrNotFound):
		WriteError(w, r, http.StatusNotFound, "not_found", "challenge not found")
	case errors.Is(err, challenges.ErrInvalidWord):
		WriteError(w, r, http.StatusBadRequest, "invalid_word", err.Error())
	case errors.Is(err, challenges.ErrCreatorCannotPlay):
		WriteError(w, r, http.StatusBadRequest, "creator_cannot_play", err.Error())
	case errors.Is(err, challenges.ErrHardModeViolation):
		WriteError(w, r, http.StatusBadRequest, "hard_mode_violation", err.Error())
	case errors.Is(err, challenges.ErrInvalidInput):
		WriteError(w, r, http.StatusBadRequest, "invalid_input", err.Error())
	case errors.Is(err, challenges.ErrForbidden):
		WriteError(w, r, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, challenges.ErrAlreadyCompleted):
		WriteError(w, r, http.StatusConflict, "already_completed", err.Error())
	default:
		logger.Error(contextMsg,
			slog.String("request_id", RequestIDFromContext(r.Context())),
			slog.String("error", err.Error()),
		)
		WriteError(w, r, http.StatusInternalServerError, "internal_error", "internal server error")
	}
}
